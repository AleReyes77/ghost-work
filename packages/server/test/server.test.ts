import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { createGhostWorkServer, keyMatches, startServer, type RunningServer } from '@ghost-work/server';

const examples = new URL('../../../examples/', import.meta.url);
const events = readFileSync(new URL('order-processing/events.csv', examples), 'utf8');
const process = JSON.parse(readFileSync(new URL('order-processing/process.json', examples), 'utf8')) as unknown;

async function post(url: string, body: unknown, headers: Record<string, string> = {}) {
  return fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

describe('server without API key', () => {
  let server: RunningServer;
  before(async () => {
    server = await startServer({ port: 0, rateLimitPerMinute: 3 });
  });
  after(() => server.close());

  it('reports health and sends security headers', async () => {
    const res = await fetch(`${server.url}/api/health`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { status: string; authRequired: boolean };
    assert.equal(body.status, 'ok');
    assert.equal(body.authRequired, false);
    assert.match(res.headers.get('content-security-policy') ?? '', /default-src 'self'/);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
  });

  it('lists and serves the example datasets', async () => {
    const list = (await (await fetch(`${server.url}/api/samples`)).json()) as { samples: string[] };
    assert.deepEqual(list.samples, ['invoice-approval', 'order-processing']);
    const sample = await fetch(`${server.url}/api/samples/order-processing`);
    assert.equal(sample.status, 200);
    assert.equal((await fetch(`${server.url}/api/samples/..%2Fpackages`)).status, 404);
  });

  it('analyzes a CSV log', async () => {
    const res = await post(`${server.url}/api/analyze`, { events, process, format: 'csv', options: { locale: 'es' } });
    assert.equal(res.status, 200);
    const report = (await res.json()) as { summary: { multiplier: number }; locale: string };
    assert.ok(report.summary.multiplier > 1);
    assert.equal(report.locale, 'es');
  });

  it('returns 422 with issues for bad input and 400 for bad JSON', async () => {
    const bad = await post(`${server.url}/api/analyze`, { events: 'case_id\nA', process });
    assert.equal(bad.status, 422);
    assert.match(((await bad.json()) as { error: string }).error, /Missing required column/);
    const malformed = await post(`${server.url}/api/analyze`, '{nope');
    assert.equal(malformed.status, 400);
  });

  it('rate-limits analyze calls', async () => {
    const res = await post(`${server.url}/api/analyze`, { events, process });
    assert.equal(res.status, 429);
  });

  it('serves the dashboard and blocks path traversal', async () => {
    const page = await fetch(`${server.url}/`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Ghost Work/);
    assert.equal((await fetch(`${server.url}/..%2F..%2Fpackage.json`)).status, 404);
    assert.equal((await fetch(`${server.url}/%2e%2e/%2e%2e/package.json`)).status, 404);
  });
});

describe('server with API key', () => {
  const apiKey = 'test-key-0123456789abcdef';
  let server: RunningServer;
  before(async () => {
    server = await startServer({ port: 0, apiKey, maxBodyBytes: 2_000_000 });
  });
  after(() => server.close());

  it('requires a Bearer token', async () => {
    const missing = await post(`${server.url}/api/analyze`, { events, process });
    assert.equal(missing.status, 401);
    assert.equal(missing.headers.get('www-authenticate'), 'Bearer');
    const wrong = await post(`${server.url}/api/analyze`, { events, process }, { authorization: 'Bearer nope' });
    assert.equal(wrong.status, 401);
    const ok = await post(`${server.url}/api/analyze`, { events, process }, { authorization: `Bearer ${apiKey}` });
    assert.equal(ok.status, 200);
  });

  it('rejects bodies over the limit', async () => {
    const huge = 'x'.repeat(2_100_000);
    const res = await post(`${server.url}/api/analyze`, { events: huge, process }, { authorization: `Bearer ${apiKey}` });
    assert.equal(res.status, 413);
  });
});

describe('secure defaults', () => {
  it('refuses a public interface without an API key', () => {
    assert.throws(() => createGhostWorkServer({ host: '0.0.0.0' }), /without an API key/);
    assert.throws(() => createGhostWorkServer({ host: '0.0.0.0', apiKey: 'short' }), /at least 16/);
  });

  it('compares keys in constant time', () => {
    assert.equal(keyMatches('abc', 'abc'), true);
    assert.equal(keyMatches('abd', 'abc'), false);
    assert.equal(keyMatches(undefined, 'abc'), false);
  });
});
