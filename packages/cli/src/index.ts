/**
 * ghostwork — command line for Ghost Work.
 *
 * Copyright (C) 2026 Alejandro Reyes
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */
import { existsSync, statSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  analyzeInput,
  ENGINE_VERSION,
  GhostWorkInputError,
  toMarkdown,
  type AnalysisOptions,
  type GhostReport,
  type ProcessDefinition,
} from '@ghost-work/core';
import { GhostWorkClient } from '@ghost-work/sdk';
import { startServer } from '@ghost-work/server';
import { loadPlugins, pluginSpecsFromEnv } from './plugins.js';
import { renderTable } from './render.js';

export { loadPlugins } from './plugins.js';
export { renderTable } from './render.js';

export interface Io {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  env: NodeJS.ProcessEnv;
  cwd: string;
  isTTY: boolean;
  columns: number;
}

const HELP = `
ghostwork ${ENGINE_VERSION} — the invisible work detector

Usage
  ghostwork analyze <folder|events-file> [options]
  ghostwork serve [--host 127.0.0.1] [--port 4777] [--plugin <module>]
  ghostwork init [folder]
  ghostwork --version | --help

analyze
  <folder>               Folder with events.csv (or events.json) and process.json
  <events-file>          CSV or JSON event log (then pass --process)
  -p, --process <file>   Process definition (official activities and standard times)
  -f, --format <fmt>     table (default) | md | json
  -o, --out <file>       Write the report to a file instead of stdout
  -l, --lang <en|es>     Language of the report (default en)
      --plugin <module>  Load a plugin (repeatable). Also GHOSTWORK_PLUGINS
      --reveal-actors    Show real names instead of pseudonyms
      --include-cases    Include per-case detail (json only)
      --min-wait <min>   Ignore gaps shorter than this (default 1)
      --max-wait <min>   Gaps longer than this = parked case (default 240)
      --switch-cost <min> Refocus cost per interruption (default 2)
      --remote [url]     Analyze on a Ghost Work API (GHOSTWORK_API_URL / GHOSTWORK_API_KEY)

serve
  Starts the local API and the dashboard. Set GHOSTWORK_API_KEY to protect
  /api/analyze (required when --host is not localhost).

Examples
  ghostwork analyze examples/order-processing
  ghostwork analyze examples/invoice-approval --lang es --format md -o report.md
  ghostwork serve
`;

function numberOption(value: string | undefined, name: string): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) throw new UsageError(`--${name} must be a non-negative number.`);
  return n;
}

class UsageError extends Error {}

async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as unknown;
  } catch (error) {
    throw new UsageError(`Could not read JSON from ${file}: ${(error as Error).message}`);
  }
}

function resolveInputs(target: string, processFlag: string | undefined, cwd: string) {
  const path = resolve(cwd, target);
  if (!existsSync(path)) throw new UsageError(`Not found: ${target}`);
  if (statSync(path).isDirectory()) {
    const csv = join(path, 'events.csv');
    const json = join(path, 'events.json');
    const events = existsSync(csv) ? csv : existsSync(json) ? json : undefined;
    if (!events) throw new UsageError(`No events.csv or events.json in ${target}`);
    const process = processFlag ? resolve(cwd, processFlag) : join(path, 'process.json');
    if (!existsSync(process)) throw new UsageError(`No process definition. Add process.json to ${target} or pass --process.`);
    return { events, process };
  }
  if (!processFlag) throw new UsageError('Pass --process <file> when analyzing a single events file.');
  return { events: path, process: resolve(cwd, processFlag) };
}

async function analyzeCommand(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      process: { type: 'string', short: 'p' },
      format: { type: 'string', short: 'f', default: 'table' },
      out: { type: 'string', short: 'o' },
      lang: { type: 'string', short: 'l', default: 'en' },
      plugin: { type: 'string', multiple: true },
      'reveal-actors': { type: 'boolean', default: false },
      'include-cases': { type: 'boolean', default: false },
      'min-wait': { type: 'string' },
      'max-wait': { type: 'string' },
      'switch-cost': { type: 'string' },
      remote: { type: 'string' },
      color: { type: 'boolean' },
    },
  });
  const target = positionals[0];
  if (!target) throw new UsageError('Missing <folder|events-file>. Try: ghostwork analyze examples/order-processing');
  const format = values.format;
  if (format !== 'table' && format !== 'md' && format !== 'json') throw new UsageError('--format must be table, md or json.');
  const lang = values.lang;
  if (lang !== 'en' && lang !== 'es') throw new UsageError('--lang must be en or es.');

  const inputs = resolveInputs(target, values.process, io.cwd);
  const eventsText = await readFile(inputs.events, 'utf8');
  const process = (await readJson(inputs.process)) as ProcessDefinition;
  const eventsFormat = inputs.events.toLowerCase().endsWith('.json') ? 'json' : 'csv';

  const options: AnalysisOptions = {
    locale: lang,
    revealActors: values['reveal-actors'],
    includeCases: values['include-cases'],
  };
  const minWait = numberOption(values['min-wait'], 'min-wait');
  const maxWait = numberOption(values['max-wait'], 'max-wait');
  const switchCost = numberOption(values['switch-cost'], 'switch-cost');
  if (minWait !== undefined) options.minWaitMinutes = minWait;
  if (maxWait !== undefined) options.maxWaitMinutes = maxWait;
  if (switchCost !== undefined) options.switchCostMinutes = switchCost;

  let report: GhostReport;
  const remoteFlagUsed = args.some((a) => a === '--remote' || a.startsWith('--remote='));
  if (remoteFlagUsed) {
    const baseUrl = values.remote || io.env.GHOSTWORK_API_URL;
    if (!baseUrl) throw new UsageError('--remote needs a URL or GHOSTWORK_API_URL.');
    if (values.plugin?.length) throw new UsageError('Plugins run on the server; --plugin cannot be combined with --remote.');
    const client = new GhostWorkClient({ baseUrl, ...(io.env.GHOSTWORK_API_KEY ? { apiKey: io.env.GHOSTWORK_API_KEY } : {}) });
    report = await client.analyze({ events: eventsText, process, format: eventsFormat, options });
  } else {
    const plugins = await loadPlugins([...pluginSpecsFromEnv(io.env), ...(values.plugin ?? [])], io.cwd);
    report = analyzeInput({ events: eventsText, process, format: eventsFormat, options: { ...options, plugins } });
  }

  const color = values.color ?? (io.isTTY && !io.env.NO_COLOR && !values.out);
  const output =
    format === 'json'
      ? JSON.stringify(report, null, 2) + '\n'
      : format === 'md'
        ? toMarkdown(report)
        : renderTable(report, { color, width: io.columns });

  if (values.out) {
    const outPath = resolve(io.cwd, values.out);
    await writeFile(outPath, output, 'utf8');
    io.stderr(`Report written to ${outPath}\n`);
  } else {
    io.stdout(output);
  }
  return 0;
}

async function serveCommand(args: string[], io: Io): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      host: { type: 'string', default: '127.0.0.1' },
      port: { type: 'string', default: '4777' },
      plugin: { type: 'string', multiple: true },
      'no-samples': { type: 'boolean', default: false },
    },
  });
  const port = Number(values.port);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new UsageError('--port must be 0-65535.');
  const plugins = await loadPlugins([...pluginSpecsFromEnv(io.env), ...(values.plugin ?? [])], io.cwd);
  const running = await startServer({
    host: values.host,
    port,
    ...(io.env.GHOSTWORK_API_KEY ? { apiKey: io.env.GHOSTWORK_API_KEY } : {}),
    plugins,
    ...(values['no-samples'] ? { samplesDir: null } : {}),
    log: (line) => io.stderr(`${new Date().toISOString()} ${line}\n`),
  });
  io.stderr(`Ghost Work ${ENGINE_VERSION} — dashboard and API on ${running.url}\n`);
  io.stderr(io.env.GHOSTWORK_API_KEY ? 'API key required for /api/analyze.\n' : 'No API key set (local use only).\n');
  if (plugins.length) io.stderr(`Plugins: ${plugins.map((p) => p.name).join(', ')}\n`);
  const stop = () => {
    void running.close().then(() => process.exit(0));
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  return new Promise<number>(() => {}); // runs until stopped
}

const TEMPLATE_PROCESS = {
  name: 'My process',
  unit: 'case',
  officialActivities: [{ name: 'Process case', standardMinutes: 5 }],
  officialSystems: ['ERP'],
  costPerHour: 15,
  currency: 'USD',
};

const TEMPLATE_EVENTS = `case_id,activity,start,end,actor,system,status
C-001,Search missing information,2026-11-02T09:00:00Z,2026-11-02T09:04:00Z,Ana,Email,ok
C-001,Process case,2026-11-02T09:05:00Z,2026-11-02T09:11:00Z,Ana,ERP,ok
C-001,Update tracking spreadsheet,2026-11-02T09:20:00Z,2026-11-02T09:26:00Z,Ana,Excel,ok
C-002,Process case,2026-11-02T09:30:00Z,2026-11-02T09:35:00Z,Luis,ERP,error
C-002,Call customer to confirm,2026-11-02T09:40:00Z,2026-11-02T09:43:00Z,Luis,Phone,ok
C-002,Correct case data,2026-11-02T09:44:00Z,2026-11-02T09:51:00Z,Luis,ERP,ok
`;

async function initCommand(args: string[], io: Io): Promise<number> {
  const dir = resolve(io.cwd, args[0] ?? 'ghost-work-data');
  await mkdir(dir, { recursive: true });
  const files: [string, string][] = [
    ['process.json', JSON.stringify(TEMPLATE_PROCESS, null, 2) + '\n'],
    ['events.csv', TEMPLATE_EVENTS],
  ];
  for (const [name, content] of files) {
    const path = join(dir, name);
    try {
      // 'wx' fails atomically if the file exists: never overwrite the user's data.
      await writeFile(path, content, { encoding: 'utf8', flag: 'wx' });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new UsageError(`${path} already exists; not overwriting.`);
      throw error;
    }
  }
  io.stdout(`Created ${join(dir, 'process.json')} and ${join(dir, 'events.csv')}\nNext: ghostwork analyze ${args[0] ?? 'ghost-work-data'}\n`);
  return 0;
}

/** Runs the CLI and returns the exit code. Never calls process.exit itself (except serve on SIGINT). */
export async function run(argv: string[], io: Io): Promise<number> {
  const [command, ...rest] = argv;
  try {
    switch (command) {
      case undefined:
      case '-h':
      case '--help':
      case 'help':
        io.stdout(HELP);
        return 0;
      case '-v':
      case '--version':
        io.stdout(`${ENGINE_VERSION}\n`);
        return 0;
      case 'analyze':
        return await analyzeCommand(rest, io);
      case 'serve':
        return await serveCommand(rest, io);
      case 'init':
        return await initCommand(rest, io);
      default:
        throw new UsageError(`Unknown command "${command}". Run ghostwork --help.`);
    }
  } catch (error) {
    if (error instanceof GhostWorkInputError) {
      io.stderr(`Input error: ${error.message}\n`);
      for (const issue of error.issues.slice(0, 10)) io.stderr(`  row ${issue.row} · ${issue.field}: ${issue.message}\n`);
      return 1;
    }
    if (error instanceof UsageError || (error as { code?: string }).code?.startsWith('ERR_PARSE_ARGS')) {
      io.stderr(`${(error as Error).message}\n`);
      return 2;
    }
    io.stderr(`Error: ${(error as Error).message}\n`);
    return 1;
  }
}
