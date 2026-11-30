#!/usr/bin/env node
/**
 * Generates the synthetic example datasets in this folder.
 *
 * The data is fictional and deterministic (seeded PRNG), so the examples and
 * the tests always produce the same numbers. Names are invented.
 *
 *   node examples/generate.mjs
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeRandom(seed) {
  const rand = mulberry32(seed);
  return {
    chance: (p) => rand() < p,
    between: (min, max) => min + rand() * (max - min),
    pick: (list) => list[Math.floor(rand() * list.length)],
  };
}

const MINUTE = 60_000;
const iso = (ms) => new Date(Math.round(ms / 1000) * 1000).toISOString().replace('.000Z', 'Z');

function workingDays(startIso, count) {
  const days = [];
  const d = new Date(startIso);
  while (days.length < count) {
    const dow = d.getUTCDay();
    if (dow !== 0 && dow !== 6) days.push(d.getTime());
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return days;
}

function toCsv(rows, columns) {
  const escape = (v) => {
    const s = v === undefined || v === null ? '' : String(v);
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [columns.join(','), ...rows.map((r) => columns.map((c) => escape(r[c])).join(','))].join('\n') + '\n';
}

/**
 * Builds one case as a list of steps. Each step: [activity, system, minMin, maxMin, opts]
 * The case timeline adds random waiting gaps between steps. The clerk moves on
 * to the next case while this one waits, which creates realistic interruptions.
 */
function scheduleCase(r, caseId, steps, cursor, owner) {
  const events = [];
  let t = cursor;
  let releaseAt = null;
  for (const step of steps) {
    const { activity, system, min, max, actor, status } = step;
    if (events.length > 0) {
      if (r.chance(0.03)) {
        t += r.between(300, 900) * MINUTE; // parked until later (not counted as waiting)
      } else if (r.chance(0.2)) {
        if (r.chance(0.5)) releaseAt ??= t; // the clerk starts another case while this one waits
        t += r.between(1, 9) * MINUTE;
      } else {
        t += r.between(0, 0.6) * MINUTE;
      }
    }
    const duration = r.between(min, max) * MINUTE;
    events.push({
      case_id: caseId,
      activity,
      start: iso(t),
      end: iso(t + duration),
      actor: actor ?? owner,
      system,
      status: status ?? 'ok',
    });
    t += duration;
  }
  return { events, nextCursor: releaseAt ?? t };
}

// ---------------------------------------------------------------------------
// 1. Order processing (English)
// ---------------------------------------------------------------------------
function orderProcessing() {
  const r = makeRandom(20261130);
  const clerks = ['Ana Torres', 'Luis Gómez', 'Pedro Ruiz', 'Sofía Mena', 'Carlos Díaz'];
  const taxExpert = 'Marta Vega';
  const finance = 'Elena Cruz';
  const rows = [];
  let n = 0;

  for (const day of workingDays('2026-10-05T00:00:00Z', 20)) {
    for (const clerk of clerks) {
      let cursor = day + (8 * 60 + r.between(0, 20)) * MINUTE;
      for (let k = 0; k < 6; k += 1) {
        n += 1;
        const caseId = `ORD-${String(10000 + n)}`;
        const steps = [];
        if (r.chance(0.25)) steps.push({ activity: 'Prepare order documents', system: 'Shared drive', min: 1, max: 3 });
        if (r.chance(0.55)) steps.push({ activity: 'Search missing customer info', system: 'CRM', min: 2, max: 6 });
        steps.push({ activity: 'Process order', system: 'ERP', min: 4.5, max: 7.5 });
        const addressFails = r.chance(0.2);
        steps.push({ activity: 'Validate address', system: 'ERP', min: 0.1, max: 0.3, status: addressFails ? 'error' : 'ok' });
        if (addressFails ? r.chance(0.9) : r.chance(0.03)) {
          steps.push({ activity: 'Call customer about wrong address', system: 'Phone', min: 3, max: 7 });
        }
        if (addressFails || r.chance(0.3)) steps.push({ activity: 'Correct order data', system: 'ERP', min: 3, max: 9 });
        if (r.chance(0.12)) steps.push({ activity: 'Process order', system: 'ERP', min: 4, max: 6 });
        if (r.chance(0.08)) steps.push({ activity: 'Fix tax ID', system: 'ERP', min: 5, max: 10, actor: taxExpert });
        if (r.chance(0.5)) steps.push({ activity: 'Confirm order by email', system: 'Email', min: 2, max: 5 });
        if (r.chance(0.75)) steps.push({ activity: 'Update inventory spreadsheet', system: 'Excel', min: 3, max: 8 });
        if (r.chance(0.4)) steps.push({ activity: 'Verify payment received', system: 'Bank portal', min: 2, max: 4, actor: finance });
        if (r.chance(0.1)) {
          steps.push({ activity: 'Resolve ERP sync error', system: 'ERP', min: 6, max: 15 });
          if (r.chance(0.9)) steps.push({ activity: 'Re-enter order in ERP', system: 'ERP', min: 3, max: 5 });
        }
        const { events, nextCursor } = scheduleCase(r, caseId, steps, cursor, clerk);
        rows.push(...events);
        cursor = nextCursor + r.between(1, 6) * MINUTE;
      }
    }
  }

  const process = {
    name: 'Order processing',
    unit: 'order',
    officialActivities: [
      { name: 'Process order', standardMinutes: 5 },
      { name: 'Validate address', standardMinutes: 0, aliases: ['Address validation'] },
    ],
    officialSystems: ['ERP'],
    costPerHour: 14,
    currency: 'USD',
    volumePerMonth: 1200,
  };
  return { rows, process };
}

// ---------------------------------------------------------------------------
// 2. Aprobación de facturas (español)
// ---------------------------------------------------------------------------
function invoiceApproval() {
  const r = makeRandom(5052026);
  const analysts = ['Karla Ríos', 'José Martínez', 'María López'];
  const manager = 'Roberto Salas';
  const taxSpecialist = 'Rosa Herrera';
  const rows = [];
  let n = 0;

  for (const day of workingDays('2026-10-05T00:00:00Z', 20)) {
    for (const analyst of analysts) {
      let cursor = day + (8 * 60 + r.between(0, 30)) * MINUTE;
      for (let k = 0; k < 7; k += 1) {
        n += 1;
        const caseId = `FAC-${String(5000 + n)}`;
        const steps = [];
        if (r.chance(0.5)) steps.push({ activity: 'Buscar orden de compra', system: 'Correo', min: 3, max: 8 });
        if (r.chance(0.3)) steps.push({ activity: 'Confirmar por WhatsApp con proveedor', system: 'WhatsApp', min: 2, max: 6 });
        const rejected = r.chance(0.22);
        steps.push({ activity: 'Registrar factura', system: 'ERP', min: 1.5, max: 3.5, status: rejected ? 'rechazado' : 'ok' });
        if (rejected) {
          if (r.chance(0.85)) steps.push({ activity: 'Corregir monto de la factura', system: 'ERP', min: 3, max: 7 });
          if (r.chance(0.8)) steps.push({ activity: 'Registrar factura', system: 'ERP', min: 1.5, max: 3 });
        } else if (r.chance(0.04)) {
          steps.push({ activity: 'Corregir monto de la factura', system: 'ERP', min: 3, max: 7 });
        }
        if (r.chance(0.45)) steps.push({ activity: 'Verificar duplicados', system: 'ERP', min: 1, max: 4 });
        if (r.chance(0.2)) steps.push({ activity: 'Conciliar retenciones', system: 'Excel', min: 4, max: 9, actor: taxSpecialist });
        if (r.chance(0.7)) steps.push({ activity: 'Capturar factura en Excel de control', system: 'Excel', min: 3, max: 6 });
        if (r.chance(0.4)) steps.push({ activity: 'Esperar firma del gerente', system: 'ERP', min: 10, max: 45 });
        steps.push({ activity: 'Aprobar factura', system: 'ERP', min: 2, max: 5, actor: manager });
        if (r.chance(0.15)) steps.push({ activity: 'Resolver error de sincronización con el banco', system: 'Banco', min: 8, max: 20 });
        const { events, nextCursor } = scheduleCase(r, caseId, steps, cursor, analyst);
        rows.push(...events);
        cursor = nextCursor + r.between(1, 5) * MINUTE;
      }
    }
  }

  const process = {
    name: 'Aprobación de facturas',
    unit: 'factura',
    officialActivities: [
      { name: 'Registrar factura', standardMinutes: 2 },
      { name: 'Aprobar factura', standardMinutes: 3 },
    ],
    officialSystems: ['ERP'],
    costPerHour: 9,
    currency: 'USD',
    volumePerMonth: 800,
  };
  return { rows, process };
}

const columns = ['case_id', 'activity', 'start', 'end', 'actor', 'system', 'status'];
for (const [folder, build] of [
  ['order-processing', orderProcessing],
  ['invoice-approval', invoiceApproval],
]) {
  const { rows, process } = build();
  writeFileSync(join(here, folder, 'events.csv'), toCsv(rows, columns));
  writeFileSync(join(here, folder, 'process.json'), JSON.stringify(process, null, 2) + '\n');
  console.log(`${folder}: ${rows.length} events`);
}
