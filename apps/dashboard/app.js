// Ghost Work dashboard: a thin client. All analysis runs on the Ghost Work
// server (open engine + any server-side plugins); this page only draws it.
import { createTooltip, el, renderDebtMap, renderDumbbell, renderGhostBar } from './charts.js';
import { num, STRINGS, t } from './i18n.js';

const state = {
  lang: initialLang(),
  samples: [],
  source: null, // { kind: 'sample', name } | { kind: 'upload', events, process, format }
  report: null,
  authRequired: false,
  apiKey: '',
  showAllRows: false,
  requestId: 0, // only the latest request may render
};

const main = document.getElementById('main');
const sampleSelect = document.getElementById('sample');
const dialog = document.getElementById('upload');
const tooltip = createTooltip(document.getElementById('tooltip'));

function initialLang() {
  const saved = localStorage.getItem('ghostwork.lang');
  if (saved === 'en' || saved === 'es') return saved;
  return navigator.language?.toLowerCase().startsWith('es') ? 'es' : 'en';
}

// ------------------------------------------------------------------ API

class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function api(path, options = {}) {
  let response;
  try {
    response = await fetch(path, options);
  } catch {
    throw new ApiError(t(state.lang, 'errorNetwork'), 0);
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401) throw new ApiError(t(state.lang, 'errorAuth'), 401);
    const issues = Array.isArray(body.issues) ? body.issues.slice(0, 3).map((i) => ` (row ${i.row}: ${i.message})`).join('') : '';
    throw new ApiError(`${body.error ?? response.statusText}${issues}`, response.status);
  }
  return body;
}

async function analyze(events, process, format) {
  const headers = { 'content-type': 'application/json' };
  if (state.apiKey) headers.authorization = `Bearer ${state.apiKey}`;
  return api('/api/analyze', {
    method: 'POST',
    headers,
    body: JSON.stringify({ events, process, format, options: { locale: state.lang } }),
  });
}

// ------------------------------------------------------------------ flow

async function run() {
  if (!state.source) return;
  const requestId = ++state.requestId;
  const isStale = () => requestId !== state.requestId;
  main.setAttribute('aria-busy', 'true');
  main.replaceChildren(el('p', { class: 'status', text: t(state.lang, 'loading') }));
  try {
    let events;
    let process;
    let format;
    if (state.source.kind === 'sample') {
      const sample = await api(`/api/samples/${encodeURIComponent(state.source.name)}`);
      events = sample.events;
      process = sample.process;
      format = 'csv';
    } else {
      ({ events, process, format } = state.source);
    }
    const report = await analyze(events, process, format);
    if (isStale()) return;
    state.report = report;
    render();
  } catch (error) {
    if (isStale()) return;
    state.report = null;
    renderError(error);
  } finally {
    if (!isStale()) main.setAttribute('aria-busy', 'false');
  }
}

function renderError(error) {
  main.replaceChildren(
    el('section', { class: 'error-box', role: 'alert' }, el('h2', { text: t(state.lang, 'errorTitle') }), el('p', { text: error.message })),
  );
}

// ------------------------------------------------------------------ render

function sectionHead(title, intro) {
  return el('div', { class: 'section-head' }, el('h2', { text: title }), intro ? el('p', { text: intro }) : null);
}

function render() {
  const r = state.report;
  if (!r) return;
  const lang = state.lang;
  const unit = r.process.unit;
  const s = r.summary;

  // Hero
  const barHost = el('div', { class: 'ghost-bar' });
  const costPart = r.monthly.cost !== null ? [', ', el('strong', { text: `${r.monthly.currency} ${num(lang, r.monthly.cost, 0)}` }), ` ${t(lang, 'costMonth')}`] : [];
  const hero = el(
    'section',
    { class: 'hero', 'aria-labelledby': 'hero-claim' },
    el('p', { class: 'claim-source', text: t(lang, 'claimSource') }),
    el('h1', {
      id: 'hero-claim',
      class: 'claim',
      text: t(lang, 'claim', { process: r.process.name, minutes: num(lang, s.officialMinutesPerCase, s.officialMinutesPerCase % 1 ? 1 : 0), unit }),
    }),
    el(
      'p',
      { class: 'reality' },
      el('span', { class: 'reality-lead', text: t(lang, 'really') }),
      el('span', { class: 'ghost-number', text: num(lang, s.realMinutesPerCase) }),
      el('span', { class: 'ghost-unit', text: `${t(lang, 'minutes')} ${t(lang, 'per')} ${unit}` }),
    ),
    barHost,
    el(
      'p',
      { class: 'hero-summary' },
      el('strong', { text: `${num(lang, s.multiplier)}×` }),
      ` ${t(lang, 'multiplier')}. `,
      el('strong', { text: `${Math.round(s.invisibleShare * 100)}%` }),
      ` ${t(lang, 'invisible')}. `,
      el('strong', { text: num(lang, r.monthly.ghostHours, 0) }),
      ` ${t(lang, 'hoursMonth')}`,
      ...costPart,
      '.',
    ),
  );

  // Activity table
  const rows = r.activities.filter((a) => a.minutesPerCase >= 0.05);
  const visible = state.showAllRows ? rows : rows.slice(0, 12);
  const maxMinutes = Math.max(...rows.map((a) => a.minutesPerCase), 0.01);
  const tbody = el(
    'tbody',
    {},
    visible.map((a) => {
      const official = a.category === 'official';
      const barClass = official ? 'official' : a.failureDemand ? 'failure' : a.category === 'waiting' ? 'waiting' : 'ghost';
      const bar = el('div', { class: `hbar ${barClass}` });
      bar.style.width = `${Math.max(1, (a.minutesPerCase / maxMinutes) * 100)}%`;
      const tags = [
        a.offSystem ? el('span', { class: 'tag', text: t(lang, 'offSystem') }) : null,
        a.failureDemand ? el('span', { class: 'tag failure', text: t(lang, 'failureDemand') }) : null,
      ].filter(Boolean);
      return el(
        'tr',
        { class: official ? 'official' : '' },
        el('td', {}, el('span', { class: 'activity-name', text: a.activity }), tags.length ? el('span', { class: 'tags' }, tags) : null),
        el('td', { class: 'kind', text: a.label }),
        el('td', {}, el('div', { class: 'minutes-cell' }, el('span', { class: 'value', text: num(lang, a.minutesPerCase) }), bar)),
        el('td', { class: 'num', text: `${Math.round(a.frequency * 100)}%` }),
      );
    }),
  );
  const table = el(
    'table',
    {},
    el('caption', { class: 'visually-hidden', text: t(lang, 'tableTitle') }),
    el(
      'thead',
      {},
      el(
        'tr',
        {},
        el('th', { scope: 'col', text: t(lang, 'colActivity') }),
        el('th', { scope: 'col', text: t(lang, 'colKind') }),
        el('th', { scope: 'col', text: t(lang, 'colMinutes', { unit }) }),
        el('th', { scope: 'col', class: 'num', text: t(lang, 'colFrequency') }),
      ),
    ),
    tbody,
    el('tfoot', {}, el('tr', {}, el('td', { text: t(lang, 'totalReal') }), el('td'), el('td', { text: `${num(lang, s.realMinutesPerCase)} min` }), el('td'))),
  );
  const toggle =
    rows.length > 12
      ? el('button', {
          class: 'button secondary toggle-rows',
          type: 'button',
          'aria-expanded': String(state.showAllRows),
          text: state.showAllRows ? t(lang, 'showLess') : t(lang, 'showAll', { count: rows.length }),
        })
      : null;
  toggle?.addEventListener('click', () => {
    state.showAllRows = !state.showAllRows;
    render();
    document.getElementById('activities')?.scrollIntoView({ block: 'start' });
  });
  const activities = el(
    'section',
    { class: 'section', id: 'activities' },
    sectionHead(t(lang, 'tableTitle'), t(lang, 'tableIntro', { unit })),
    el('div', { class: 'table-wrap' }, table),
    toggle,
  );

  // Findings
  const severity = STRINGS[lang].severity;
  const findings = el(
    'section',
    { class: 'section', id: 'findings' },
    sectionHead(t(lang, 'findingsTitle')),
    el(
      'ul',
      { class: 'findings' },
      r.findings.map((f) =>
        el(
          'li',
          { class: `finding${f.severity >= 5 ? ' critical' : ''}` },
          el(
            'div',
            { class: 'severity' },
            el('span', { class: 'pips', 'aria-hidden': 'true' }, [1, 2, 3, 4, 5].map((i) => el('span', { class: i <= f.severity ? 'on' : '' }))),
            el('span', { text: severity[f.severity] ?? '' }),
          ),
          el('div', {}, el('h3', { text: f.title }), el('p', { text: f.message })),
        ),
      ),
    ),
  );

  // Breakdown
  const hidden = r.breakdown.filter((b) => b.category !== 'official');
  const maxHidden = Math.max(...hidden.map((b) => b.minutesPerCase), 0.01);
  const breakdown = el(
    'section',
    { class: 'section', id: 'breakdown' },
    sectionHead(t(lang, 'breakdownTitle'), t(lang, 'breakdownIntro', { unit })),
    el(
      'ul',
      { class: 'bars' },
      hidden.map((b) => {
        const bar = el('div', { class: `hbar ${b.category === 'waiting' ? 'waiting' : 'ghost'}` });
        bar.style.width = `${Math.max(1, (b.minutesPerCase / maxHidden) * 100)}%`;
        return el(
          'li',
          {},
          el('span', { class: 'label', text: b.label }),
          el('span', { class: 'figure' }, `${num(lang, b.minutesPerCase)} min `, el('small', { text: `${Math.round(b.share * 100)}%` })),
          el('div', { class: 'track' }, bar),
        );
      }),
    ),
  );

  // Dependencies
  const people = r.dependencies.keyPersonRisks;
  const dependencies = el(
    'section',
    { class: 'section', id: 'dependencies' },
    sectionHead(t(lang, 'dependenciesTitle'), t(lang, 'handoffs', { count: num(lang, r.dependencies.handoffsPerCase), unit })),
    el(
      'div',
      { class: 'dependency' },
      el('h3', { text: t(lang, 'failureTitle') }),
      r.failureDemand.length ? r.failureDemand.map((fd) => renderDumbbell(fd, lang)) : el('p', { class: 'empty', text: t(lang, 'noFailure') }),
    ),
    el(
      'div',
      { class: 'dependency' },
      el('h3', { text: t(lang, 'keyPeople') }),
      people.length
        ? people.map((p) =>
            el(
              'div',
              { class: 'person-row' },
              el('strong', { text: p.activity }),
              el('small', { text: `${p.actor}: ${Math.round(p.share * 100)}% (${p.occurrences})` }),
            ),
          )
        : el('p', { class: 'empty', text: t(lang, 'noKeyPeople') }),
    ),
  );

  // Debt map
  const mapHost = el('div', { class: 'map-scroll' });
  const mapNote = el('p', { class: 'map-note' });
  const map = el(
    'section',
    { class: 'section', id: 'map' },
    sectionHead(t(lang, 'mapTitle'), t(lang, 'mapIntro')),
    el(
      'div',
      { class: 'map-legend' },
      el('span', {}, el('i', { class: 'swatch official' }), t(lang, 'mapLegendOfficial')),
      el('span', {}, el('i', { class: 'swatch ghost' }), t(lang, 'mapLegendGhost', { unit })),
      el('span', {}, el('i', { class: 'swatch failure' }), t(lang, 'mapLegendFailure')),
    ),
    mapHost,
    mapNote,
  );

  // Notes
  const q = r.dataQuality;
  const notes = el(
    'section',
    { class: 'section notes', id: 'notes' },
    sectionHead(t(lang, 'notesTitle')),
    el(
      'ul',
      {},
      el('li', { text: t(lang, 'notesCases', { count: num(lang, s.cases, 0), unit }) }),
      r.period.from ? el('li', { text: t(lang, 'notesPeriod', { from: r.period.from.slice(0, 10), to: r.period.to.slice(0, 10) }) }) : null,
      el('li', { text: t(lang, 'notesConfidence', { value: Math.round(s.confidence * 100) }) }),
      q.rowsSkipped ? el('li', { text: t(lang, 'notesSkipped', { count: q.rowsSkipped }) }) : null,
      el('li', {
        text: t(lang, 'notesVolume', {
          volume: num(lang, r.monthly.volume, 0),
          unit,
          source: t(lang, r.monthly.volumeSource === 'declared' ? 'declared' : 'estimated'),
        }),
      }),
      el('li', { text: t(lang, 'notesMethod', { unit, switch: r.interruptions.switchCostMinutes }) }),
      ...r.warnings.map((w) => el('li', { text: w })),
    ),
  );

  main.replaceChildren(hero, activities, findings, el('div', { class: 'split' }, breakdown, dependencies), map, notes);
  drawCharts(barHost, mapHost, mapNote);
}

function drawCharts(barHost = document.querySelector('.ghost-bar'), mapHost = document.querySelector('.map-scroll'), mapNote = document.querySelector('.map-note')) {
  if (!state.report || !barHost || !mapHost) return;
  renderGhostBar(barHost, state.report, state.lang, tooltip);
  const hiddenCount = renderDebtMap(mapHost, state.report, state.lang, tooltip);
  if (mapNote) mapNote.textContent = hiddenCount > 0 ? t(state.lang, 'mapMore', { count: hiddenCount }) : '';
}

// ------------------------------------------------------------------ chrome

function applyStaticText() {
  document.documentElement.lang = state.lang;
  for (const node of document.querySelectorAll('[data-i18n]')) node.textContent = t(state.lang, node.dataset.i18n);
  for (const button of document.querySelectorAll('[data-lang]')) {
    button.setAttribute('aria-pressed', String(button.dataset.lang === state.lang));
  }
  document.title = `Ghost Work — ${t(state.lang, 'tagline')}`;
}

const SAMPLE_LABELS = {
  'order-processing': 'Order processing (EN)',
  'invoice-approval': 'Aprobación de facturas (ES)',
};

function sampleLabel(name) {
  if (SAMPLE_LABELS[name]) return SAMPLE_LABELS[name];
  return name.replace(/-/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}

function fillSamples() {
  sampleSelect.replaceChildren(...state.samples.map((name) => el('option', { value: name, text: sampleLabel(name) })));
  if (state.source?.kind === 'sample') sampleSelect.value = state.source.name;
}

function readFileText(file) {
  return file.text();
}

function setupEvents() {
  for (const button of document.querySelectorAll('[data-lang]')) {
    button.addEventListener('click', () => {
      if (state.lang === button.dataset.lang) return;
      state.lang = button.dataset.lang;
      localStorage.setItem('ghostwork.lang', state.lang);
      applyStaticText();
      void run();
    });
  }

  sampleSelect.addEventListener('change', () => {
    state.source = { kind: 'sample', name: sampleSelect.value };
    state.showAllRows = false;
    void run();
  });

  document.getElementById('open-upload').addEventListener('click', () => {
    document.getElementById('api-key-field').hidden = !state.authRequired;
    document.getElementById('upload-error').hidden = true;
    dialog.showModal();
  });
  document.getElementById('cancel-upload').addEventListener('click', () => dialog.close());

  document.getElementById('upload-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const errorNode = document.getElementById('upload-error');
    const eventsFile = document.getElementById('events-file').files[0];
    const processFile = document.getElementById('process-file').files[0];
    if (!eventsFile || !processFile) {
      errorNode.textContent = t(state.lang, 'errorFiles');
      errorNode.hidden = false;
      return;
    }
    try {
      const [eventsText, processText] = await Promise.all([readFileText(eventsFile), readFileText(processFile)]);
      const process = JSON.parse(processText);
      state.apiKey = document.getElementById('api-key').value.trim();
      state.source = {
        kind: 'upload',
        events: eventsText,
        process,
        format: eventsFile.name.toLowerCase().endsWith('.json') ? 'json' : 'csv',
      };
      state.showAllRows = false;
      dialog.close();
      await run();
    } catch (error) {
      errorNode.textContent = error instanceof SyntaxError ? `${processFile.name}: ${error.message}` : error.message;
      errorNode.hidden = false;
    }
  });

  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => drawCharts(), 150);
  });
  window.addEventListener('scroll', () => tooltip.hide(), { passive: true });
}

async function boot() {
  applyStaticText();
  setupEvents();
  try {
    const health = await api('/api/health');
    state.authRequired = health.authRequired === true;
    const { samples } = await api('/api/samples').catch(() => ({ samples: [] }));
    state.samples = samples;
    const preferred = state.lang === 'es' ? 'invoice-approval' : 'order-processing';
    const name = samples.includes(preferred) ? preferred : samples[0];
    if (name) state.source = { kind: 'sample', name };
    fillSamples();
    if (state.source) await run();
    else main.replaceChildren(el('p', { class: 'status', text: t(state.lang, 'uploadHelp') }));
  } catch (error) {
    renderError(error);
  } finally {
    main.setAttribute('aria-busy', 'false');
  }
}

void boot();
