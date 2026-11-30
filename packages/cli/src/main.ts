#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { run } from './index.js';

// Optional local .env (never committed). Values already set in the shell win.
if (existsSync('.env')) process.loadEnvFile('.env');

const code = await run(process.argv.slice(2), {
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
  env: process.env,
  cwd: process.cwd(),
  isTTY: process.stdout.isTTY === true,
  columns: process.stdout.columns ?? 100,
});
if (code !== 0) process.exitCode = code;
