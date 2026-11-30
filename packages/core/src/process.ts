import { isWorkCategory } from './categories.js';
import { GhostWorkInputError } from './load.js';
import { normalizeKey } from './text.js';
import type { NormalizedProcess, ProcessDefinition, ValidationIssue, WorkCategory } from './types.js';

function fail(field: string, message: string): never {
  const issue: ValidationIssue = { row: 0, field, message };
  throw new GhostWorkInputError(`Invalid process definition: ${field} — ${message}`, [issue]);
}

function finiteNonNegative(value: unknown, field: string): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) fail(field, 'must be a non-negative number');
  return n;
}

/** Validates a process definition (from JSON, an API call, a file) and fills defaults. */
export function normalizeProcess(input: unknown): NormalizedProcess {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    fail('process', 'must be an object');
  }
  const def = input as Partial<ProcessDefinition>;
  const name = typeof def.name === 'string' && def.name.trim() ? def.name.trim().slice(0, 120) : fail('name', 'is required');
  if (!Array.isArray(def.officialActivities) || def.officialActivities.length === 0) {
    fail('officialActivities', 'must list at least one official activity');
  }

  const seen = new Set<string>();
  const officialActivities = def.officialActivities.map((activity, i) => {
    const field = `officialActivities[${i}]`;
    if (typeof activity !== 'object' || activity === null) fail(field, 'must be an object');
    if (typeof activity.name !== 'string' || !activity.name.trim()) fail(`${field}.name`, 'is required');
    const standardMinutes = finiteNonNegative(activity.standardMinutes, `${field}.standardMinutes`);
    if (standardMinutes === undefined) fail(`${field}.standardMinutes`, 'is required');
    const aliases = Array.isArray(activity.aliases)
      ? activity.aliases.filter((a): a is string => typeof a === 'string' && a.trim() !== '')
      : [];
    const key = normalizeKey(activity.name);
    if (seen.has(key)) fail(`${field}.name`, `"${activity.name}" is listed twice`);
    seen.add(key);
    return {
      name: activity.name.trim(),
      standardMinutes,
      aliases,
      key,
      keys: [key, ...aliases.map(normalizeKey)],
    };
  });

  const officialSystems = Array.isArray(def.officialSystems)
    ? def.officialSystems.filter((s): s is string => typeof s === 'string').map(normalizeKey).filter(Boolean)
    : [];

  const activityCategories: Record<string, WorkCategory> = {};
  if (def.activityCategories !== undefined) {
    if (typeof def.activityCategories !== 'object' || def.activityCategories === null) {
      fail('activityCategories', 'must be an object of activity → category');
    }
    for (const [activity, category] of Object.entries(def.activityCategories)) {
      if (!isWorkCategory(category)) fail(`activityCategories.${activity}`, `unknown category "${String(category)}"`);
      activityCategories[normalizeKey(activity)] = category;
    }
  }

  const costPerHour = finiteNonNegative(def.costPerHour, 'costPerHour');
  const volumePerMonth = finiteNonNegative(def.volumePerMonth, 'volumePerMonth');
  const currency = typeof def.currency === 'string' && def.currency.trim() ? def.currency.trim().slice(0, 8) : 'USD';
  const unit = typeof def.unit === 'string' && def.unit.trim() ? def.unit.trim().slice(0, 40) : 'case';

  const process: NormalizedProcess = {
    name,
    unit,
    officialActivities,
    officialSystems,
    activityCategories,
    currency,
    declaredMinutes: officialActivities.reduce((acc, a) => acc + a.standardMinutes, 0),
  };
  if (costPerHour !== undefined) process.costPerHour = costPerHour;
  if (volumePerMonth !== undefined) process.volumePerMonth = volumePerMonth;
  return process;
}
