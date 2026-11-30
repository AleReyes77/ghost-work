import { CHANNEL_RULES, KEYWORD_RULES } from './categories.js';
import { normalizeKey } from './text.js';
import type {
  Classification,
  ClassificationContext,
  Classifier,
  EventRecord,
  NormalizedOfficialActivity,
  NormalizedProcess,
} from './types.js';

export function findOfficialActivity(process: NormalizedProcess, key: string): NormalizedOfficialActivity | undefined {
  return process.officialActivities.find((a) => a.keys.includes(key));
}

export function isOfficialSystem(process: NormalizedProcess, system: string | undefined): boolean {
  if (process.officialSystems.length === 0) return true;
  if (!system) return true; // unknown system: assume recorded, do not over-claim
  return process.officialSystems.includes(normalizeKey(system));
}

/** The category supplied by the source always wins. */
const explicitCategory: Classifier = {
  id: 'source-category',
  priority: 10,
  classify({ event }) {
    if (!event.category) return null;
    return { category: event.category, reason: 'Category provided by the source data.', confidence: 1, ruleId: this.id };
  },
};

/** Categories declared in the process definition. */
const processMapping: Classifier = {
  id: 'process-mapping',
  priority: 20,
  classify({ key, process }) {
    const category = process.activityCategories[key];
    if (!category) return null;
    return { category, reason: 'Mapped explicitly in the process definition.', confidence: 0.95, ruleId: this.id };
  },
};

/** An official activity repeated inside the same case is rework. */
const officialRework: Classifier = {
  id: 'official-rework',
  priority: 30,
  classify({ key, process, occurrence }) {
    if (occurrence < 2 || !findOfficialActivity(process, key)) return null;
    return {
      category: 'correction',
      reason: `Official step repeated in the same case (occurrence #${occurrence}): rework.`,
      confidence: 0.9,
      ruleId: this.id,
    };
  },
};

const official: Classifier = {
  id: 'official',
  priority: 40,
  classify({ key, process }) {
    const match = findOfficialActivity(process, key);
    if (!match) return null;
    return { category: 'official', reason: 'Listed as an official activity.', confidence: 1, ruleId: this.id };
  },
};

const keywords: Classifier = {
  id: 'keywords',
  priority: 60,
  classify({ key }) {
    for (const rule of KEYWORD_RULES) {
      const match = rule.pattern.exec(key);
      if (match) {
        return {
          category: rule.category,
          reason: `Activity name contains "${match[0]}".`,
          confidence: 0.7,
          ruleId: this.id,
        };
      }
    }
    return null;
  },
};

const channel: Classifier = {
  id: 'channel',
  priority: 70,
  classify({ event, process }) {
    if (!event.system || isOfficialSystem(process, event.system)) return null;
    const sys = normalizeKey(event.system);
    for (const rule of CHANNEL_RULES) {
      if (rule.pattern.test(sys)) {
        return {
          category: rule.category,
          reason: `Happens in "${event.system}" (${rule.channel}), outside the official systems.`,
          confidence: 0.6,
          ruleId: this.id,
        };
      }
    }
    return null;
  },
};

const position: Classifier = {
  id: 'position',
  priority: 80,
  classify({ index, firstOfficialIndex }) {
    if (firstOfficialIndex === -1 || index >= firstOfficialIndex) return null;
    return {
      category: 'preparation',
      reason: 'Happens before the first official step of the case.',
      confidence: 0.5,
      ruleId: this.id,
    };
  },
};

const fallback: Classifier = {
  id: 'fallback',
  priority: 1000,
  classify() {
    return {
      category: 'other',
      reason: 'Not part of the official process and no rule recognized it.',
      confidence: 0.3,
      ruleId: this.id,
    };
  },
};

export const BUILT_IN_CLASSIFIERS: readonly Classifier[] = [
  explicitCategory,
  processMapping,
  officialRework,
  official,
  keywords,
  channel,
  position,
  fallback,
];

export function buildPipeline(extra: readonly Classifier[] = []): Classifier[] {
  return [...BUILT_IN_CLASSIFIERS, ...extra].sort((a, b) => (a.priority ?? 50) - (b.priority ?? 50));
}

export interface ClassifiedEvent {
  event: EventRecord;
  key: string;
  classification: Classification;
}

/** Classifies every event of one case (events must be sorted by start). */
export function classifyCase(
  caseEvents: readonly EventRecord[],
  process: NormalizedProcess,
  pipeline: readonly Classifier[],
): ClassifiedEvent[] {
  const keys = caseEvents.map((e) => normalizeKey(e.activity));
  const firstOfficialIndex = keys.findIndex((k) => findOfficialActivity(process, k) !== undefined);
  const occurrences = new Map<string, number>();

  return caseEvents.map((event, index) => {
    const key = keys[index]!;
    const occurrence = (occurrences.get(key) ?? 0) + 1;
    occurrences.set(key, occurrence);
    const ctx: ClassificationContext = { event, caseEvents, index, occurrence, firstOfficialIndex, process, key };

    let classification: Classification | null = null;
    for (const classifier of pipeline) {
      try {
        classification = classifier.classify(ctx);
      } catch {
        classification = null; // a faulty plugin must never break the analysis
      }
      if (classification) break;
    }
    return { event, key, classification: classification ?? fallback.classify(ctx)! };
  });
}
