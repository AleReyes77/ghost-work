import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  analyze,
  analyzeInput,
  GhostWorkInputError,
  loadEvents,
  normalizeProcess,
  parseCsv,
  parseTimestamp,
  toMarkdown,
  type EventRecord,
  type GhostWorkPlugin,
  type ProcessDefinition,
} from '@ghost-work/core';

const T0 = Date.parse('2026-11-02T09:00:00Z');
const min = (m: number) => T0 + m * 60_000;

function ev(caseId: string, activity: string, from: number, to: number, extra: Partial<EventRecord> = {}): EventRecord {
  return { caseId, activity, start: min(from), end: min(to), ...extra };
}

const ORDER: ProcessDefinition = {
  name: 'Order processing',
  unit: 'order',
  officialActivities: [{ name: 'Process order', standardMinutes: 5 }],
  officialSystems: ['ERP'],
  costPerHour: 12,
  volumePerMonth: 1000,
};

/** The exact example from the project brief: 5 official minutes, 25 real ones. */
function briefCase(caseId: string, offset = 0): EventRecord[] {
  return [
    ev(caseId, 'Search missing information', offset + 0, offset + 4, { system: 'Email', actor: 'Ana' }),
    ev(caseId, 'Process order', offset + 4, offset + 9, { system: 'ERP', actor: 'Ana' }),
    ev(caseId, 'Correct errors', offset + 9, offset + 16, { system: 'ERP', actor: 'Ana' }),
    ev(caseId, 'Confirm by phone', offset + 16, offset + 19, { system: 'Phone', actor: 'Ana' }),
    ev(caseId, 'Update other system', offset + 19, offset + 25, { system: 'Inventory', actor: 'Ana' }),
  ];
}

describe('csv', () => {
  it('parses quotes, escaped quotes, CRLF and a BOM', () => {
    const rows = parseCsv('﻿a,b\r\n"x, y","say ""hi"""\r\n');
    assert.deepEqual(rows, [
      ['a', 'b'],
      ['x, y', 'say "hi"'],
    ]);
  });

  it('detects semicolon-separated files (Excel in Spanish)', () => {
    assert.deepEqual(parseCsv('caso;actividad\n1;Buscar'), [
      ['caso', 'actividad'],
      ['1', 'Buscar'],
    ]);
  });
});

describe('timestamps', () => {
  it('reads timestamps without offset as UTC', () => {
    assert.equal(parseTimestamp('2026-11-02 09:00'), T0);
    assert.equal(parseTimestamp('2026-11-02T09:00:00Z'), T0);
  });

  it('reads day-first dates and epoch values', () => {
    assert.equal(parseTimestamp('02/11/2026 09:00'), T0);
    assert.equal(parseTimestamp(String(T0 / 1000)), T0);
    assert.equal(parseTimestamp(T0), T0);
    assert.equal(parseTimestamp('not a date'), null);
  });
});

describe('loading events', () => {
  it('accepts Spanish column names and durations', () => {
    const csv = 'caso,actividad,inicio,duracion,responsable,sistema\nF-1,Registrar factura,2026-11-02T09:00:00Z,3,Karla,ERP\n';
    const { events } = loadEvents(csv);
    assert.equal(events.length, 1);
    assert.equal(events[0]!.end - events[0]!.start, 3 * 60_000);
    assert.equal(events[0]!.actor, 'Karla');
  });

  it('skips bad rows and reports them', () => {
    const csv = 'case_id,activity,start,end\nA,Do,2026-11-02T09:00:00Z,2026-11-02T09:05:00Z\nB,Do,yesterday,2026-11-02T09:05:00Z\nC,Do,2026-11-02T09:05:00Z,2026-11-02T09:00:00Z\n';
    const result = loadEvents(csv);
    assert.equal(result.events.length, 1);
    assert.equal(result.rowsSkipped, 2);
    assert.deepEqual(
      result.issues.map((i) => i.row),
      [3, 4],
    );
  });

  it('fails clearly when required columns are missing', () => {
    assert.throws(() => loadEvents('case_id,start\nA,2026-11-02'), (error: unknown) => {
      assert.ok(error instanceof GhostWorkInputError);
      assert.match(error.message, /activity/);
      return true;
    });
  });

  it('enforces the event limit', () => {
    const rows = Array.from({ length: 11 }, (_, i) => ({ case_id: `C${i}`, activity: 'x', start: T0, end: T0 }));
    assert.throws(() => loadEvents(rows, { maxEvents: 10 }), /Too many events/);
  });
});

describe('process definition', () => {
  it('computes the declared time and normalizes names', () => {
    const p = normalizeProcess({
      name: 'X',
      officialActivities: [
        { name: 'Aprobar Factura', standardMinutes: 3 },
        { name: 'Registrar', standardMinutes: 2, aliases: ['Registro'] },
      ],
    });
    assert.equal(p.declaredMinutes, 5);
    assert.equal(p.unit, 'case');
    assert.deepEqual(p.officialActivities[1]!.keys, ['registrar', 'registro']);
  });

  it('rejects invalid definitions', () => {
    assert.throws(() => normalizeProcess({ name: 'X', officialActivities: [] }), GhostWorkInputError);
    assert.throws(() => normalizeProcess({ name: 'X', officialActivities: [{ name: 'A', standardMinutes: -1 }] }), /non-negative/);
    assert.throws(
      () => normalizeProcess({ name: 'X', officialActivities: [{ name: 'A', standardMinutes: 1 }], activityCategories: { B: 'nonsense' } }),
      /unknown category/,
    );
  });
});

describe('reconstruction', () => {
  it('reproduces the brief: a 5-minute process that really takes 25', () => {
    const report = analyze(briefCase('O-1'), ORDER);
    assert.equal(report.summary.officialMinutesPerCase, 5);
    assert.equal(report.summary.realMinutesPerCase, 25);
    assert.equal(report.summary.multiplier, 5);
    const byCategory = Object.fromEntries(report.breakdown.map((b) => [b.category, b.minutesPerCase]));
    assert.deepEqual(byCategory, {
      official: 5,
      'duplicate-entry': 6,
      correction: 7,
      search: 4,
      confirmation: 3,
    });
    assert.equal(report.findings[0]!.kind, 'multiplier');
  });

  it('classifies Spanish activity names', () => {
    const events = [
      ev('F-1', 'Buscar orden de compra', 0, 3),
      ev('F-1', 'Registrar factura', 3, 5),
      ev('F-1', 'Corregir monto', 5, 8),
      ev('F-1', 'Confirmar por WhatsApp', 8, 10),
      ev('F-1', 'Capturar en Excel', 10, 13),
      ev('F-1', 'Verificar duplicados', 13, 14),
      ev('F-1', 'Resolver error de sincronización', 14, 20),
    ];
    const report = analyze(events, { name: 'Facturas', officialActivities: [{ name: 'Registrar factura', standardMinutes: 2 }] }, { locale: 'es' });
    const categories = report.activities.map((a) => `${a.activity}=${a.category}`);
    assert.deepEqual(categories.sort(), [
      'Buscar orden de compra=search',
      'Capturar en Excel=duplicate-entry',
      'Confirmar por WhatsApp=confirmation',
      'Corregir monto=correction',
      'Registrar factura=official',
      'Resolver error de sincronización=error-resolution',
      'Verificar duplicados=verification',
    ]);
    assert.equal(report.locale, 'es');
    assert.match(report.findings[0]!.title, /más grande/);
  });

  it('treats a repeated official step as rework and longer steps as overrun', () => {
    const events = [ev('O-1', 'Process order', 0, 8), ev('O-1', 'Process order', 8, 13)];
    const report = analyze(events, ORDER);
    const rows = Object.fromEntries(report.activities.map((a) => [a.activity, a]));
    assert.equal(rows['Process order']!.category, 'official');
    assert.equal(rows['Repeat: Process order']!.category, 'correction');
    assert.equal(rows['Overrun: Process order']!.minutesPerCase, 3);
  });

  it('measures waiting gaps and ignores parked cases', () => {
    const events = [ev('O-1', 'Process order', 0, 5), ev('O-1', 'Update spreadsheet', 13, 15), ev('O-1', 'Verify payment', 600, 602)];
    const report = analyze(events, ORDER);
    assert.equal(report.summary.waitingMinutesPerCase, 8);
    assert.equal(report.summary.parkedCases, 1);
  });

  it('uses explicit mappings and source categories over heuristics', () => {
    const events = [ev('O-1', 'Process order', 0, 5), ev('O-1', 'Mystery task', 5, 9), ev('O-1', 'Check stock', 9, 10, { category: 'preparation' })];
    const report = analyze(events, { ...ORDER, activityCategories: { 'mystery task': 'search' } });
    const rows = Object.fromEntries(report.activities.map((a) => [a.activity, a.category]));
    assert.equal(rows['Mystery task'], 'search');
    assert.equal(rows['Check stock'], 'preparation');
  });

  it('flags off-system work by channel', () => {
    const events = [ev('O-1', 'Process order', 0, 5, { system: 'ERP' }), ev('O-1', 'Ping the team', 5, 7, { system: 'Teams chat' })];
    const report = analyze(events, ORDER);
    const row = report.activities.find((a) => a.activity === 'Ping the team')!;
    assert.equal(row.category, 'confirmation');
    assert.equal(row.offSystem, true);
    assert.equal(report.summary.offSystemShare, 1);
  });
});

describe('detectors', () => {
  it('finds interruptions when someone leaves a case and comes back', () => {
    const events = [
      ev('A', 'Process order', 0, 5, { actor: 'Ana' }),
      ev('B', 'Process order', 5, 10, { actor: 'Ana' }),
      ev('A', 'Update spreadsheet', 10, 12, { actor: 'Ana' }),
    ];
    const report = analyze(events, ORDER, { switchCostMinutes: 3 });
    assert.equal(report.interruptions.count, 1);
    assert.equal(report.interruptions.minutesPerCase, 1.5);
  });

  it('detects failure demand and key-person dependencies', () => {
    const events: EventRecord[] = [];
    const actors = ['Ana', 'Luis', 'Pedro'];
    for (let i = 0; i < 20; i += 1) {
      const id = `C${i}`;
      const base = i * 100;
      const fails = i % 4 === 0;
      const actor = actors[i % 3]!;
      events.push(ev(id, 'Validate address', base, base + 1, { actor, status: fails ? 'error' : 'ok', system: 'ERP' }));
      events.push(ev(id, 'Process order', base + 1, base + 6, { actor, system: 'ERP' }));
      if (fails) events.push(ev(id, 'Call customer', base + 6, base + 10, { actor, system: 'Phone' }));
      if (i % 2 === 0) events.push(ev(id, 'Fix tax ID', base + 10, base + 15, { actor: 'Marta', system: 'ERP' }));
    }
    const process = { ...ORDER, officialActivities: [...ORDER.officialActivities, { name: 'Validate address', standardMinutes: 0 }] };
    const report = analyze(events, process, { revealActors: true });
    assert.equal(report.failureDemand.length, 1);
    assert.equal(report.failureDemand[0]!.activity, 'Call customer');
    assert.equal(report.failureDemand[0]!.trigger, 'Validate address');
    assert.equal(report.failureDemand[0]!.withFailure, 1);
    assert.ok(report.debtMap.edges.some((e) => e.kind === 'triggers'));
    const risk = report.dependencies.keyPersonRisks.find((r) => r.activity === 'Fix tax ID');
    assert.equal(risk?.actor, 'Marta');
    assert.ok(report.findings.some((f) => f.kind === 'failure-demand'));
    assert.ok(report.findings.some((f) => f.kind === 'key-person'));
  });
});

describe('privacy', () => {
  it('pseudonymizes actors unless revealActors is set', () => {
    const hidden = analyze(briefCase('O-1'), ORDER, { includeCases: true });
    const actors = new Set(hidden.cases!.flatMap((c) => c.segments.map((s) => s.actor).filter(Boolean)));
    assert.deepEqual([...actors], ['Person A']);
    const shown = analyze(briefCase('O-1'), ORDER, { includeCases: true, revealActors: true });
    assert.ok(shown.cases!.some((c) => c.segments.some((s) => s.actor === 'Ana')));
  });
});

describe('plugins', () => {
  it('runs plugin classifiers and findings, and survives a broken plugin', () => {
    const custom: GhostWorkPlugin = {
      name: 'custom',
      classifiers: [
        {
          id: 'teleport',
          classify: (ctx) => (ctx.key.includes('teleport') ? { category: 'other', reason: 'plugin', confidence: 1, ruleId: 'teleport' } : null),
        },
      ],
      findings: () => [{ id: 'x', kind: 'plugin', severity: 2, title: 'Plugin says hi', message: '…', evidence: {} }],
    };
    const broken: GhostWorkPlugin = {
      name: 'broken',
      findings: () => {
        throw new Error('boom');
      },
    };
    const events = [ev('O-1', 'Process order', 0, 5), ev('O-1', 'Teleport the box', 5, 6)];
    const report = analyze(events, ORDER, { plugins: [custom, broken] });
    assert.equal(report.activities.find((a) => a.activity === 'Teleport the box')!.reason, 'plugin');
    assert.ok(report.findings.some((f) => f.id === 'plugin:custom:x'));
    assert.match(report.warnings[0]!, /broken/);
    assert.deepEqual(
      report.engine.plugins.map((p) => p.name),
      ['custom', 'broken'],
    );
  });
});

describe('example datasets', () => {
  const root = new URL('../../../examples/', import.meta.url);
  for (const [name, locale] of [
    ['order-processing', 'en'],
    ['invoice-approval', 'es'],
  ] as const) {
    it(`analyzes ${name}`, () => {
      const report = analyzeInput({
        events: readFileSync(new URL(`${name}/events.csv`, root), 'utf8'),
        process: JSON.parse(readFileSync(new URL(`${name}/process.json`, root), 'utf8')),
        options: { locale },
      });
      assert.ok(report.summary.cases > 300);
      assert.equal(report.dataQuality.rowsSkipped, 0);
      assert.ok(report.summary.multiplier > 4 && report.summary.multiplier < 9, `multiplier ${report.summary.multiplier}`);
      assert.ok(report.failureDemand.length >= 1);
      assert.ok(report.dependencies.keyPersonRisks.length >= 1);
      const md = toMarkdown(report);
      assert.match(md, locale === 'es' ? /Lo que nadie sabía/ : /What nobody knew/);
    });
  }
});
