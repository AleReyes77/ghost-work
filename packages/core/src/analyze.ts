import { buildActivityRows, buildBreakdown, buildDebtMap } from './aggregate.js';
import { buildPipeline } from './classify.js';
import { detectFailureDemand, detectKeyPersonRisks } from './detectors.js';
import { buildFindings, sortFindings } from './findings.js';
import { messages } from './i18n.js';
import { loadEvents, type LoadResult } from './load.js';
import { normalizeProcess } from './process.js';
import { detectInterruptions, groupByCase, reconstructCase, summarizeCase } from './reconstruct.js';
import { round, sum } from './text.js';
import type {
  AnalysisOptions,
  CaseAnalysis,
  Classifier,
  EventRecord,
  Finding,
  GhostReport,
  Locale,
  NormalizedProcess,
  PluginContext,
  ProcessDefinition,
} from './types.js';
import { ENGINE_VERSION } from './version.js';

const DAY = 24 * 60 * 60_000;

function letters(index: number): string {
  let s = '';
  let i = index;
  do {
    s = String.fromCharCode(65 + (i % 26)) + s;
    i = Math.floor(i / 26) - 1;
  } while (i >= 0);
  return s;
}

/**
 * Ghost Work measures processes, not people: actor names are replaced by stable
 * pseudonyms ("Person A") unless the caller explicitly opts out.
 */
export function pseudonymize(events: readonly EventRecord[], locale: Locale): EventRecord[] {
  const ordered = [...events].sort((a, b) => a.start - b.start);
  const names = new Map<string, string>();
  for (const e of ordered) {
    if (e.actor && !names.has(e.actor)) names.set(e.actor, `${messages(locale).person} ${letters(names.size)}`);
  }
  return events.map((e) => (e.actor ? { ...e, actor: names.get(e.actor)! } : e));
}

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function isNormalized(process: ProcessDefinition | NormalizedProcess): process is NormalizedProcess {
  return 'declaredMinutes' in process && Array.isArray(process.officialActivities) && 'keys' in (process.officialActivities[0] ?? {});
}

/** Runs the full reconstruction on events that are already loaded. */
export function analyze(
  input: readonly EventRecord[] | LoadResult,
  processInput: ProcessDefinition | NormalizedProcess,
  options: AnalysisOptions = {},
): GhostReport {
  const load: LoadResult = Array.isArray(input)
    ? { events: [...(input as readonly EventRecord[])], rowsRead: input.length, rowsSkipped: 0, issues: [] }
    : (input as LoadResult);
  const process = isNormalized(processInput) ? processInput : normalizeProcess(processInput);
  const locale: Locale = options.locale === 'es' ? 'es' : 'en';
  const minWaitMinutes = clampNumber(options.minWaitMinutes, 1, 0, 1440);
  const maxWaitMinutes = clampNumber(options.maxWaitMinutes, 240, minWaitMinutes, 100_000);
  const switchCostMinutes = clampNumber(options.switchCostMinutes, 2, 0, 60);
  const plugins = options.plugins ?? [];
  const warnings: string[] = [];

  const events = options.revealActors ? load.events : pseudonymize(load.events, locale);
  const pluginClassifiers: Classifier[] = plugins.flatMap((p) =>
    (p.classifiers ?? []).map((c) => ({ ...c, priority: c.priority ?? 50, classify: c.classify.bind(c) })),
  );
  const pipeline = buildPipeline(pluginClassifiers);

  // 1. Reconstruct every case.
  const grouped = groupByCase(events);
  const interruptions = detectInterruptions(events, switchCostMinutes, locale);
  const cases: CaseAnalysis[] = [];
  for (const [caseId, caseEvents] of grouped) {
    const base = reconstructCase(caseId, caseEvents, process, pipeline, {
      minWaitMinutes,
      maxWaitMinutes,
      switchCostMinutes,
      locale,
    });
    const extra = interruptions.get(caseId);
    cases.push(
      extra ? summarizeCase(caseId, base.officialMinutes, base.parkedMinutes, base.handoffs, [...base.segments, ...extra]) : base,
    );
  }

  // 2. Cross-case detectors.
  const failureDemand = detectFailureDemand(cases);
  const keyPersonRisks = detectKeyPersonRisks(cases);

  // 3. Aggregate.
  const total = cases.length;
  const avg = (values: number[]) => (total === 0 ? 0 : sum(values) / total);
  const officialMinutesPerCase = avg(cases.map((c) => c.officialMinutes));
  const ghostMinutesPerCase = avg(cases.map((c) => c.ghostMinutes));
  const waitingMinutesPerCase = avg(cases.map((c) => c.waitingMinutes));
  const realMinutesPerCase = officialMinutesPerCase + ghostMinutesPerCase + waitingMinutesPerCase;
  const hiddenSegments = cases.flatMap((c) => c.segments.filter((s) => s.category !== 'official'));
  const hiddenMinutes = sum(hiddenSegments.map((s) => s.minutes));
  const confidence =
    hiddenMinutes === 0 ? 1 : sum(hiddenSegments.map((s) => s.minutes * s.confidence)) / hiddenMinutes;

  // reduce, not Math.min(...array): large logs would overflow the call stack.
  const from = events.length ? events.reduce((m, e) => Math.min(m, e.start), Infinity) : null;
  const to = events.length ? events.reduce((m, e) => Math.max(m, e.end), -Infinity) : null;
  const days = from !== null && to !== null ? (to - from) / DAY : 0;

  const volumeSource: 'declared' | 'estimated' = process.volumePerMonth !== undefined ? 'declared' : 'estimated';
  const volume = process.volumePerMonth ?? (days >= 1 ? Math.round((total / days) * 30) : total);
  const ghostHours = (ghostMinutesPerCase * volume) / 60;
  const waitingHours = (waitingMinutesPerCase * volume) / 60;
  const costHours = ghostHours + (options.includeWaitingInCost ? waitingHours : 0);
  const interruptionSegments = hiddenSegments.filter((s) => s.category === 'interruption');

  const activities = buildActivityRows(cases, locale);
  const breakdown = buildBreakdown(cases, locale);
  const debtMap = buildDebtMap(cases, activities, failureDemand, locale);

  const base: Omit<GhostReport, 'findings'> = {
    schemaVersion: 1,
    engine: {
      name: 'ghost-work',
      version: ENGINE_VERSION,
      plugins: plugins.map((p) => ({ name: p.name, ...(p.version ? { version: p.version } : {}), ...(p.tier ? { tier: p.tier } : {}) })),
    },
    generatedAt: new Date().toISOString(),
    locale,
    process: {
      name: process.name,
      unit: process.unit,
      declaredMinutes: process.declaredMinutes,
      officialActivities: process.officialActivities.map((a) => ({ name: a.name, standardMinutes: a.standardMinutes })),
      officialSystems: process.officialSystems,
    },
    period: {
      from: from !== null ? new Date(from).toISOString() : null,
      to: to !== null ? new Date(to).toISOString() : null,
      days: round(days, 1),
    },
    summary: {
      cases: total,
      officialMinutesPerCase,
      ghostMinutesPerCase,
      waitingMinutesPerCase,
      realMinutesPerCase,
      multiplier: officialMinutesPerCase > 0 ? realMinutesPerCase / officialMinutesPerCase : 0,
      invisibleShare: realMinutesPerCase > 0 ? (ghostMinutesPerCase + waitingMinutesPerCase) / realMinutesPerCase : 0,
      confidence,
      offSystemShare: total === 0 ? 0 : cases.filter((c) => c.segments.some((s) => s.offSystem)).length / total,
      handoffsPerCase: avg(cases.map((c) => c.handoffs)),
      parkedCases: cases.filter((c) => c.parkedMinutes > 0).length,
    },
    monthly: {
      volume,
      volumeSource,
      ghostHours,
      waitingHours,
      cost: process.costPerHour !== undefined ? costHours * process.costPerHour : null,
      currency: process.currency,
    },
    breakdown,
    activities,
    debtMap,
    dependencies: { keyPersonRisks, handoffsPerCase: avg(cases.map((c) => c.handoffs)) },
    failureDemand,
    interruptions: {
      count: interruptionSegments.length,
      minutesPerCase: total === 0 ? 0 : sum(interruptionSegments.map((s) => s.minutes)) / total,
      switchCostMinutes,
    },
    dataQuality: {
      rowsRead: load.rowsRead,
      rowsUsed: events.length,
      rowsSkipped: load.rowsSkipped,
      issues: load.issues,
      eventsPerCase: total === 0 ? 0 : events.length / total,
      hasActors: events.some((e) => e.actor),
      hasSystems: events.some((e) => e.system),
      hasStatus: events.some((e) => e.status),
    },
    warnings,
  };
  if (options.includeCases) base.cases = cases;

  let report: GhostReport = { ...base, findings: buildFindings(base, cases, locale, maxWaitMinutes) };

  // 4. Plugins: extra findings, then report transforms.
  const ctx: PluginContext = { events, process, locale };
  for (const plugin of plugins) {
    if (!plugin.findings) continue;
    try {
      const extra: Finding[] = plugin.findings(report, ctx).map((f, i) => ({
        ...f,
        kind: 'plugin',
        id: `plugin:${plugin.name}:${f.id || i}`,
      }));
      report = { ...report, findings: sortFindings([...report.findings, ...extra]) };
    } catch (error) {
      warnings.push(`Plugin "${plugin.name}" failed while adding findings: ${(error as Error).message}`);
    }
  }
  for (const plugin of plugins) {
    if (!plugin.transformReport) continue;
    try {
      report = plugin.transformReport(report, ctx);
    } catch (error) {
      warnings.push(`Plugin "${plugin.name}" failed while transforming the report: ${(error as Error).message}`);
    }
  }
  return report;
}

export interface AnalyzeInput {
  /** CSV text, JSON text, an array of rows or `{ events: [...] }`. */
  events: unknown;
  process: unknown;
  format?: 'csv' | 'json';
  options?: AnalysisOptions;
  maxEvents?: number;
}

/** Load + validate + analyze in one call. Throws GhostWorkInputError on bad input. */
export function analyzeInput(input: AnalyzeInput): GhostReport {
  const process = normalizeProcess(input.process);
  const load = loadEvents(input.events, {
    ...(input.format ? { format: input.format } : {}),
    ...(input.maxEvents ? { maxEvents: input.maxEvents } : {}),
  });
  return analyze(load, process, input.options);
}
