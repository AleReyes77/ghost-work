import { formatNumber, type GhostReport, type Locale } from '@ghost-work/core';

export interface RenderOptions {
  color: boolean;
  width: number;
}

const TEXT: Record<Locale, Record<string, string>> = {
  en: {
    officially: 'Officially',
    really: 'Really',
    invisible: 'Invisible',
    perUnit: 'min /',
    table: 'WHERE THE TIME REALLY GOES',
    perCase: 'min/',
    freq: 'freq',
    total: 'TOTAL REAL ESTIMATE',
    findings: 'WHAT NOBODY KNEW',
    monthly: 'MONTHLY PROJECTION',
    hours: 'hidden hours',
    cost: 'hidden cost',
    official: 'official',
    offSystem: 'off-system',
    failureDemand: 'failure demand',
    cases: 'cases',
    confidence: 'confidence',
    more: 'more rows — use --format md or json for everything',
    note: 'Averages per case · waiting is lead time · interruptions are estimates',
    warnings: 'WARNINGS',
    skipped: 'rows skipped (see dataQuality in --format json)',
  },
  es: {
    officially: 'Oficialmente',
    really: 'En realidad',
    invisible: 'Invisible',
    perUnit: 'min /',
    table: 'A DÓNDE SE VA REALMENTE EL TIEMPO',
    perCase: 'min/',
    freq: 'frec',
    total: 'TOTAL REAL ESTIMADO',
    findings: 'LO QUE NADIE SABÍA',
    monthly: 'PROYECCIÓN MENSUAL',
    hours: 'horas ocultas',
    cost: 'costo oculto',
    official: 'oficial',
    offSystem: 'fuera del sistema',
    failureDemand: 'demanda por fallas',
    cases: 'casos',
    confidence: 'confianza',
    more: 'filas más — usa --format md o json para verlas todas',
    note: 'Promedios por caso · las esperas son tiempo de ciclo · las interrupciones son estimaciones',
    warnings: 'ADVERTENCIAS',
    skipped: 'filas omitidas (ver dataQuality en --format json)',
  },
};

function painter(enabled: boolean) {
  const wrap = (code: string) => (s: string) => (enabled ? `\x1b[${code}m${s}\x1b[0m` : s);
  return {
    bold: wrap('1'),
    dim: wrap('2'),
    cyan: wrap('36'),
    magenta: wrap('35'),
    yellow: wrap('33'),
    red: wrap('31'),
    green: wrap('32'),
  };
}

function bar(value: number, max: number, width: number): string {
  if (max <= 0) return '';
  const cells = Math.max(0, Math.round((value / max) * width));
  return '█'.repeat(cells);
}

function wrapText(text: string, width: number, indent: string): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    if ((line + ' ' + word).trim().length > width) {
      if (line) lines.push(indent + line);
      line = word;
    } else {
      line = (line + ' ' + word).trim();
    }
  }
  if (line) lines.push(indent + line);
  return lines;
}

function truncate(text: string, width: number): string {
  return text.length <= width ? text.padEnd(width) : `${text.slice(0, width - 1)}…`;
}

/** Human-friendly terminal rendering of a report. */
export function renderTable(report: GhostReport, opts: RenderOptions): string {
  const t = TEXT[report.locale];
  const c = painter(opts.color);
  const n = (v: number, d = 1) => formatNumber(v, report.locale, d);
  const width = Math.max(72, Math.min(opts.width, 120));
  const { summary, process } = report;
  const out: string[] = [];

  out.push('');
  out.push(`  ${c.bold(c.cyan('GHOST WORK'))} ${c.dim('·')} ${c.bold(process.name)}`);
  out.push(`  ${c.dim('─'.repeat(width - 4))}`);
  out.push(`  ${t.officially!.padEnd(14)} ${c.bold(n(summary.officialMinutesPerCase).padStart(6))} ${t.perUnit} ${process.unit}`);
  out.push(
    `  ${t.really!.padEnd(14)} ${c.bold(c.magenta(n(summary.realMinutesPerCase).padStart(6)))} ${t.perUnit} ${process.unit}   ${c.bold(c.magenta(`${n(summary.multiplier)}×`))}`,
  );
  const invisible = Math.round(summary.invisibleShare * 100);
  const gauge = 30;
  const filled = Math.round((invisible / 100) * gauge);
  out.push(
    `  ${t.invisible!.padEnd(14)} ${c.bold(`${invisible}%`.padStart(6))}   ${c.magenta('█'.repeat(filled))}${c.dim('░'.repeat(gauge - filled))}`,
  );
  out.push(
    `  ${c.dim(`${formatNumber(summary.cases, report.locale)} ${t.cases} · ${t.confidence} ${Math.round(summary.confidence * 100)}%`)}`,
  );
  out.push('');

  // Activity table
  const nameWidth = Math.max(28, width - 44);
  out.push(`  ${c.bold(t.table!)}`);
  out.push(c.dim(`  ${''.padEnd(nameWidth)} ${(t.perCase! + process.unit).slice(0, 12).padStart(12)} ${t.freq!.padStart(5)}`));
  const rows = report.activities.filter((r) => r.minutesPerCase >= 0.05);
  const shown = rows.slice(0, 18);
  const max = Math.max(...shown.map((r) => r.minutesPerCase), 0.01);
  for (const r of shown) {
    const official = r.category === 'official';
    const tags = [
      official ? t.official : '',
      r.offSystem ? t.offSystem : '',
      r.failureDemand ? t.failureDemand : '',
    ].filter(Boolean);
    const label = `${official ? '●' : '○'} ${r.activity}${tags.length ? ` [${tags.join(', ')}]` : ''}`;
    const name = truncate(label, nameWidth);
    const minutes = n(r.minutesPerCase).padStart(12);
    const freq = `${Math.round(r.frequency * 100)}%`.padStart(5);
    const b = bar(r.minutesPerCase, max, 12);
    out.push(
      `  ${official ? c.bold(name) : name} ${c.bold(minutes)} ${c.dim(freq)}  ${official ? c.cyan(b) : r.failureDemand ? c.red(b) : c.magenta(b)}`,
    );
  }
  if (rows.length > shown.length) out.push(c.dim(`  … ${rows.length - shown.length} ${t.more}`));
  out.push(`  ${c.bold(truncate(t.total!, nameWidth))} ${c.bold(c.magenta(n(summary.realMinutesPerCase).padStart(12)))}`);
  out.push('');

  // Findings
  if (report.findings.length > 0) {
    out.push(`  ${c.bold(t.findings!)}`);
    for (const f of report.findings) {
      const marks = '▲'.repeat(f.severity).padEnd(5);
      const color = f.severity >= 5 ? c.red : f.severity >= 4 ? c.yellow : c.dim;
      out.push(`  ${color(marks)} ${c.bold(f.title)}`);
      out.push(...wrapText(f.message, width - 10, '        ').map((l) => c.dim(l)));
    }
    out.push('');
  }

  // Monthly
  const m = report.monthly;
  out.push(`  ${c.bold(t.monthly!)}`);
  out.push(`  ${t.hours!.padEnd(16)} ${c.bold(formatNumber(m.ghostHours, report.locale))} h`);
  if (m.cost !== null) out.push(`  ${t.cost!.padEnd(16)} ${c.bold(`${m.currency} ${formatNumber(m.cost, report.locale)}`)}`);
  out.push('');

  if (report.dataQuality.rowsSkipped > 0) {
    out.push(c.yellow(`  ${report.dataQuality.rowsSkipped} ${t.skipped}`));
  }
  if (report.warnings.length > 0) {
    out.push(`  ${c.yellow(t.warnings!)}`);
    for (const w of report.warnings) out.push(c.yellow(`  - ${w}`));
  }
  out.push(c.dim(`  ${t.note}`));
  out.push('');
  return out.join('\n');
}
