import { formatNumber } from './i18n.js';
import type { GhostReport } from './types.js';

const TEXT = {
  en: {
    title: 'Ghost Work report',
    believed: 'Officially',
    real: 'Real estimate',
    invisible: 'Invisible share',
    cases: 'Cases analyzed',
    confidence: 'Reconstruction confidence',
    table: 'Where the time really goes',
    activity: 'Activity',
    category: 'Category',
    minutes: 'Min per',
    frequency: 'Frequency',
    total: 'Total real estimate',
    findings: 'What nobody knew',
    monthly: 'Monthly projection',
    hours: 'Hidden hours / month',
    cost: 'Hidden cost / month',
    offSystem: 'off-system',
    failureDemand: 'failure demand',
    period: 'Period',
    note: 'Times are averages per case. Waiting is lead time, not effort. Interruptions are estimates.',
  },
  es: {
    title: 'Informe Ghost Work',
    believed: 'Oficialmente',
    real: 'Estimado real',
    invisible: 'Porcentaje invisible',
    cases: 'Casos analizados',
    confidence: 'Confianza de la reconstrucción',
    table: 'A dónde se va realmente el tiempo',
    activity: 'Actividad',
    category: 'Categoría',
    minutes: 'Min por',
    frequency: 'Frecuencia',
    total: 'Total real estimado',
    findings: 'Lo que nadie sabía',
    monthly: 'Proyección mensual',
    hours: 'Horas ocultas / mes',
    cost: 'Costo oculto / mes',
    offSystem: 'fuera del sistema',
    failureDemand: 'demanda por fallas',
    period: 'Periodo',
    note: 'Tiempos promedio por caso. Las esperas son tiempo de ciclo, no esfuerzo. Las interrupciones son estimaciones.',
  },
} as const;

function cell(value: string): string {
  // Escape backslashes first, then pipes, so a value can never break out of its table cell.
  return value.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

/** Renders a report as GitHub-flavored Markdown (for wikis, PRs, emails). */
export function toMarkdown(report: GhostReport, options: { maxRows?: number } = {}): string {
  const t = TEXT[report.locale];
  const n = (v: number, d = 1) => formatNumber(v, report.locale, d);
  const { summary, process, monthly } = report;
  const unit = process.unit;
  const lines: string[] = [];

  lines.push(`# ${t.title}: ${cell(process.name)}`, '');
  lines.push(`| | |`, `|---|---|`);
  lines.push(`| ${t.believed} | **${n(summary.officialMinutesPerCase)} min** / ${unit} |`);
  lines.push(`| ${t.real} | **${n(summary.realMinutesPerCase)} min** / ${unit} (${n(summary.multiplier)}×) |`);
  lines.push(`| ${t.invisible} | ${Math.round(summary.invisibleShare * 100)}% |`);
  lines.push(`| ${t.cases} | ${formatNumber(summary.cases, report.locale)} |`);
  lines.push(`| ${t.confidence} | ${Math.round(summary.confidence * 100)}% |`);
  if (report.period.from && report.period.to) {
    lines.push(`| ${t.period} | ${report.period.from.slice(0, 10)} → ${report.period.to.slice(0, 10)} |`);
  }
  lines.push('');

  lines.push(`## ${t.table}`, '');
  lines.push(`| ${t.activity} | ${t.category} | ${t.minutes} ${unit} | ${t.frequency} |`, '|---|---|---:|---:|');
  const rows = report.activities.filter((r) => r.minutesPerCase >= 0.05).slice(0, options.maxRows ?? 25);
  for (const r of rows) {
    const tags = [r.offSystem ? t.offSystem : '', r.failureDemand ? t.failureDemand : ''].filter(Boolean);
    const name = r.category === 'official' ? `**${cell(r.activity)}**` : cell(r.activity);
    lines.push(
      `| ${name}${tags.length ? ` _(${tags.join(', ')})_` : ''} | ${cell(r.label)} | ${n(r.minutesPerCase)} | ${Math.round(r.frequency * 100)}% |`,
    );
  }
  lines.push(`| **${t.total}** | | **${n(summary.realMinutesPerCase)}** | |`, '');

  if (report.findings.length > 0) {
    lines.push(`## ${t.findings}`, '');
    for (const f of report.findings) lines.push(`- **${cell(f.title)}** — ${cell(f.message)}`);
    lines.push('');
  }

  lines.push(`## ${t.monthly}`, '');
  lines.push(`- ${t.hours}: **${formatNumber(monthly.ghostHours, report.locale)}** h`);
  if (monthly.cost !== null) lines.push(`- ${t.cost}: **${monthly.currency} ${formatNumber(monthly.cost, report.locale)}**`);
  lines.push('', `> ${t.note}`, '');
  return lines.join('\n');
}
