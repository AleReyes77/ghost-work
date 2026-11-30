import { isFailureStatus } from './categories.js';
import { classifyCase, findOfficialActivity, isOfficialSystem } from './classify.js';
import { label } from './i18n.js';
import { minutesBetween, sum } from './text.js';
import type { CaseAnalysis, Classifier, EventRecord, Locale, NormalizedProcess, WorkSegment } from './types.js';

export interface ReconstructOptions {
  minWaitMinutes: number;
  maxWaitMinutes: number;
  switchCostMinutes: number;
  locale: Locale;
}

export function groupByCase(events: readonly EventRecord[]): Map<string, EventRecord[]> {
  const cases = new Map<string, EventRecord[]>();
  for (const event of events) {
    let list = cases.get(event.caseId);
    if (!list) {
      list = [];
      cases.set(event.caseId, list);
    }
    list.push(event);
  }
  for (const list of cases.values()) list.sort((a, b) => a.start - b.start || a.end - b.end);
  return cases;
}

/**
 * Rebuilds the full work ecosystem of one case: the official standard time,
 * every ghost activity around it, waiting gaps and official-step overruns.
 */
export function reconstructCase(
  caseId: string,
  caseEvents: readonly EventRecord[],
  process: NormalizedProcess,
  pipeline: readonly Classifier[],
  options: ReconstructOptions,
): CaseAnalysis {
  const classified = classifyCase(caseEvents, process, pipeline);
  const segments: WorkSegment[] = [];
  let officialMinutes = 0;
  let parkedMinutes = 0;
  let handoffs = 0;
  let lastActor: string | undefined;
  let frontier = Number.NEGATIVE_INFINITY;
  let previous: EventRecord | undefined;

  for (const { event, key, classification } of classified) {
    // Waiting: the case sits idle between the end of everything so far and the next step.
    if (previous && event.start > frontier) {
      const gap = minutesBetween(frontier, event.start);
      if (gap > options.maxWaitMinutes) {
        parkedMinutes += gap;
      } else if (gap >= options.minWaitMinutes) {
        segments.push({
          caseId,
          activity: label(options.locale, 'waitingBefore', { activity: event.activity }),
          category: 'waiting',
          minutes: gap,
          start: frontier,
          end: event.start,
          reason: `Idle gap of ${gap.toFixed(1)} min between steps.`,
          confidence: 0.8,
          ruleId: 'gap',
        });
      }
    }

    if (event.actor) {
      if (lastActor !== undefined && event.actor !== lastActor) handoffs += 1;
      lastActor = event.actor;
    }

    const duration = minutesBetween(event.start, event.end);
    const offSystem = !isOfficialSystem(process, event.system);
    const base = {
      caseId,
      activity: event.activity,
      start: event.start,
      end: event.end,
      ...(event.actor !== undefined ? { actor: event.actor } : {}),
      ...(event.system !== undefined ? { system: event.system } : {}),
      ...(offSystem ? { offSystem: true } : {}),
      ...(isFailureStatus(event.status) ? { failed: true } : {}),
    };

    if (classification.category === 'official') {
      const official = findOfficialActivity(process, key);
      const standard = official?.standardMinutes ?? duration;
      officialMinutes += standard;
      segments.push({ ...base, category: 'official', minutes: standard, reason: classification.reason, confidence: 1, ruleId: classification.ruleId });
      const overrun = duration - standard;
      if (overrun >= 0.5) {
        segments.push({
          ...base,
          activity: label(options.locale, 'overrun', { activity: official?.name ?? event.activity }),
          category: 'overrun',
          minutes: overrun,
          reason: `Took ${duration.toFixed(1)} min against a standard of ${standard} min.`,
          confidence: 0.9,
          ruleId: 'overrun',
        });
      }
    } else if (classification.ruleId === 'official-rework') {
      segments.push({
        ...base,
        activity: label(options.locale, 'repeat', { activity: event.activity }),
        baseActivity: event.activity,
        category: classification.category,
        minutes: duration,
        reason: classification.reason,
        confidence: classification.confidence,
        ruleId: classification.ruleId,
      });
    } else {
      segments.push({
        ...base,
        category: classification.category,
        minutes: duration,
        reason: classification.reason,
        confidence: classification.confidence,
        ruleId: classification.ruleId,
      });
    }

    frontier = Math.max(frontier, event.end);
    previous = event;
  }

  return summarizeCase(caseId, officialMinutes, parkedMinutes, handoffs, segments);
}

export function summarizeCase(
  caseId: string,
  officialMinutes: number,
  parkedMinutes: number,
  handoffs: number,
  segments: WorkSegment[],
): CaseAnalysis {
  const waitingMinutes = sum(segments.filter((s) => s.category === 'waiting').map((s) => s.minutes));
  const ghostMinutes = sum(
    segments.filter((s) => s.category !== 'official' && s.category !== 'waiting').map((s) => s.minutes),
  );
  return {
    caseId,
    officialMinutes,
    ghostMinutes,
    waitingMinutes,
    realMinutes: officialMinutes + ghostMinutes + waitingMinutes,
    parkedMinutes,
    handoffs,
    segments,
  };
}

/**
 * Interruptions: an actor leaves case A for case B while still having work
 * pending on A, then comes back. Each return costs an estimated refocus time.
 */
export function detectInterruptions(
  events: readonly EventRecord[],
  switchCostMinutes: number,
  locale: Locale = 'en',
): Map<string, WorkSegment[]> {
  const byActor = new Map<string, EventRecord[]>();
  for (const event of events) {
    if (!event.actor) continue;
    let list = byActor.get(event.actor);
    if (!list) {
      list = [];
      byActor.set(event.actor, list);
    }
    list.push(event);
  }

  const result = new Map<string, WorkSegment[]>();
  for (const [actor, list] of byActor) {
    list.sort((a, b) => a.start - b.start || a.end - b.end);
    const lastIndex = new Map<string, number>();
    list.forEach((event, i) => lastIndex.set(event.caseId, i));
    for (let i = 0; i < list.length - 1; i += 1) {
      const current = list[i]!;
      const next = list[i + 1]!;
      if (current.caseId === next.caseId) continue;
      if ((lastIndex.get(current.caseId) ?? i) <= i) continue;
      const segment: WorkSegment = {
        caseId: current.caseId,
        activity: label(locale, 'refocus'),
        category: 'interruption',
        minutes: switchCostMinutes,
        start: next.start,
        end: next.start,
        actor,
        reason: `Left this case for case ${next.caseId} with work still pending, then came back.`,
        confidence: 0.4,
        ruleId: 'interruption',
      };
      const bucket = result.get(current.caseId) ?? [];
      bucket.push(segment);
      result.set(current.caseId, bucket);
    }
  }
  return result;
}
