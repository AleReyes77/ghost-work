import { normalizeKey } from './text.js';
import type { CaseAnalysis, FailureDemand, KeyPersonRisk, WorkSegment } from './types.js';

/** Segments that come from a real event (not waiting gaps, overruns or estimates). */
export function isObserved(segment: WorkSegment): boolean {
  return segment.ruleId !== 'gap' && segment.ruleId !== 'overrun' && segment.ruleId !== 'interruption';
}

function isCandidateGhost(segment: WorkSegment): boolean {
  return (
    isObserved(segment) &&
    segment.category !== 'official' &&
    segment.category !== 'waiting' &&
    segment.category !== 'overrun' &&
    segment.category !== 'interruption'
  );
}

interface Trigger {
  name: string;
  kind: 'failed-step' | 'error-handling';
  /** caseId → time of the first failure */
  failures: Map<string, number>;
}

/**
 * Failure demand: work that only exists because another step failed.
 * For every pair (failing step T, ghost activity G) it compares how often G
 * happens after T fails with how often G happens when T did not fail.
 */
export function detectFailureDemand(cases: readonly CaseAnalysis[]): FailureDemand[] {
  const total = cases.length;
  if (total < 5) return [];

  const triggers = new Map<string, Trigger>();
  for (const c of cases) {
    for (const s of c.segments) {
      if (!isObserved(s)) continue;
      if (!s.failed && s.category !== 'error-resolution') continue;
      const key = normalizeKey(s.activity);
      let trigger = triggers.get(key);
      if (!trigger) {
        trigger = { name: s.activity, kind: s.failed ? 'failed-step' : 'error-handling', failures: new Map() };
        triggers.set(key, trigger);
      }
      if (!trigger.failures.has(c.caseId)) trigger.failures.set(c.caseId, s.end);
    }
  }

  const candidates = new Map<string, string>();
  for (const c of cases) {
    for (const s of c.segments) if (isCandidateGhost(s)) candidates.set(normalizeKey(s.activity), s.activity);
  }

  const best = new Map<string, FailureDemand & { triggerKey: string }>();
  for (const [triggerKey, trigger] of triggers) {
    const failing = trigger.failures.size;
    const healthy = total - failing;
    if (failing < 3 || healthy < 3) continue;

    for (const [activityKey, activityName] of candidates) {
      if (activityKey === triggerKey) continue;
      let after = 0;
      let elsewhere = 0;
      let minutes = 0;
      for (const c of cases) {
        const failureTime = trigger.failures.get(c.caseId);
        const matches = c.segments.filter((s) => isCandidateGhost(s) && normalizeKey(s.activity) === activityKey);
        if (matches.length === 0) continue;
        if (failureTime !== undefined) {
          const following = matches.filter((s) => s.start >= failureTime);
          if (following.length > 0) {
            after += 1;
            minutes += following.reduce((acc, s) => acc + s.minutes, 0);
          }
        } else {
          elsewhere += 1;
        }
      }
      const withFailure = after / failing;
      const withoutFailure = elsewhere / healthy;
      const lift = withFailure / ((elsewhere + 0.5) / (healthy + 1));
      // "Only because": frequent after the failure, rare without it.
      if (after < 3 || withFailure < 0.5 || withoutFailure > 0.2 || lift < 3) continue;

      const current = best.get(activityKey);
      if (!current || lift > current.lift) {
        best.set(activityKey, {
          activity: activityName,
          trigger: trigger.name,
          triggerKind: trigger.kind,
          triggerKey,
          withFailure,
          withoutFailure,
          lift,
          minutesPerCase: minutes / total,
          cases: after,
        });
      }
    }
  }

  // Mark the segments so the activity table and the debt map can show it.
  for (const [activityKey, fd] of best) {
    const trigger = triggers.get(fd.triggerKey)!;
    for (const c of cases) {
      const failureTime = trigger.failures.get(c.caseId);
      if (failureTime === undefined) continue;
      for (const s of c.segments) {
        if (isCandidateGhost(s) && normalizeKey(s.activity) === activityKey && s.start >= failureTime) {
          s.failureDemand = true;
        }
      }
    }
  }

  return [...best.values()]
    .map(({ triggerKey: _ignored, ...fd }) => fd)
    .sort((a, b) => b.minutesPerCase - a.minutesPerCase);
}

/**
 * Key-person dependency: an activity that (almost) only one person performs.
 * Needs at least three people in the data to be meaningful.
 */
export function detectKeyPersonRisks(cases: readonly CaseAnalysis[]): KeyPersonRisk[] {
  const actors = new Set<string>();
  const byActivity = new Map<string, { name: string; counts: Map<string, number>; total: number }>();
  for (const c of cases) {
    for (const s of c.segments) {
      if (!isObserved(s) || !s.actor) continue;
      actors.add(s.actor);
      const key = normalizeKey(s.activity);
      let entry = byActivity.get(key);
      if (!entry) {
        entry = { name: s.activity, counts: new Map(), total: 0 };
        byActivity.set(key, entry);
      }
      entry.total += 1;
      entry.counts.set(s.actor, (entry.counts.get(s.actor) ?? 0) + 1);
    }
  }
  if (actors.size < 3) return [];

  const risks: KeyPersonRisk[] = [];
  for (const entry of byActivity.values()) {
    if (entry.total < 5) continue;
    let topActor = '';
    let topCount = 0;
    for (const [actor, count] of entry.counts) {
      if (count > topCount) {
        topActor = actor;
        topCount = count;
      }
    }
    const share = topCount / entry.total;
    if (share >= 0.8) risks.push({ activity: entry.name, actor: topActor, share, occurrences: entry.total });
  }
  return risks.sort((a, b) => b.occurrences - a.occurrences);
}
