# Data format

Ghost Work needs two inputs: an **event log** (what really happened) and a **process definition** (what the
organization believes happens). Only analyze data you are authorized to process.

## Event log (`events.csv` or `events.json`)

One row per piece of work.

| Field | Required | Accepted column names (case and accents ignored) |
| --- | --- | --- |
| Case id | yes | `case_id`, `case`, `order_id`, `ticket_id`, `invoice_id`, `id`, `caso`, `pedido`, `factura`, `expediente` |
| Activity | yes | `activity`, `task`, `step`, `action`, `event`, `actividad`, `tarea`, `paso`, `accion` |
| Start | yes | `start`, `start_time`, `timestamp`, `time`, `inicio`, `fecha_inicio`, `desde` |
| End **or** duration | yes | `end`, `end_time`, `finish`, `fin`, `hasta` — or `duration_minutes`, `minutes`, `duracion`, `minutos` |
| Actor | no | `actor`, `user`, `resource`, `employee`, `agent`, `usuario`, `responsable`, `empleado`, `persona` |
| System / channel | no | `system`, `channel`, `application`, `tool`, `sistema`, `canal`, `herramienta`, `medio` |
| Status | no | `status`, `outcome`, `result`, `estado`, `resultado` (`error`, `failed`, `rejected`, `rechazado`… mark failures) |
| Category | no | `category`, `categoria` — one of the category ids below; overrides every heuristic |

- **Timestamps:** ISO 8601 (`2026-10-05T08:00:00Z`), `2026-10-05 08:00`, epoch seconds/milliseconds, or day-first
  `05/10/2026 08:00`. Values without a time zone are read as UTC.
- **CSV:** comma, semicolon or tab separated; quoted fields; UTF-8 with or without BOM.
- **JSON:** an array of objects or `{ "events": [...] }` with the same field names.
- Rows with missing ids, unreadable timestamps or `end < start` are skipped and listed in `report.dataQuality.issues`.
- Limit: 250 000 events per analysis (configurable in code).

## Process definition (`process.json`)

```json
{
  "name": "Order processing",
  "unit": "order",
  "officialActivities": [
    { "name": "Process order", "standardMinutes": 5 },
    { "name": "Validate address", "standardMinutes": 0, "aliases": ["Address validation"] }
  ],
  "officialSystems": ["ERP"],
  "activityCategories": { "Weekly stock count": "verification" },
  "costPerHour": 14,
  "currency": "USD",
  "volumePerMonth": 1200
}
```

| Field | Meaning |
| --- | --- |
| `officialActivities` | The steps the organization counts, with the time it believes each takes. Repeating one in a case is rework. |
| `officialSystems` | Where official work is recorded. Work in other systems is flagged as off-system. |
| `activityCategories` | Explicit category per activity name, when a heuristic gets it wrong. |
| `costPerHour`, `currency` | Fully loaded labor cost for the monthly projection. |
| `volumePerMonth` | Cases per month. Estimated from the data period when omitted. |

## Categories

`official`, `preparation`, `search`, `correction`, `verification`, `confirmation`, `duplicate-entry`,
`error-resolution`, `waiting`, `overrun`, `interruption`, `other`.

## Analysis options

| Option | CLI flag | Default |
| --- | --- | --- |
| `locale` | `--lang en\|es` | `en` |
| `minWaitMinutes` | `--min-wait` | 1 |
| `maxWaitMinutes` | `--max-wait` | 240 (longer gaps = parked case, not counted) |
| `switchCostMinutes` | `--switch-cost` | 2 (estimated refocus cost per interruption) |
| `revealActors` | `--reveal-actors` | false (pseudonyms) |
| `includeCases` | `--include-cases` | false |
| `includeWaitingInCost` | — | false |
