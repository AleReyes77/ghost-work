# Changelog

All notable changes are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/) and
the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Open-core boundary guard (`npm run scan:open-core`, also part of `npm run check` and CI): fails if private or
  premium code (`premium/`, `plugins-private/`, or a `tier: 'premium'` plugin copied into the open core) is tracked
  in this public repository. Turns the `.gitignore` convention into an enforced invariant.

## [0.1.0] - 2026-11-30

### Added

- `@ghost-work/core`: reconstruction engine — classification (English/Spanish keywords, channels, position, rework,
  explicit mappings), waiting gaps, official-step overruns, interruptions, failure demand, key-person dependencies,
  operational debt map, findings in English and Spanish, Markdown export, plugin interface.
- `@ghost-work/server`: local HTTP API with secure defaults that also serves the dashboard.
- `@ghost-work/sdk`: client for local or remote Ghost Work APIs.
- `@ghost-work/cli`: `ghostwork analyze | serve | init`.
- Dashboard with the ghost bar, activity table, findings, debt map and dependencies, in English and Spanish.
- Two deterministic example datasets and an example community plugin.
- AGPL-3.0 open core, CLA, trademark policy, security policy, CodeQL, TruffleHog, Dependabot.
