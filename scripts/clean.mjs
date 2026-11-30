#!/usr/bin/env node
// Removes build output so the next build starts from scratch.
import { rmSync } from 'node:fs';

for (const pkg of ['core', 'sdk', 'server', 'cli']) {
  rmSync(new URL(`../packages/${pkg}/dist`, import.meta.url), { recursive: true, force: true });
}
console.log('Removed packages/*/dist');
