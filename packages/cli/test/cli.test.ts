import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { run, type Io } from '@ghost-work/cli';

const repo = fileURLToPath(new URL('../../../', import.meta.url));

function io(overrides: Partial<Io> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const value: Io = {
    stdout: (t) => out.push(t),
    stderr: (t) => err.push(t),
    env: {},
    cwd: repo,
    isTTY: false,
    columns: 100,
    ...overrides,
  };
  return { io: value, out: () => out.join(''), err: () => err.join('') };
}

describe('ghostwork CLI', () => {
  it('prints help and version', async () => {
    const h = io();
    assert.equal(await run(['--help'], h.io), 0);
    assert.match(h.out(), /ghostwork analyze/);
    const v = io();
    assert.equal(await run(['--version'], v.io), 0);
    assert.match(v.out(), /^\d+\.\d+\.\d+/);
  });

  it('analyzes an example folder as a table', async () => {
    const r = io();
    assert.equal(await run(['analyze', 'examples/order-processing'], r.io), 0);
    assert.match(r.out(), /GHOST WORK/);
    assert.match(r.out(), /WHAT NOBODY KNEW/);
    assert.doesNotMatch(r.out(), /\x1b\[/, 'no colors when not a TTY');
  });

  it('writes JSON and Markdown', async () => {
    const json = io();
    assert.equal(await run(['analyze', 'examples/invoice-approval', '--format', 'json', '--lang', 'es'], json.io), 0);
    const report = JSON.parse(json.out()) as { locale: string; process: { name: string } };
    assert.equal(report.locale, 'es');
    assert.equal(report.process.name, 'Aprobación de facturas');

    const dir = mkdtempSync(join(tmpdir(), 'ghostwork-'));
    try {
      const md = io();
      assert.equal(await run(['analyze', 'examples/order-processing', '--format', 'md', '--out', join(dir, 'r.md')], md.io), 0);
      assert.match(readFileSync(join(dir, 'r.md'), 'utf8'), /^# Ghost Work report/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('loads a plugin', async () => {
    const r = io();
    assert.equal(await run(['analyze', 'examples/order-processing', '--format', 'json', '--plugin', './examples/plugins/paper-trail.mjs'], r.io), 0);
    const report = JSON.parse(r.out()) as { engine: { plugins: { name: string }[] } };
    assert.deepEqual(report.engine.plugins.map((p) => p.name), ['paper-trail']);
  });

  it('returns usage errors with exit code 2', async () => {
    const missing = io();
    assert.equal(await run(['analyze'], missing.io), 2);
    const badFormat = io();
    assert.equal(await run(['analyze', 'examples/order-processing', '--format', 'pdf'], badFormat.io), 2);
    const unknown = io();
    assert.equal(await run(['explode'], unknown.io), 2);
  });

  it('creates a starter dataset with init and refuses to overwrite', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ghostwork-'));
    try {
      const first = io({ cwd: dir });
      assert.equal(await run(['init', 'data'], first.io), 0);
      const analyzed = io({ cwd: dir });
      assert.equal(await run(['analyze', 'data', '--format', 'json'], analyzed.io), 0);
      const again = io({ cwd: dir });
      assert.equal(await run(['init', 'data'], again.io), 2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
