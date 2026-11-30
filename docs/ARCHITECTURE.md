# Architecture

Ghost Work is a TypeScript monorepo (npm workspaces, project references) with **zero runtime dependencies**.

```mermaid
flowchart LR
  subgraph Sources["Authorized sources"]
    ERP[(ERP / ticket log)]
    Diary[(Time diary)]
    Export[(CSV / JSON export)]
  end
  Sources --> CLI["ghostwork CLI"]
  Sources --> Dash["Dashboard (browser)"]
  CLI -->|local| Core
  CLI -->|--remote| SDK
  Dash -->|fetch /api/analyze| Server
  SDK -->|HTTPS + Bearer key| Server
  Server --> Core["@ghost-work/core engine"]
  Server -.loads.-> Plugins["Plugins<br/>(community or premium)"]
  CLI -.loads.-> Plugins
  Core --> Report[(Ghost report JSON / Markdown)]
```

## Packages

| Package | Role | Runs in |
| --- | --- | --- |
| `@ghost-work/core` | Load, validate, classify, reconstruct, detect, aggregate, explain | Node and browsers (no Node APIs) |
| `@ghost-work/server` | HTTP API + static dashboard host, secure defaults | Node |
| `@ghost-work/sdk` | Typed client for any Ghost Work API (local or hosted) | Node and browsers |
| `@ghost-work/cli` | `analyze`, `serve`, `init`; terminal, Markdown and JSON output | Node |
| `apps/dashboard` | Thin web client: draws the report, never computes it | Browsers |

## Engine pipeline (`packages/core/src`)

1. **load.ts / csv.ts** — read CSV (comma, semicolon, tab) or JSON; map column aliases in English and Spanish;
   parse timestamps as UTC; skip and report bad rows.
2. **process.ts** — validate the official process definition and compute the declared time.
3. **classify.ts** — a priority-ordered pipeline of classifiers. The first one that answers wins:
   source category → explicit mapping → official rework → official step → plugin classifiers →
   keywords (EN/ES) → channel (off-system) → position (before the first official step) → fallback.
4. **reconstruct.ts** — per case: official standard time, ghost segments, waiting gaps (between `minWait` and
   `maxWait`), parked time, overruns of official steps, handoffs; across actors: interruptions.
5. **detectors.ts** — failure demand (lift of an activity after a failure vs. without it) and key-person risks.
6. **aggregate.ts** — activity table, category breakdown, operational debt map (orbit and trigger edges).
7. **findings.ts / i18n.ts** — ranked, evidence-backed discoveries in English or Spanish.
8. **analyze.ts** — orchestration, pseudonymization, monthly projection, plugin findings and transforms.

Every reconstructed segment carries `reason`, `confidence` and `ruleId`, so any number in a report can be traced
back to the rows and the rule that produced it.

## Security model

- The server binds to `127.0.0.1` by default and refuses other interfaces without an API key.
- API keys are compared in constant time, never logged, and the SDK refuses to send them over plain HTTP to remote hosts.
- Request bodies are size-limited, `/api/analyze` is rate-limited per client, options are whitelisted.
- The dashboard is served with a strict Content Security Policy (`'self'` only, no inline scripts or styles) and
  builds every element with DOM APIs, so data from uploaded files cannot inject markup.
- Plugins run server-side; clients never receive premium code.
