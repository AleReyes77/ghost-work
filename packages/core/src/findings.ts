import { categoryLabel } from './categories.js';
import { formatFinding, formatNumber } from './i18n.js';
import { normalizeKey, percent } from './text.js';
import type { CaseAnalysis, Finding, FindingKind, GhostReport, Locale } from './types.js';

type BuiltInKind = Exclude<FindingKind, 'plugin'>;

/**
 * Turns the numbers into discoveries: the things nobody knew were happening.
 * Each finding keeps its evidence so it can be audited or re-rendered.
 */
export function buildFindings(
  report: Omit<GhostReport, 'findings'>,
  cases: readonly CaseAnalysis[],
  locale: Locale,
  maxWaitMinutes: number,
): Finding[] {
  const findings: Finding[] = [];
  const n = (value: number, decimals = 0) => formatNumber(value, locale, decimals);
  const { summary, process, monthly } = report;
  const unit = process.unit;

  const push = (kind: BuiltInKind, severity: number, params: Record<string, string | number>, suffix = '') => {
    const text = formatFinding(locale, kind, params);
    findings.push({ id: suffix ? `${kind}:${suffix}` : kind, kind, severity, ...text, evidence: params });
  };

  if (summary.officialMinutesPerCase > 0 && summary.cases > 0) {
    const m = summary.multiplier;
    push('multiplier', m >= 3 ? 5 : m >= 2 ? 4 : m >= 1.5 ? 3 : 2, {
      process: process.name,
      unit,
      official: n(summary.officialMinutesPerCase, 1),
      real: n(summary.realMinutesPerCase, 1),
      multiplier: n(m, 1),
      invisible: percent(summary.invisibleShare),
    });
  }

  // Waiting has its own finding; the top block is about effort.
  const hidden = report.breakdown.filter((b) => b.category !== 'official' && b.category !== 'waiting');
  const top = hidden[0];
  if (top && top.minutesPerCase >= 0.5) {
    push('top-category', 3, {
      category: categoryLabel(top.category, locale),
      minutes: n(top.minutesPerCase, 1),
      share: percent(top.share),
      unit,
    });
  }

  if (summary.offSystemShare >= 0.1) {
    const channels = new Map<string, number>();
    for (const c of cases) {
      for (const s of c.segments) if (s.offSystem && s.system) channels.set(s.system, (channels.get(s.system) ?? 0) + 1);
    }
    const names = [...channels.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name]) => name);
    push('off-system', summary.offSystemShare >= 0.5 ? 4 : 3, {
      share: percent(summary.offSystemShare),
      channels: names.join(', ') || '—',
      unit,
    });
  }

  for (const fd of report.failureDemand.slice(0, 3)) {
    push(
      'failure-demand',
      5,
      {
        activity: fd.activity,
        trigger: fd.trigger,
        triggerPhrase: triggerPhrase(locale, fd.trigger, fd.triggerKind),
        withFailure: percent(fd.withFailure),
        withoutFailure: percent(fd.withoutFailure),
        lift: fd.lift > 50 ? '>50' : n(fd.lift, 1),
        minutes: n(fd.minutesPerCase, 1),
        unit,
      },
      normalizeKey(fd.activity),
    );
  }

  for (const risk of report.dependencies.keyPersonRisks.slice(0, 3)) {
    push(
      'key-person',
      4,
      { activity: risk.activity, actor: risk.actor, share: percent(risk.share), occurrences: risk.occurrences },
      normalizeKey(risk.activity),
    );
  }

  // Rework of official steps.
  const reworkCases = new Map<string, { name: string; cases: Set<string> }>();
  for (const c of cases) {
    for (const s of c.segments) {
      if (s.ruleId !== 'official-rework') continue;
      const name = s.baseActivity ?? s.activity;
      const key = normalizeKey(name);
      const entry = reworkCases.get(key) ?? { name, cases: new Set<string>() };
      entry.cases.add(c.caseId);
      reworkCases.set(key, entry);
    }
  }
  for (const [key, entry] of reworkCases) {
    const share = entry.cases.size / (summary.cases || 1);
    if (share >= 0.05) push('rework', 3, { activity: entry.name, share: percent(share), unit }, key);
  }

  if (report.interruptions.count >= 5 && report.interruptions.minutesPerCase >= 0.5) {
    push('interruptions', report.interruptions.minutesPerCase >= 3 ? 3 : 2, {
      count: report.interruptions.count,
      minutes: n(report.interruptions.minutesPerCase, 1),
      unit,
    });
  }

  if (summary.waitingMinutesPerCase >= 1) {
    push('waiting', summary.waitingMinutesPerCase >= 10 ? 4 : 3, {
      minutes: n(summary.waitingMinutesPerCase, 1),
      parked: summary.parkedCases,
      max: maxWaitMinutes,
      unit,
    });
  }

  if (summary.handoffsPerCase >= 2) {
    push('handoffs', summary.handoffsPerCase >= 4 ? 3 : 2, { handoffs: n(summary.handoffsPerCase, 1), unit });
  }

  if (monthly.cost !== null && monthly.ghostHours >= 1) {
    push('cost', 4, {
      hours: n(monthly.ghostHours),
      volume: n(monthly.volume),
      currency: monthly.currency,
      cost: n(monthly.cost),
      unit,
    });
  }

  return sortFindings(findings);
}

function triggerPhrase(locale: Locale, trigger: string, kind: 'failed-step' | 'error-handling'): string {
  if (locale === 'es') return kind === 'failed-step' ? `"${trigger}" falla` : `hubo que "${trigger}"`;
  return kind === 'failed-step' ? `"${trigger}" fails` : `someone had to "${trigger}"`;
}

export function sortFindings(findings: Finding[]): Finding[] {
  const order: Record<FindingKind, number> = {
    multiplier: 0,
    cost: 1,
    'failure-demand': 2,
    'key-person': 3,
    'off-system': 4,
    'top-category': 5,
    rework: 6,
    waiting: 7,
    interruptions: 8,
    handoffs: 9,
    plugin: 10,
  };
  return [...findings].sort((a, b) => b.severity - a.severity || order[a.kind] - order[b.kind]);
}
