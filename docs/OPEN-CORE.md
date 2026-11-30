# Open core and plugins

Ghost Work splits into two layers:

| Layer | Contents | Distribution |
| --- | --- | --- |
| **Open core** (this repository) | Engine, built-in classifiers and detectors, server, SDK, CLI, dashboard, plugin interface | Public, AGPL-3.0-or-later |
| **Premium** | Advanced classifiers (statistical/ML), enterprise connectors (ERP, ticketing, email metadata), forecasting, benchmarking | Private repository, commercial license |

Two mechanisms keep the valuable parts private without crippling the open version:

1. **Plugins.** Premium features implement the same `GhostWorkPlugin` interface as community plugins. They are
   installed privately (a private npm package or a local folder) and loaded by the server or the CLI.
2. **Server-side processing.** The dashboard and the SDK are thin clients. When a premium deployment runs the
   server with private plugins, clients only ever receive reports — never plugin code.

## Plugin interface

```ts
import type { GhostWorkPlugin } from '@ghost-work/core';

const plugin: GhostWorkPlugin = {
  name: 'my-plugin',
  version: '1.0.0',
  tier: 'community', // or 'premium'
  classifiers: [
    {
      id: 'my-rule',
      priority: 45, // lower runs first; built-ins use 10–1000, plugins default to 50
      classify(ctx) {
        // ctx.event, ctx.key (normalized name), ctx.caseEvents, ctx.index, ctx.occurrence, ctx.process
        return null; // or { category, reason, confidence, ruleId }
      },
    },
  ],
  findings(report, ctx) {
    return []; // extra Finding objects
  },
  transformReport(report, ctx) {
    return report; // enrich or reshape
  },
};

export default plugin;
```

A plugin that throws never breaks an analysis: its error is recorded in `report.warnings`.

## Loading plugins

```bash
ghostwork analyze data/ --plugin ./examples/plugins/paper-trail.mjs
ghostwork serve --plugin @my-company/ghost-work-premium
GHOSTWORK_PLUGINS=./a.mjs,./b.mjs ghostwork serve
```

A plugin is code that runs with your permissions: only load plugins you trust.

## Remote engine

```bash
GHOSTWORK_API_URL=https://ghostwork.example.com GHOSTWORK_API_KEY=… ghostwork analyze data/ --remote
```

```ts
import { GhostWorkClient } from '@ghost-work/sdk';
const client = new GhostWorkClient({ baseUrl: process.env.GHOSTWORK_API_URL!, apiKey: process.env.GHOSTWORK_API_KEY });
const report = await client.analyze({ events: csvText, process, format: 'csv' });
```

## Keeping the private repository separate

- Private plugins live in their own repository; `plugins-private/` and `premium/` are git-ignored here as a safety net.
- Never copy premium code into this repository: anything pushed here is public and AGPL-licensed.
- Premium code depends on `@ghost-work/core` only through its public types and plugin interface.
