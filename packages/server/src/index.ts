/**
 * @ghost-work/server — local HTTP API + dashboard host.
 *
 * Secure by default: listens on 127.0.0.1, refuses to listen on a public
 * interface without an API key, limits body size and request rate, and sends
 * strict security headers. Premium plugins (if any) are loaded here, on the
 * server side, so clients never receive their code.
 *
 * Copyright (C) 2026 Alejandro Reyes
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */
import { timingSafeEqual } from 'node:crypto';
import { open, readdir, readFile, stat, type FileHandle } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  analyzeInput,
  ENGINE_VERSION,
  GhostWorkInputError,
  type AnalysisOptions,
  type GhostWorkPlugin,
} from '@ghost-work/core';

export interface ServerOptions {
  host?: string;
  port?: number;
  /** When set, /api/analyze requires `Authorization: Bearer <apiKey>`. */
  apiKey?: string;
  plugins?: GhostWorkPlugin[];
  /** Folder with the dashboard. `null` disables it. */
  dashboardDir?: string | null;
  /** Folder with example datasets. `null` disables /api/samples. */
  samplesDir?: string | null;
  maxBodyBytes?: number;
  /** Analyze requests per minute per client IP. */
  rateLimitPerMinute?: number;
  log?: (line: string) => void;
}

const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const DEFAULT_DASHBOARD_DIR = join(REPO_ROOT, 'apps', 'dashboard');
export const DEFAULT_SAMPLES_DIR = join(REPO_ROOT, 'examples');

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.csv': 'text/csv; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

const SECURITY_HEADERS: Record<string, string> = {
  'content-security-policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()',
};

export function isLoopback(host: string): boolean {
  return host === 'localhost' || host === '::1' || host === '[::1]' || /^127\./.test(host);
}

/**
 * Constant-time comparison so the key cannot be guessed byte by byte. Both
 * values are padded to the same length, compared in full, and only then is
 * the length checked.
 */
export function keyMatches(provided: string | undefined, expected: string): boolean {
  if (!provided) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  const size = Math.max(a.length, b.length);
  const paddedA = Buffer.alloc(size);
  const paddedB = Buffer.alloc(size);
  a.copy(paddedA);
  b.copy(paddedB);
  const same = timingSafeEqual(paddedA, paddedB);
  return same && a.length === b.length;
}

/** Reads a regular file through one handle (no stat-then-read race). Null when missing or not a file. */
async function readRegularFile(path: string): Promise<Buffer | null> {
  let handle: FileHandle | undefined;
  try {
    handle = await open(path, 'r');
    if (!(await handle.stat()).isFile()) return null;
    return await handle.readFile();
  } catch {
    return null;
  } finally {
    await handle?.close();
  }
}

class HttpError extends Error {
  readonly status: number;
  readonly extra: Record<string, unknown>;
  constructor(status: number, message: string, extra: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...headers,
  });
  res.end(payload);
}

async function readBody(req: IncomingMessage, limit: number): Promise<string> {
  const declared = Number(req.headers['content-length'] ?? 0);
  if (declared > limit) throw new HttpError(413, `Body too large (limit ${limit} bytes).`);
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = chunk as Buffer;
    size += buf.length;
    if (size > limit) throw new HttpError(413, `Body too large (limit ${limit} bytes).`);
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function sanitizeOptions(input: unknown): AnalysisOptions {
  if (typeof input !== 'object' || input === null) return {};
  const raw = input as Record<string, unknown>;
  const options: AnalysisOptions = {};
  if (raw.locale === 'es' || raw.locale === 'en') options.locale = raw.locale;
  for (const key of ['minWaitMinutes', 'maxWaitMinutes', 'switchCostMinutes'] as const) {
    const value = raw[key];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) options[key] = value;
  }
  for (const key of ['includeWaitingInCost', 'revealActors', 'includeCases'] as const) {
    if (typeof raw[key] === 'boolean') options[key] = raw[key];
  }
  return options;
}

class RateLimiter {
  readonly #limit: number;
  readonly #hits = new Map<string, { windowStart: number; count: number }>();
  constructor(limit: number) {
    this.#limit = limit;
  }
  allow(key: string, now = Date.now()): boolean {
    const entry = this.#hits.get(key);
    if (!entry || now - entry.windowStart >= 60_000) {
      if (this.#hits.size > 10_000) this.#hits.clear();
      this.#hits.set(key, { windowStart: now, count: 1 });
      return true;
    }
    entry.count += 1;
    return entry.count <= this.#limit;
  }
}

const SAMPLE_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;

async function listSamples(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const names: string[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !SAMPLE_NAME.test(entry.name)) continue;
    try {
      await stat(join(dir, entry.name, 'events.csv'));
      await stat(join(dir, entry.name, 'process.json'));
      names.push(entry.name);
    } catch {
      // not a dataset folder
    }
  }
  return names.sort();
}

async function serveStatic(root: string, pathname: string, res: ServerResponse): Promise<boolean> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return false;
  }
  if (decoded.includes('\0')) return false;
  const base = resolve(root);
  const file = resolve(base, `.${decoded}`);
  if (file !== base && !file.startsWith(base + sep)) return false; // path traversal

  // A directory request ("/" or "/docs/") serves its index.html.
  const candidates = decoded.endsWith('/') || file === base ? [join(file, 'index.html')] : [file, join(file, 'index.html')];
  for (const candidate of candidates) {
    const type = CONTENT_TYPES[extname(candidate).toLowerCase()];
    if (!type) continue;
    const body = await readRegularFile(candidate);
    if (!body) continue;
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      'content-type': type,
      'cache-control': 'no-cache', // always revalidate: dashboard files change with each release
    });
    res.end(body);
    return true;
  }
  return false;
}

export function createGhostWorkServer(options: ServerOptions = {}): Server {
  const host = options.host ?? '127.0.0.1';
  const apiKey = options.apiKey?.trim() || undefined;
  if (!isLoopback(host) && !apiKey) {
    throw new Error(
      `Refusing to listen on ${host} without an API key. Set GHOSTWORK_API_KEY or use --host 127.0.0.1.`,
    );
  }
  if (apiKey && apiKey.length < 16) throw new Error('GHOSTWORK_API_KEY must be at least 16 characters long.');

  const plugins = options.plugins ?? [];
  const dashboardDir = options.dashboardDir === undefined ? DEFAULT_DASHBOARD_DIR : options.dashboardDir;
  const samplesDir = options.samplesDir === undefined ? DEFAULT_SAMPLES_DIR : options.samplesDir;
  const maxBodyBytes = options.maxBodyBytes ?? 15 * 1024 * 1024;
  const limiter = new RateLimiter(options.rateLimitPerMinute ?? 60);
  const log = options.log ?? (() => {});

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const method = req.method ?? 'GET';
    const path = url.pathname;

    if (path === '/api/health' && method === 'GET') {
      send(res, 200, {
        status: 'ok',
        version: ENGINE_VERSION,
        authRequired: apiKey !== undefined,
        plugins: plugins.map((p) => ({ name: p.name, version: p.version, tier: p.tier })),
      });
      return;
    }

    if (path === '/api/samples' && method === 'GET') {
      if (!samplesDir) throw new HttpError(404, 'Samples are disabled.');
      send(res, 200, { samples: await listSamples(samplesDir) });
      return;
    }

    const sample = /^\/api\/samples\/([^/]+)$/.exec(path);
    if (sample && method === 'GET') {
      const name = sample[1]!;
      if (!samplesDir || !SAMPLE_NAME.test(name)) throw new HttpError(404, 'Sample not found.');
      try {
        const [events, process] = await Promise.all([
          readFile(join(samplesDir, name, 'events.csv'), 'utf8'),
          readFile(join(samplesDir, name, 'process.json'), 'utf8'),
        ]);
        send(res, 200, { name, events, process: JSON.parse(process) as unknown });
      } catch {
        throw new HttpError(404, 'Sample not found.');
      }
      return;
    }

    if (path === '/api/analyze') {
      if (method !== 'POST') throw new HttpError(405, 'Use POST.', { allow: 'POST' });
      if (apiKey) {
        const header = req.headers.authorization ?? '';
        const token = header.startsWith('Bearer ') ? header.slice(7).trim() : undefined;
        if (!keyMatches(token, apiKey)) throw new HttpError(401, 'Missing or invalid API key.');
      }
      const client = req.socket.remoteAddress ?? 'unknown';
      if (!limiter.allow(client)) throw new HttpError(429, 'Too many requests. Try again in a minute.');
      const contentType = req.headers['content-type'] ?? '';
      if (!contentType.includes('application/json')) throw new HttpError(415, 'Send application/json.');

      const text = await readBody(req, maxBodyBytes);
      let body: Record<string, unknown>;
      try {
        const parsed: unknown = JSON.parse(text);
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('not an object');
        body = parsed as Record<string, unknown>;
      } catch {
        throw new HttpError(400, 'Body must be a JSON object: { events, process, format?, options? }.');
      }
      const format = body.format === 'csv' || body.format === 'json' ? body.format : undefined;
      const report = analyzeInput({
        events: body.events,
        process: body.process,
        ...(format ? { format } : {}),
        options: { ...sanitizeOptions(body.options), plugins },
      });
      send(res, 200, report);
      return;
    }

    if (path.startsWith('/api/')) throw new HttpError(404, 'Unknown endpoint.');

    if ((method === 'GET' || method === 'HEAD') && dashboardDir) {
      if (await serveStatic(dashboardDir, path, res)) return;
    }
    throw new HttpError(404, 'Not found.');
  }

  const server = createServer((req, res) => {
    const started = Date.now();
    res.on('finish', () => log(`${req.method} ${(req.url ?? '').split('?')[0]} ${res.statusCode} ${Date.now() - started}ms`));
    handle(req, res).catch((error: unknown) => {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      if (error instanceof HttpError) {
        const headers: Record<string, string> = {};
        if (error.status === 401) headers['www-authenticate'] = 'Bearer';
        if (typeof error.extra.allow === 'string') headers.allow = error.extra.allow;
        send(res, error.status, { error: error.message }, headers);
      } else if (error instanceof GhostWorkInputError) {
        send(res, 422, { error: error.message, issues: error.issues.slice(0, 50) });
      } else {
        log(`internal error: ${(error as Error)?.message ?? String(error)}`);
        send(res, 500, { error: 'Internal error.' });
      }
    });
  });
  server.requestTimeout = 60_000;
  server.headersTimeout = 15_000;
  return server;
}

export interface RunningServer {
  server: Server;
  url: string;
  close(): Promise<void>;
}

export async function startServer(options: ServerOptions = {}): Promise<RunningServer> {
  const host = options.host ?? '127.0.0.1';
  const server = createGhostWorkServer(options);
  await new Promise<void>((resolvePromise, reject) => {
    server.once('error', reject);
    server.listen(options.port ?? 4777, host, () => {
      server.off('error', reject);
      resolvePromise();
    });
  });
  const address = server.address() as AddressInfo;
  const shownHost = address.family === 'IPv6' ? `[${address.address}]` : address.address;
  return {
    server,
    url: `http://${shownHost}:${address.port}`,
    close: () =>
      new Promise<void>((resolveClose, reject) => {
        server.close((err) => (err ? reject(err) : resolveClose()));
        server.closeAllConnections();
      }),
  };
}
