import { isAbsolute, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { GhostWorkPlugin } from '@ghost-work/core';

function isPlugin(value: unknown): value is GhostWorkPlugin {
  if (typeof value !== 'object' || value === null) return false;
  const p = value as Partial<GhostWorkPlugin>;
  return typeof p.name === 'string' && p.name.length > 0;
}

/**
 * Loads plugins from local files or installed packages.
 *
 * SECURITY: a plugin is code that runs with your permissions. Only load
 * plugins you wrote or obtained from a source you trust.
 */
export async function loadPlugins(specs: readonly string[], cwd = process.cwd()): Promise<GhostWorkPlugin[]> {
  const plugins: GhostWorkPlugin[] = [];
  for (const raw of specs) {
    const spec = raw.trim();
    if (!spec) continue;
    const local = spec.startsWith('.') || isAbsolute(spec) || /^[a-zA-Z]:[\\/]/.test(spec);
    const target = local ? pathToFileURL(resolve(cwd, spec)).href : spec;
    let mod: Record<string, unknown>;
    try {
      mod = (await import(target)) as Record<string, unknown>;
    } catch (error) {
      throw new Error(`Could not load plugin "${spec}": ${(error as Error).message}`);
    }
    const exported = mod.default ?? mod.plugin ?? mod.plugins;
    const list = Array.isArray(exported) ? exported : [exported];
    for (const candidate of list) {
      if (!isPlugin(candidate)) throw new Error(`"${spec}" does not export a Ghost Work plugin (an object with a name).`);
      plugins.push(candidate);
    }
  }
  return plugins;
}

export function pluginSpecsFromEnv(env: NodeJS.ProcessEnv = process.env): string[] {
  return (env.GHOSTWORK_PLUGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}
