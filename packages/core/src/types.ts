/**
 * Ghost Work — public data model.
 *
 * Everything the engine consumes and produces is described here. The types are
 * plain JSON-friendly objects (timestamps are epoch milliseconds) so a report can
 * travel unchanged between the engine, the HTTP API and the dashboard.
 */

/** Buckets of time that never show up in the official process. */
export type GhostCategory =
  | 'preparation'
  | 'search'
  | 'correction'
  | 'verification'
  | 'confirmation'
  | 'duplicate-entry'
  | 'error-resolution'
  | 'waiting'
  | 'overrun'
  | 'interruption'
  | 'other';

/** A category label for a single piece of work: visible (official) or ghost. */
export type WorkCategory = GhostCategory | 'official';

export type Locale = 'en' | 'es';

/** One unit of work observed in an authorized source (ERP log, ticket history, time diary…). */
export interface EventRecord {
  /** Identifier of the thing being processed: an order, an invoice, a ticket. */
  caseId: string;
  /** What was done, as written in the source. */
  activity: string;
  /** Start time, epoch milliseconds (UTC). */
  start: number;
  /** End time, epoch milliseconds (UTC). Always >= start. */
  end: number;
  /** Who did it. Pseudonymized in reports unless `revealActors` is set. */
  actor?: string;
  /** Where it happened: the official system, email, phone, a spreadsheet… */
  system?: string;
  /** Outcome reported by the source (ok, error, rejected…), lower-case. */
  status?: string;
  /** Category supplied by the source itself; wins over every heuristic. */
  category?: WorkCategory;
  /** 1-based row/position in the original file, for traceability. */
  row?: number;
}

/** An activity the organization officially counts, with the time it believes it takes. */
export interface OfficialActivity {
  name: string;
  standardMinutes: number;
  /** Other spellings of the same activity found in the logs. */
  aliases?: string[];
}

/** The official view of a process: what management believes happens. */
export interface ProcessDefinition {
  name: string;
  /** What one case is called (order, invoice, ticket). Defaults to "case". */
  unit?: string;
  officialActivities: OfficialActivity[];
  /** Systems where official work is recorded. Work elsewhere is off-system. */
  officialSystems?: string[];
  /** Explicit category per activity name. Wins over heuristics. */
  activityCategories?: Record<string, WorkCategory>;
  /** Fully loaded labor cost per hour, used for the monthly projection. */
  costPerHour?: number;
  currency?: string;
  /** Cases per month. Estimated from the data when omitted. */
  volumePerMonth?: number;
}

export interface AnalysisOptions {
  locale?: Locale;
  /** Gaps shorter than this between two steps are ignored. Default 1. */
  minWaitMinutes?: number;
  /** Gaps longer than this mean the case was parked, not waited on. Default 240. */
  maxWaitMinutes?: number;
  /** Estimated refocus cost each time someone is pulled off a case. Default 2. */
  switchCostMinutes?: number;
  /** Count waiting time in the labor cost projection. Default false. */
  includeWaitingInCost?: boolean;
  /** Show real actor names instead of pseudonyms. Default false. */
  revealActors?: boolean;
  /** Extra classifiers and detectors (open-source or premium). */
  plugins?: GhostWorkPlugin[];
  /** Include per-case detail in the report (bigger output). Default false. */
  includeCases?: boolean;
}

/** Everything a classifier can look at to decide what an event was. */
export interface ClassificationContext {
  event: EventRecord;
  /** The event's case, sorted by start time. */
  caseEvents: readonly EventRecord[];
  /** Position of `event` inside `caseEvents`. */
  index: number;
  /** How many times this activity has appeared in the case so far (1 = first). */
  occurrence: number;
  /** Index of the first official activity in the case, or -1. */
  firstOfficialIndex: number;
  process: NormalizedProcess;
  /** Normalized activity name (lower-case, no accents, single spaces). */
  key: string;
}

export interface Classification {
  category: WorkCategory;
  /** Human-readable explanation of why this category was chosen. */
  reason: string;
  /** 0..1 */
  confidence: number;
  /** Id of the classifier that decided. */
  ruleId: string;
}

export interface Classifier {
  id: string;
  /** Lower runs first. Built-ins use 10–1000; plugins default to 50. */
  priority?: number;
  classify(ctx: ClassificationContext): Classification | null;
}

export interface PluginContext {
  events: readonly EventRecord[];
  process: NormalizedProcess;
  locale: Locale;
}

/**
 * Extension point of the open core. Community plugins live anywhere; premium
 * plugins are distributed privately and plug in through the same interface.
 */
export interface GhostWorkPlugin {
  name: string;
  version?: string;
  tier?: 'community' | 'premium';
  classifiers?: Classifier[];
  /** Adds findings after the built-in detectors ran. */
  findings?(report: GhostReport, ctx: PluginContext): Finding[];
  /** Last chance to enrich or reshape the report. */
  transformReport?(report: GhostReport, ctx: PluginContext): GhostReport;
}

export interface NormalizedOfficialActivity extends OfficialActivity {
  key: string;
  keys: string[];
}

export interface NormalizedProcess {
  name: string;
  unit: string;
  officialActivities: NormalizedOfficialActivity[];
  officialSystems: string[];
  activityCategories: Record<string, WorkCategory>;
  costPerHour?: number;
  currency: string;
  volumePerMonth?: number;
  /** Sum of standard minutes: the time the organization believes one case takes. */
  declaredMinutes: number;
}

/** A reconstructed piece of work (real or estimated) attached to a case. */
export interface WorkSegment {
  caseId: string;
  activity: string;
  category: WorkCategory;
  minutes: number;
  start: number;
  end: number;
  actor?: string;
  system?: string;
  reason: string;
  confidence: number;
  ruleId: string;
  /** True when the work exists only because another step failed. */
  failureDemand?: boolean;
  /** True when the work happened outside the official systems. */
  offSystem?: boolean;
  /** True when the source reported this step as failed (error, rejected…). */
  failed?: boolean;
  /** Original activity name when the label was rewritten (e.g. a repeated official step). */
  baseActivity?: string;
}

export interface CaseAnalysis {
  caseId: string;
  /** Time the organization believes this case took (standard minutes). */
  officialMinutes: number;
  /** Hidden effort: everything except official standard time and waiting. */
  ghostMinutes: number;
  waitingMinutes: number;
  /** official + ghost + waiting */
  realMinutes: number;
  /** Gaps longer than maxWaitMinutes (case parked). Not counted as work. */
  parkedMinutes: number;
  handoffs: number;
  segments: WorkSegment[];
}

export interface CategoryBreakdown {
  category: WorkCategory;
  label: string;
  minutesPerCase: number;
  /** Share of all hidden time (ghost + waiting). 0..1. Zero for "official". */
  share: number;
  occurrences: number;
  casesAffected: number;
}

export interface ActivityRow {
  activity: string;
  category: WorkCategory;
  label: string;
  /** Total minutes divided by number of cases: comparable with the official time. */
  minutesPerCase: number;
  /** Average duration when the activity happens. */
  minutesWhenPresent: number;
  /** Share of cases where it happens. 0..1 */
  frequency: number;
  occurrences: number;
  offSystem: boolean;
  failureDemand: boolean;
  confidence: number;
  reason: string;
}

export interface DebtNode {
  id: string;
  label: string;
  kind: 'official' | 'ghost';
  category: WorkCategory;
  minutesPerCase: number;
  frequency: number;
}

export interface DebtEdge {
  from: string;
  to: string;
  /** orbits: ghost work around an official step · triggers: failure → failure demand */
  kind: 'orbits' | 'triggers';
  minutesPerCase: number;
}

export interface KeyPersonRisk {
  activity: string;
  actor: string;
  share: number;
  occurrences: number;
}

export interface FailureDemand {
  activity: string;
  trigger: string;
  /** failed-step: the source reported the step as failed · error-handling: an error-resolution activity */
  triggerKind: 'failed-step' | 'error-handling';
  /** Probability of the activity in cases where the trigger failed. */
  withFailure: number;
  /** Probability of the activity in cases where it did not. */
  withoutFailure: number;
  lift: number;
  minutesPerCase: number;
  cases: number;
}

export type FindingKind =
  | 'multiplier'
  | 'top-category'
  | 'off-system'
  | 'failure-demand'
  | 'key-person'
  | 'rework'
  | 'interruptions'
  | 'waiting'
  | 'handoffs'
  | 'cost'
  | 'plugin';

export interface Finding {
  id: string;
  kind: FindingKind;
  /** 1 (curiosity) .. 5 (structural problem) */
  severity: number;
  title: string;
  message: string;
  /** The numbers behind the message, for re-rendering or auditing. */
  evidence: Record<string, number | string>;
}

export interface DataQuality {
  rowsRead: number;
  rowsUsed: number;
  rowsSkipped: number;
  issues: ValidationIssue[];
  /** Events per case on average. */
  eventsPerCase: number;
  hasActors: boolean;
  hasSystems: boolean;
  hasStatus: boolean;
}

export interface ValidationIssue {
  row: number;
  field: string;
  message: string;
}

export interface GhostReport {
  schemaVersion: 1;
  engine: { name: 'ghost-work'; version: string; plugins: { name: string; version?: string; tier?: string }[] };
  generatedAt: string;
  locale: Locale;
  process: {
    name: string;
    unit: string;
    declaredMinutes: number;
    officialActivities: { name: string; standardMinutes: number }[];
    officialSystems: string[];
  };
  period: { from: string | null; to: string | null; days: number };
  summary: {
    cases: number;
    officialMinutesPerCase: number;
    ghostMinutesPerCase: number;
    waitingMinutesPerCase: number;
    realMinutesPerCase: number;
    /** real / official */
    multiplier: number;
    /** (ghost + waiting) / real */
    invisibleShare: number;
    /** Minutes-weighted average confidence of the reconstruction. 0..1 */
    confidence: number;
    offSystemShare: number;
    handoffsPerCase: number;
    parkedCases: number;
  };
  monthly: {
    volume: number;
    volumeSource: 'declared' | 'estimated';
    ghostHours: number;
    waitingHours: number;
    cost: number | null;
    currency: string;
  };
  breakdown: CategoryBreakdown[];
  activities: ActivityRow[];
  debtMap: { nodes: DebtNode[]; edges: DebtEdge[] };
  dependencies: { keyPersonRisks: KeyPersonRisk[]; handoffsPerCase: number };
  failureDemand: FailureDemand[];
  interruptions: { count: number; minutesPerCase: number; switchCostMinutes: number };
  findings: Finding[];
  dataQuality: DataQuality;
  /** Non-fatal problems, e.g. a plugin that threw. */
  warnings: string[];
  /** Optional per-case detail (only when requested). */
  cases?: CaseAnalysis[];
}
