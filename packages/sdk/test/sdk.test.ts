import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { assertSafeBaseUrl, GhostWorkApiError, GhostWorkClient } from '@ghost-work/sdk';
import { startServer, type RunningServer } from '@ghost-work/server';

const process = {
  name: 'Order processing',
  officialActivities: [{ name: 'Process order', standardMinutes: 5 }],
};
const events = [
  { case_id: 'A', activity: 'Search missing info', start: '2026-11-02T09:00:00Z', end: '2026-11-02T09:04:00Z' },
  { case_id: 'A', activity: 'Process order', start: '2026-11-02T09:04:00Z', end: '2026-11-02T09:09:00Z' },
];

describe('URL safety', () => {
  it('allows https and local http only', () => {
    assert.ok(assertSafeBaseUrl('https://ghostwork.example.com'));
    assert.ok(assertSafeBaseUrl('http://127.0.0.1:4777'));
    assert.ok(assertSafeBaseUrl('http://localhost:4777'));
    assert.throws(() => assertSafeBaseUrl('http://ghostwork.example.com'), /plain http/);
    // Fake credentials on purpose: the SDK must refuse them. trufflehog:ignore
    assert.throws(() => assertSafeBaseUrl('https://user:pass@ghostwork.example.com'), /credentials/); // trufflehog:ignore
    assert.throws(() => assertSafeBaseUrl('ftp://x'), /http or https/);
  });
});

describe('client against a real server', () => {
  const apiKey = 'sdk-test-key-0123456789';
  let server: RunningServer;
  before(async () => {
    server = await startServer({ port: 0, apiKey });
  });
  after(() => server.close());

  it('reads health and analyzes with the API key', async () => {
    const client = new GhostWorkClient({ baseUrl: server.url, apiKey });
    const health = await client.health();
    assert.equal(health.authRequired, true);
    const report = await client.analyze({ events, process, format: 'json' });
    assert.equal(report.summary.realMinutesPerCase, 9);
  });

  it('raises a typed error without the key', async () => {
    const client = new GhostWorkClient({ baseUrl: server.url });
    await assert.rejects(client.analyze({ events, process }), (error: unknown) => {
      assert.ok(error instanceof GhostWorkApiError);
      assert.equal(error.status, 401);
      return true;
    });
  });
});
