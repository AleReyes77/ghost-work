# Ghost Work — the invisible work detector

[![CI](https://github.com/AleReyes77/ghost-work/actions/workflows/ci.yml/badge.svg)](https://github.com/AleReyes77/ghost-work/actions/workflows/ci.yml)
[![CodeQL](https://github.com/AleReyes77/ghost-work/actions/workflows/codeql.yml/badge.svg)](https://github.com/AleReyes77/ghost-work/actions/workflows/codeql.yml)
[![Secret scan](https://github.com/AleReyes77/ghost-work/actions/workflows/secret-scan.yml/badge.svg)](https://github.com/AleReyes77/ghost-work/actions/workflows/secret-scan.yml)
[![License: AGPL v3](https://img.shields.io/badge/license-AGPL--3.0--or--later-blue.svg)](LICENSE)
![Node](https://img.shields.io/badge/node-%E2%89%A522.18-0b8a62)
![Runtime dependencies](https://img.shields.io/badge/runtime%20dependencies-0-6250d6)

🇪🇸 [Leer en español](README.es.md)

Companies count the work that shows up in their systems — not the work needed to keep those systems running.
A process that "takes 5 minutes" really needs preparation, searching for missing data, corrections, confirmations
by phone, updates in a second system, waiting and errors nobody records.

**Ghost Work reconstructs that hidden work from the event logs you already have.** It does not measure how much work
exists; it discovers the work nobody knew existed.

![Ghost Work dashboard](docs/assets/dashboard.png)

## What it finds

| Activity | Time |
| --- | ---: |
| Process order (official) | 5 min |
| Search for missing information | 4 min |
| Correct errors | 7 min |
| Confirm by another channel | 3 min |
| Update another system | 6 min |
| **Real total** | **25 min** |

The organization believed it ran a 5-minute process. It was consuming 25 minutes of work.
(This exact example is part of the test suite.)

Beyond the time table, Ghost Work builds an **operational debt map**:

- **Unaccounted work** — preparation, searching, verification, duplicate entry.
- **Corrections and rework** — including official steps that are done twice.
- **Waiting** between steps, and **interruptions** when people are pulled off a case.
- **Off-system work** — email, phone, WhatsApp, spreadsheets.
- **Human dependencies** — activities only one person can do, handoffs per case.
- **Failure demand** — activities that exist *only because another process fails*, with the evidence
  ("happens in 90% of orders where address validation fails, 1% otherwise").
- **Monthly projection** — hidden hours and their cost.

Every finding keeps its evidence, every classification explains its reason, and actor names are pseudonymized by
default: Ghost Work measures processes, not people.

## Quick start

Requirements: Node.js 22.18 or newer.

```bash
git clone https://github.com/AleReyes77/ghost-work.git
cd ghost-work
npm ci
npm run build

npm run demo                 # analyze the example order process in the terminal
npm start                    # dashboard and API on http://127.0.0.1:4777
```

Analyze your own data:

```bash
node packages/cli/dist/main.js init my-process      # creates a template process.json + events.csv
node packages/cli/dist/main.js analyze my-process
node packages/cli/dist/main.js analyze my-process --lang es --format md --out report.md
```

## Your data

Two files (full reference in [docs/DATA-FORMAT.md](docs/DATA-FORMAT.md)):

**events.csv** — one row per piece of work, exported from any authorized source (ERP, ticketing, CRM, time diaries).

```csv
case_id,activity,start,end,actor,system,status
ORD-1,Search missing customer info,2026-10-05T08:01:00Z,2026-10-05T08:05:00Z,Ana,CRM,ok
ORD-1,Process order,2026-10-05T08:05:00Z,2026-10-05T08:11:00Z,Ana,ERP,ok
ORD-1,Update inventory spreadsheet,2026-10-05T08:20:00Z,2026-10-05T08:26:00Z,Ana,Excel,ok
```

Spanish headers (`caso, actividad, inicio, fin, responsable, sistema`), `;` separators and `duration_minutes`
instead of `end` are accepted too.

**process.json** — the official view: what the organization believes happens.

```json
{
  "name": "Order processing",
  "unit": "order",
  "officialActivities": [{ "name": "Process order", "standardMinutes": 5 }],
  "officialSystems": ["ERP"],
  "costPerHour": 14,
  "currency": "USD",
  "volumePerMonth": 1200
}
```

## Architecture

```
packages/core     the engine: pure TypeScript, zero dependencies, runs in Node and browsers
packages/server   local HTTP API (secure defaults) that also serves the dashboard
packages/sdk      client for a local or remote Ghost Work API
packages/cli      `ghostwork analyze | serve | init`
apps/dashboard    the web report (thin client, no build step, no external requests)
examples/         deterministic sample datasets and an example plugin
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and the [methodology](docs/METHODOLOGY.md).

## Open core and licensing

Ghost Work is **open core**. This repository — engine, SDK, server, CLI and dashboard — is licensed under the
**[GNU AGPL-3.0-or-later](LICENSE)**: you can use, study and modify it freely, but if you offer a modified version
as a network service you must publish your source code. Premium plugins (advanced classifiers, enterprise
connectors) live in a separate private repository and plug into the same [plugin interface](docs/OPEN-CORE.md).
Commercial licenses are available: see [LICENSING.md](LICENSING.md).

"Ghost Work" and its logo are trademarks of the author and are **not** covered by the code license.
See [TRADEMARKS.md](TRADEMARKS.md).

## Security

Zero runtime dependencies, CodeQL, TruffleHog and a built-in secret scanner on every push, Dependabot, actions pinned
by commit SHA, signed commits, and a server that refuses to listen publicly without an API key.
Report vulnerabilities privately: see [SECURITY.md](SECURITY.md).

## Contributing

Contributions are welcome in English or Spanish. Read [CONTRIBUTING.md](CONTRIBUTING.md); the CLA bot will ask you
to sign the [Contributor License Agreement](CLA.md) on your first pull request.

## License

Copyright © 2026 Alejandro Reyes. Licensed under the [GNU Affero General Public License v3.0 or later](LICENSE).
