// Charts are plain SVG/HTML built with DOM APIs (no innerHTML with data),
// so labels coming from uploaded files can never inject markup.
import { num, t } from './i18n.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'text') node.textContent = value;
    else if (key === 'class') node.className = value;
    else node.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

export function svg(tag, attrs = {}, ...children) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'text') node.textContent = value;
    else node.setAttribute(key, String(value));
  }
  for (const child of children.flat()) if (child) node.append(child);
  return node;
}

function clip(text, maxChars) {
  return text.length <= maxChars ? text : `${text.slice(0, Math.max(1, maxChars - 1))}…`;
}

// ---------------------------------------------------------------- tooltip

export function createTooltip(node) {
  function show(lines, x, y) {
    node.replaceChildren(el('strong', { text: lines[0] }), ...lines.slice(1).map((l) => el('span', { text: l })));
    node.hidden = false;
    const rect = node.getBoundingClientRect();
    const left = Math.min(window.innerWidth - rect.width - 12, x + 14);
    const top = y + rect.height + 18 > window.innerHeight ? y - rect.height - 14 : y + 14;
    node.style.left = `${Math.max(8, left)}px`;
    node.style.top = `${Math.max(8, top)}px`;
  }
  function hide() {
    node.hidden = true;
  }
  function attach(target, lines) {
    target.addEventListener('pointermove', (e) => show(lines(), e.clientX, e.clientY));
    target.addEventListener('pointerleave', hide);
    target.addEventListener('focus', () => {
      const r = target.getBoundingClientRect();
      show(lines(), r.left + r.width / 2, r.top + r.height / 2);
    });
    target.addEventListener('blur', hide);
  }
  return { attach, hide };
}

// ---------------------------------------------------------------- ghost bar

function niceMax(value) {
  const step = value > 60 ? 20 : value > 30 ? 10 : 5;
  return { max: Math.max(step, Math.ceil(value / step) * step), step };
}

/** The signature chart: the official time in solid ink, the hidden work hatched behind it. */
export function renderGhostBar(container, report, lang, tooltip) {
  const width = Math.max(320, container.clientWidth);
  const unit = report.process.unit;
  const segments = report.breakdown
    .filter((b) => b.minutesPerCase > 0.01)
    .map((b) => ({ ...b, official: b.category === 'official' }));
  const total = report.summary.realMinutesPerCase;
  const { max, step } = niceMax(total);
  const x = (minutes) => (minutes / max) * width;

  const barY = 34;
  const barH = 56;
  const axisY = barY + barH + 8;
  const labelsY = axisY + 44;
  const height = labelsY + 40;
  const root = svg('svg', {
    viewBox: `0 0 ${width} ${height}`,
    width,
    height,
    role: 'img',
    'aria-label': t(lang, 'claim', {
      process: report.process.name,
      minutes: num(lang, report.summary.officialMinutesPerCase),
      unit,
    }),
  });

  let cursor = 0;
  segments.forEach((s, i) => {
    const x0 = x(cursor);
    const w = Math.max(1, x(s.minutesPerCase) - 2);
    cursor += s.minutesPerCase;
    const g = svg('g', { class: 'bar-segment', tabindex: 0, 'aria-label': `${s.label}: ${num(lang, s.minutesPerCase)} min` });
    g.style.animationDelay = `${i * 70}ms`;
    if (s.official) {
      g.append(svg('rect', { x: x0, y: barY, width: w, height: barH, class: 'f-official' }));
    } else {
      const fill = s.category === 'waiting' ? 'f-ghost-dots' : 'f-ghost-hatch';
      g.append(
        svg('rect', { x: x0, y: barY, width: w, height: barH, class: fill }),
        svg('rect', { x: x0 + 0.75, y: barY + 0.75, width: Math.max(0, w - 1.5), height: barH - 1.5, class: 's-ghost', fill: 'none', 'stroke-width': 1.5 }),
      );
    }
    tooltip.attach(g, () => [
      s.label,
      t(lang, 'tooltipMinutes', { value: num(lang, s.minutesPerCase), unit }),
      s.official ? '' : t(lang, 'tooltipShare', { value: Math.round(s.share * 100) }),
    ].filter(Boolean));
    root.append(g);

    if (w >= 96) {
      const chars = Math.floor((w - 6) / 7.2);
      root.append(
        svg('text', { x: x0 + 2, y: labelsY, class: 't-body f-ink', text: clip(s.label, chars) }),
        svg('text', { x: x0 + 2, y: labelsY + 18, class: 't-small f-ink-2', text: `${num(lang, s.minutesPerCase)} min` }),
      );
    }
  });

  // Where the official story ends.
  const officialEnd = x(report.summary.officialMinutesPerCase);
  root.append(
    svg('line', { x1: officialEnd, x2: officialEnd, y1: 10, y2: barY + barH, class: 's-ink', 'stroke-width': 2 }),
    svg('text', {
      x: officialEnd + 6,
      y: 22,
      class: 't-small f-ink',
      text: `${t(lang, 'officialMark')}: ${num(lang, report.summary.officialMinutesPerCase)} min`,
    }),
  );

  // Axis
  for (let v = 0; v <= max; v += step) {
    const xv = Math.min(width - 1, x(v));
    root.append(
      svg('line', { x1: xv, x2: xv, y1: axisY, y2: axisY + 5, class: 's-ink-2', 'stroke-width': 1 }),
      svg('text', {
        x: xv,
        y: axisY + 19,
        class: 't-small f-ink-2',
        'text-anchor': v === 0 ? 'start' : v === max ? 'end' : 'middle',
        text: String(v),
      }),
    );
  }
  root.append(svg('text', { x: width, y: 22, 'text-anchor': 'end', class: 't-small f-ink-2', text: t(lang, 'axis', { unit }) }));

  container.replaceChildren(root);
}

// ---------------------------------------------------------------- dumbbell

/** Probability of the work with vs. without the failure: two dots on a 0–100% line. */
export function renderDumbbell(fd, lang) {
  const withPct = Math.round(fd.withFailure * 100);
  const withoutPct = Math.round(fd.withoutFailure * 100);
  const track = el('div', { class: 'db-track', role: 'img', 'aria-label': `${withPct}% / ${withoutPct}%` });
  const span = el('div', { class: 'db-span' });
  span.style.left = `${withoutPct}%`;
  span.style.width = `${Math.max(0, withPct - withoutPct)}%`;
  const a = el('div', { class: 'db-dot without' });
  a.style.left = `${withoutPct}%`;
  const b = el('div', { class: 'db-dot with' });
  b.style.left = `${withPct}%`;
  track.append(span, a, b);
  return el(
    'div',
    { class: 'dumbbell' },
    el('strong', { text: fd.activity }),
    track,
    el(
      'small',
      {},
      `${withPct}% ${t(lang, 'withFailure', { trigger: fd.trigger })}; ${withoutPct}% ${t(lang, 'withoutFailure')}. `,
      t(lang, 'tooltipMinutes', { value: num(lang, fd.minutesPerCase), unit: '' }).trim(),
    ),
  );
}

// ---------------------------------------------------------------- debt map

/**
 * Operational debt map. Official steps on the surface, hidden work orbiting
 * below its anchor step, failure → failure-demand arrows in red.
 */
export function renderDebtMap(container, report, lang, tooltip, maxGhosts = 18) {
  const unit = report.process.unit;
  const order = report.process.officialActivities.map((a) => a.name.toLowerCase());
  const nodes = report.debtMap.nodes;
  const officials = nodes
    .filter((n) => n.kind === 'official')
    .sort((a, b) => order.indexOf(a.label.toLowerCase()) - order.indexOf(b.label.toLowerCase()));
  const allGhosts = nodes.filter((n) => n.kind === 'ghost' && n.minutesPerCase >= 0.05).sort((a, b) => b.minutesPerCase - a.minutesPerCase);
  const ghosts = allGhosts.slice(0, maxGhosts);
  if (officials.length === 0) {
    container.replaceChildren();
    return 0;
  }

  // Anchor each ghost to the official step it orbits most.
  const anchor = new Map();
  for (const e of report.debtMap.edges) {
    if (e.kind !== 'orbits') continue;
    const current = anchor.get(e.from);
    if (!current || e.minutesPerCase > current.minutes) anchor.set(e.from, { to: e.to, minutes: e.minutesPerCase });
  }
  const columns = officials.map((o) => ({ official: o, ghosts: [] }));
  for (const g of ghosts) {
    const target = anchor.get(g.id)?.to;
    const col = columns.find((c) => c.official.id === target) ?? columns[0];
    col.ghosts.push(g);
  }

  const minCol = 230;
  const width = Math.max(740, container.clientWidth, minCol * columns.length);
  const cellW = 250;
  const rowH = 78;
  const surfaceY = 96;
  const firstRowY = surfaceY + 64;
  // Every official step keeps a readable column; spare width follows the hidden work.
  const ghostTotal = columns.reduce((acc, c) => acc + c.ghosts.length, 0);
  const spare = width - minCol * columns.length;
  const widths = columns.map((c) => minCol + (ghostTotal ? (spare * c.ghosts.length) / ghostTotal : spare / columns.length));
  let colX = 0;
  let maxRows = 1;
  const positions = new Map();
  const maxMinutes = Math.max(...ghosts.map((g) => g.minutesPerCase), 0.01);
  const radius = (m) => 6 + 18 * Math.sqrt(m / maxMinutes);

  columns.forEach((col, i) => {
    const colW = widths[i];
    const perRow = Math.max(1, Math.floor(colW / cellW));
    const cellWidth = colW / perRow;
    const ox = colX + colW / 2;
    positions.set(col.official.id, { x: ox, y: 52, kind: 'official', w: Math.min(colW - 24, 230) });
    col.ghosts.forEach((g, k) => {
      const row = Math.floor(k / perRow);
      const c = k % perRow;
      maxRows = Math.max(maxRows, row + 1);
      const r = radius(g.minutesPerCase);
      positions.set(g.id, { x: colX + c * cellWidth + 30, y: firstRowY + row * rowH, r, kind: 'ghost', labelChars: Math.floor((cellWidth - 70) / 7.4) });
    });
    colX += colW;
  });

  const height = firstRowY + (maxRows - 1) * rowH + 50;
  const maxEdge = Math.max(...report.debtMap.edges.map((e) => e.minutesPerCase), 0.01);
  const root = svg('svg', { viewBox: `0 0 ${width} ${height}`, width, height, role: 'group', 'aria-label': t(lang, 'mapTitle') });

  // The surface: what the process measures vs. what it does not.
  root.append(
    svg('line', { x1: 0, x2: width, y1: surfaceY, y2: surfaceY, class: 's-rule', 'stroke-width': 2, 'stroke-dasharray': '6 5' }),
    svg('text', { x: 0, y: surfaceY - 8, class: 't-small f-ink-2', text: t(lang, 'mapAbove') }),
    svg('text', { x: 0, y: surfaceY + 20, class: 't-small f-ink-2', text: t(lang, 'mapBelow') }),
  );

  // Orbit edges
  const edgeLayer = svg('g');
  for (const e of report.debtMap.edges) {
    if (e.kind !== 'orbits') continue;
    const from = positions.get(e.from);
    const to = positions.get(e.to);
    if (!from || !to || from.kind !== 'ghost') continue;
    const x1 = from.x;
    const y1 = from.y - from.r;
    const x2 = to.x;
    const y2 = to.y + 22;
    const midY = (y1 + y2) / 2;
    edgeLayer.append(
      svg('path', {
        d: `M${x1} ${y1} C${x1} ${midY} ${x2} ${midY} ${x2} ${y2}`,
        class: 'edge-orbit',
        'stroke-width': (1 + 5 * (e.minutesPerCase / maxEdge)).toFixed(2),
      }),
    );
  }
  root.append(edgeLayer);

  // Failure edges
  for (const e of report.debtMap.edges) {
    if (e.kind !== 'triggers') continue;
    const from = positions.get(e.from);
    const to = positions.get(e.to);
    if (!from || !to) continue;
    const x1 = from.kind === 'official' ? from.x + from.w / 2 - 12 : from.x + from.r;
    const y1 = from.kind === 'official' ? from.y + 22 : from.y;
    const x2 = to.x - to.r - 3;
    const y2 = to.y;
    root.append(
      svg('path', {
        d: `M${x1} ${y1} C${x1 + 60} ${y1 + 40} ${x2 - 60} ${y2} ${x2} ${y2}`,
        class: 'edge-failure',
        'stroke-width': 2,
        'marker-end': 'url(#arrow-failure)',
      }),
    );
  }

  // Nodes
  for (const n of [...officials, ...ghosts]) {
    const p = positions.get(n.id);
    if (!p) continue;
    const g = svg('g', {
      class: 'map-node',
      tabindex: 0,
      'aria-label': `${n.label}: ${num(lang, n.minutesPerCase)} min, ${Math.round(n.frequency * 100)}%`,
    });
    if (p.kind === 'official') {
      g.append(
        svg('rect', { x: p.x - p.w / 2, y: p.y - 22, width: p.w, height: 44, rx: 4, class: 'f-official node-shape' }),
        svg('text', { x: p.x, y: p.y - 2, 'text-anchor': 'middle', class: 't-strong f-on-official', text: clip(n.label, Math.floor(p.w / 8)) }),
        svg('text', { x: p.x, y: p.y + 15, 'text-anchor': 'middle', class: 't-small f-on-official', text: `${num(lang, n.minutesPerCase)} min` }),
      );
    } else {
      const fill = n.category === 'waiting' ? 'f-ghost-dots' : 'f-ghost-hatch';
      const failure = report.failureDemand.some((f) => f.activity === n.label);
      g.append(
        svg('circle', { cx: p.x, cy: p.y, r: p.r + 2, class: 'f-paper' }),
        svg('circle', { cx: p.x, cy: p.y, r: p.r, class: fill }),
        svg('circle', { cx: p.x, cy: p.y, r: p.r, fill: 'none', class: `${failure ? 's-failure' : 's-ghost'} node-shape`, 'stroke-width': failure ? 2.5 : 1.5 }),
        svg('text', { x: p.x + 30, y: p.y - 2, class: 't-body f-ink halo', text: clip(n.label, p.labelChars) }),
        svg('text', { x: p.x + 30, y: p.y + 15, class: 't-small f-ink-2 halo', text: `${num(lang, n.minutesPerCase)} min / ${unit}` }),
      );
    }
    const category = report.breakdown.find((b) => b.category === n.category)?.label ?? n.category;
    tooltip.attach(g, () => [
      n.label,
      category,
      t(lang, 'tooltipMinutes', { value: num(lang, n.minutesPerCase), unit }),
      t(lang, 'tooltipFrequency', { value: Math.round(n.frequency * 100), unit }),
    ]);
    root.append(g);
  }

  container.replaceChildren(root);
  return allGhosts.length - ghosts.length;
}
