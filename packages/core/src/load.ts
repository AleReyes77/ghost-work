import { isWorkCategory } from './categories.js';
import { csvToObjects } from './csv.js';
import { normalizeKey } from './text.js';
import type { EventRecord, ValidationIssue } from './types.js';

export class GhostWorkInputError extends Error {
  readonly issues: ValidationIssue[];
  constructor(message: string, issues: ValidationIssue[] = []) {
    super(message);
    this.name = 'GhostWorkInputError';
    this.issues = issues;
  }
}

export interface LoadResult {
  events: EventRecord[];
  rowsRead: number;
  rowsSkipped: number;
  issues: ValidationIssue[];
}

export interface LoadOptions {
  format?: 'csv' | 'json';
  /** Hard limit to protect servers from oversized uploads. Default 250 000. */
  maxEvents?: number;
}

type Field = 'caseId' | 'activity' | 'start' | 'end' | 'duration' | 'actor' | 'system' | 'status' | 'category';

/** Accepted column names (normalized: lower-case, letters and digits only). */
const COLUMN_ALIASES: Record<Field, string[]> = {
  caseId: ['caseid', 'case', 'caseidentifier', 'orderid', 'order', 'ticket', 'ticketid', 'invoiceid', 'invoice', 'id', 'caso', 'idcaso', 'pedido', 'idpedido', 'factura', 'idfactura', 'expediente'],
  activity: ['activity', 'activityname', 'task', 'step', 'action', 'event', 'eventname', 'actividad', 'tarea', 'paso', 'accion'],
  start: ['start', 'starttime', 'startedat', 'begin', 'from', 'timestamp', 'time', 'inicio', 'horainicio', 'fechainicio', 'desde'],
  end: ['end', 'endtime', 'endedat', 'finish', 'finishedat', 'completedat', 'to', 'fin', 'horafin', 'fechafin', 'hasta', 'termino'],
  duration: ['durationminutes', 'duration', 'minutes', 'durationmin', 'mins', 'duracion', 'duracionminutos', 'minutos'],
  actor: ['actor', 'user', 'resource', 'employee', 'agent', 'owner', 'person', 'usuario', 'recurso', 'empleado', 'responsable', 'persona', 'agente'],
  system: ['system', 'channel', 'application', 'app', 'tool', 'source', 'sistema', 'canal', 'aplicacion', 'herramienta', 'medio'],
  status: ['status', 'outcome', 'result', 'state', 'estado', 'resultado'],
  category: ['category', 'ghostcategory', 'categoria'],
};

const MAX_ISSUES = 100;

function columnKey(name: string): string {
  return normalizeKey(name).replace(/[^a-z0-9]/g, '');
}

function resolveColumns(sample: Record<string, unknown>[]): Partial<Record<Field, string>> {
  const available = new Map<string, string>();
  for (const row of sample) {
    for (const key of Object.keys(row)) {
      const k = columnKey(key);
      if (!available.has(k)) available.set(k, key);
    }
  }
  const mapping: Partial<Record<Field, string>> = {};
  for (const field of Object.keys(COLUMN_ALIASES) as Field[]) {
    for (const alias of COLUMN_ALIASES[field]) {
      const original = available.get(alias);
      if (original !== undefined) {
        mapping[field] = original;
        break;
      }
    }
  }
  return mapping;
}

/**
 * Parses a timestamp. Accepts ISO 8601, "YYYY-MM-DD HH:mm[:ss]", epoch seconds or
 * milliseconds, and day-first "DD/MM/YYYY HH:mm". Timestamps without an explicit
 * offset are read as UTC so results never depend on the machine's time zone.
 */
export function parseTimestamp(raw: unknown): number | null {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return null;
    return raw < 1e11 ? raw * 1000 : raw;
  }
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value) return null;
  if (/^\d{10}$/.test(value)) return Number(value) * 1000;
  if (/^\d{13}$/.test(value)) return Number(value);

  const dayFirst = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(value);
  if (dayFirst) {
    const [, d, mo, y, h = '0', mi = '0', s = '0'] = dayFirst;
    const t = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s));
    return Number.isFinite(t) ? t : null;
  }

  let iso = value.replace(/^(\d{4}-\d{2}-\d{2}) (\d)/, '$1T$2');
  if (/T\d/.test(iso) && !/(z|[+-]\d{2}:?\d{2})$/i.test(iso)) iso += 'Z';
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
}

function text(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function toRows(input: unknown, format: 'csv' | 'json' | undefined): Record<string, unknown>[] {
  if (typeof input === 'string') {
    const trimmed = input.trimStart();
    const looksJson = trimmed.startsWith('[') || trimmed.startsWith('{');
    if (format === 'json' || (format === undefined && looksJson)) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(input);
      } catch {
        throw new GhostWorkInputError('The events file is not valid JSON.');
      }
      return toRows(parsed, 'json');
    }
    return csvToObjects(input);
  }
  if (Array.isArray(input)) {
    return input.filter((r): r is Record<string, unknown> => typeof r === 'object' && r !== null && !Array.isArray(r));
  }
  if (typeof input === 'object' && input !== null && Array.isArray((input as { events?: unknown }).events)) {
    return toRows((input as { events: unknown[] }).events, 'json');
  }
  throw new GhostWorkInputError('Events must be CSV text, a JSON array, or an object with an "events" array.');
}

/** Reads events from CSV text, JSON text, or already-parsed objects. */
export function loadEvents(input: unknown, options: LoadOptions = {}): LoadResult {
  const maxEvents = options.maxEvents ?? 250_000;
  const rows = toRows(input, options.format);
  if (rows.length === 0) throw new GhostWorkInputError('No events found in the input.');
  if (rows.length > maxEvents) {
    throw new GhostWorkInputError(`Too many events (${rows.length}). The limit is ${maxEvents}.`);
  }

  const cols = resolveColumns(rows.slice(0, 50));
  const missing: string[] = [];
  if (!cols.caseId) missing.push('case_id');
  if (!cols.activity) missing.push('activity');
  if (!cols.start) missing.push('start');
  if (!cols.end && !cols.duration) missing.push('end or duration_minutes');
  if (missing.length > 0) {
    throw new GhostWorkInputError(`Missing required column(s): ${missing.join(', ')}.`, [
      { row: 1, field: missing.join(', '), message: 'Required column not found in header.' },
    ]);
  }

  const events: EventRecord[] = [];
  const issues: ValidationIssue[] = [];
  const addIssue = (issue: ValidationIssue) => {
    if (issues.length < MAX_ISSUES) issues.push(issue);
  };
  let skipped = 0;

  rows.forEach((raw, idx) => {
    const row = idx + 2; // header is row 1 in CSV terms
    const caseId = text(raw[cols.caseId!]);
    const activity = text(raw[cols.activity!]);
    const start = parseTimestamp(raw[cols.start!]);
    let end = cols.end ? parseTimestamp(raw[cols.end]) : null;
    if (end === null && cols.duration) {
      const minutes = Number(text(raw[cols.duration]).replace(',', '.'));
      if (Number.isFinite(minutes) && minutes >= 0 && start !== null) end = start + minutes * 60_000;
    }

    if (!caseId || !activity) {
      skipped += 1;
      addIssue({ row, field: !caseId ? 'case_id' : 'activity', message: 'Empty value; row skipped.' });
      return;
    }
    if (start === null || end === null) {
      skipped += 1;
      addIssue({ row, field: start === null ? 'start' : 'end', message: 'Unreadable timestamp; row skipped.' });
      return;
    }
    if (end < start) {
      skipped += 1;
      addIssue({ row, field: 'end', message: 'End is before start; row skipped.' });
      return;
    }
    if (end - start > 24 * 60 * 60_000) {
      addIssue({ row, field: 'end', message: 'Activity lasts more than 24 hours; check the timestamps.' });
    }

    const event: EventRecord = { caseId, activity: activity.slice(0, 200), start, end, row };
    const actor = cols.actor ? text(raw[cols.actor]) : '';
    const system = cols.system ? text(raw[cols.system]) : '';
    const status = cols.status ? normalizeKey(text(raw[cols.status])) : '';
    const category = cols.category ? text(raw[cols.category]).toLowerCase() : '';
    if (actor) event.actor = actor.slice(0, 120);
    if (system) event.system = system.slice(0, 120);
    if (status) event.status = status;
    if (category) {
      if (isWorkCategory(category)) event.category = category;
      else addIssue({ row, field: 'category', message: `Unknown category "${category}" ignored.` });
    }
    events.push(event);
  });

  if (events.length === 0) {
    throw new GhostWorkInputError('None of the rows could be used.', issues);
  }
  return { events, rowsRead: rows.length, rowsSkipped: skipped, issues };
}
