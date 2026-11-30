import { categoryLabel, GHOST_CATEGORIES } from './categories.js';
import { normalizeKey, sum } from './text.js';
import type {
  ActivityRow,
  CaseAnalysis,
  CategoryBreakdown,
  DebtEdge,
  DebtNode,
  FailureDemand,
  Locale,
  WorkCategory,
  WorkSegment,
} from './types.js';

export function nodeId(category: WorkCategory, activity: string): string {
  return `${category}:${normalizeKey(activity)}`;
}

interface ActivityAccumulator {
  activity: string;
  category: WorkCategory;
  minutes: number;
  occurrences: number;
  cases: Set<string>;
  offSystem: boolean;
  failureDemand: boolean;
  confidence: number;
  reasons: Map<string, number>;
}

/** The "where does the time really go" table, one row per activity and category. */
export function buildActivityRows(cases: readonly CaseAnalysis[], locale: Locale): ActivityRow[] {
  const total = cases.length || 1;
  const acc = new Map<string, ActivityAccumulator>();
  for (const c of cases) {
    for (const s of c.segments) {
      const id = nodeId(s.category, s.activity);
      let row = acc.get(id);
      if (!row) {
        row = {
          activity: s.activity,
          category: s.category,
          minutes: 0,
          occurrences: 0,
          cases: new Set(),
          offSystem: false,
          failureDemand: false,
          confidence: 0,
          reasons: new Map(),
        };
        acc.set(id, row);
      }
      row.minutes += s.minutes;
      row.occurrences += 1;
      row.cases.add(c.caseId);
      row.offSystem ||= s.offSystem === true;
      row.failureDemand ||= s.failureDemand === true;
      row.confidence += s.confidence;
      row.reasons.set(s.reason, (row.reasons.get(s.reason) ?? 0) + 1);
    }
  }

  const rows: ActivityRow[] = [...acc.values()].map((r) => {
    const topReason = [...r.reasons.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
    return {
      activity: r.activity,
      category: r.category,
      label: categoryLabel(r.category, locale),
      minutesPerCase: r.minutes / total,
      minutesWhenPresent: r.minutes / r.cases.size,
      frequency: r.cases.size / total,
      occurrences: r.occurrences,
      offSystem: r.offSystem,
      failureDemand: r.failureDemand,
      confidence: r.confidence / r.occurrences,
      reason: topReason,
    };
  });

  return rows.sort((a, b) => {
    const officialA = a.category === 'official' ? 0 : 1;
    const officialB = b.category === 'official' ? 0 : 1;
    return officialA - officialB || b.minutesPerCase - a.minutesPerCase;
  });
}

export function buildBreakdown(cases: readonly CaseAnalysis[], locale: Locale): CategoryBreakdown[] {
  const total = cases.length || 1;
  const hidden = sum(cases.map((c) => c.ghostMinutes + c.waitingMinutes));
  const categories: WorkCategory[] = ['official', ...GHOST_CATEGORIES];
  return categories
    .map((category) => {
      let minutes = 0;
      let occurrences = 0;
      let affected = 0;
      for (const c of cases) {
        const segs = c.segments.filter((s) => s.category === category);
        if (segs.length > 0) affected += 1;
        occurrences += segs.length;
        minutes += sum(segs.map((s) => s.minutes));
      }
      return {
        category,
        label: categoryLabel(category, locale),
        minutesPerCase: minutes / total,
        share: category === 'official' || hidden === 0 ? 0 : minutes / hidden,
        occurrences,
        casesAffected: affected,
      };
    })
    .filter((b) => b.occurrences > 0)
    .sort((a, b) => (a.category === 'official' ? -1 : b.category === 'official' ? 1 : b.minutesPerCase - a.minutesPerCase));
}

/**
 * Pick the official step a piece of ghost work "orbits": the closest one in time,
 * preferring steps with real standard time over zero-minute automated checks.
 */
function anchorFor(segment: WorkSegment, allOfficials: readonly WorkSegment[]): WorkSegment | undefined {
  const timed = allOfficials.filter((o) => o.minutes > 0);
  const officials = timed.length > 0 ? timed : allOfficials;
  let next: WorkSegment | undefined;
  let prev: WorkSegment | undefined;
  for (const o of officials) {
    if (o.start >= segment.end && (!next || o.start < next.start)) next = o;
    if (o.end <= segment.start && (!prev || o.end > prev.end)) prev = o;
  }
  if (next && prev) return next.start - segment.end <= segment.start - prev.end ? next : prev;
  return next ?? prev ?? officials[0];
}

export const WAITING_NODE_ID = 'waiting:*';

/**
 * The invisible operational debt map: official steps on the surface, the ghost
 * work orbiting each of them below, and failure → failure-demand links.
 */
export function buildDebtMap(
  cases: readonly CaseAnalysis[],
  rows: readonly ActivityRow[],
  failureDemand: readonly FailureDemand[],
  locale: Locale = 'en',
): { nodes: DebtNode[]; edges: DebtEdge[] } {
  const total = cases.length || 1;
  // All waiting gaps collapse into one node: the map is about where work orbits, not every gap.
  const nodes: DebtNode[] = rows
    .filter((r) => r.category !== 'waiting')
    .map((r) => ({
      id: nodeId(r.category, r.activity),
      label: r.activity,
      kind: r.category === 'official' ? 'official' : 'ghost',
      category: r.category,
      minutesPerCase: r.minutesPerCase,
      frequency: r.frequency,
    }));
  const waitingRows = rows.filter((r) => r.category === 'waiting');
  if (waitingRows.length > 0) {
    const casesWithWaiting = cases.filter((c) => c.segments.some((s) => s.category === 'waiting')).length;
    nodes.push({
      id: WAITING_NODE_ID,
      label: categoryLabel('waiting', locale),
      kind: 'ghost',
      category: 'waiting',
      minutesPerCase: sum(waitingRows.map((r) => r.minutesPerCase)),
      frequency: casesWithWaiting / total,
    });
    nodes.sort((a, b) => (a.kind === b.kind ? b.minutesPerCase - a.minutesPerCase : a.kind === 'official' ? -1 : 1));
  }

  const edgeMinutes = new Map<string, DebtEdge>();
  const addEdge = (from: string, to: string, kind: DebtEdge['kind'], minutes: number) => {
    if (from === to) return;
    const id = `${kind}|${from}|${to}`;
    const edge = edgeMinutes.get(id) ?? { from, to, kind, minutesPerCase: 0 };
    edge.minutesPerCase += minutes / total;
    edgeMinutes.set(id, edge);
  };

  for (const c of cases) {
    const officials = c.segments.filter((s) => s.category === 'official');
    if (officials.length === 0) continue;
    for (const s of c.segments) {
      if (s.category === 'official') continue;
      const anchor = anchorFor(s, officials);
      const from = s.category === 'waiting' ? WAITING_NODE_ID : nodeId(s.category, s.activity);
      if (anchor) addEdge(from, nodeId('official', anchor.activity), 'orbits', s.minutes);
    }
  }

  // Failure demand links: from the failing step to the work it creates.
  const byKey = new Map<string, DebtNode>();
  for (const n of nodes) {
    const key = normalizeKey(n.label);
    const existing = byKey.get(key);
    if (!existing || n.kind === 'official') byKey.set(key, n);
  }
  for (const fd of failureDemand) {
    const from = byKey.get(normalizeKey(fd.trigger));
    const to = byKey.get(normalizeKey(fd.activity));
    if (from && to) {
      const edge: DebtEdge = { from: from.id, to: to.id, kind: 'triggers', minutesPerCase: fd.minutesPerCase };
      edgeMinutes.set(`triggers|${from.id}|${to.id}`, edge);
    }
  }

  return { nodes, edges: [...edgeMinutes.values()].sort((a, b) => b.minutesPerCase - a.minutesPerCase) };
}
