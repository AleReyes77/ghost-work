# Security policy

## Reporting a vulnerability

**Do not open a public issue for security problems.** Use GitHub's private reporting:
[Report a vulnerability](https://github.com/AleReyes77/ghost-work/security/advisories/new).

Include the affected version, steps to reproduce and the expected impact. You will get a first answer within
5 working days. Fixes are released as soon as possible and credited to the reporter unless you prefer otherwise.

## Supported versions

| Version | Supported |
| --- | --- |
| 0.1.x | ✅ |

## How the project protects itself

- **No secrets in the repository.** `npm run scan:secrets` runs locally and in CI; TruffleHog scans every push
  and the full history; GitHub secret scanning with push protection is enabled.
- **Dependencies:** zero runtime dependencies; Dependabot keeps development tools and GitHub Actions up to date.
- **Static analysis:** CodeQL runs on every push, every pull request and weekly.
- **Pinned actions:** every GitHub Action is pinned to a full commit SHA.
- **Signed commits:** commits on `main` are cryptographically signed and show as Verified.
- **Secure server defaults:** listens on `127.0.0.1`; refuses public interfaces without an API key (at least 16
  characters, compared in constant time); body-size and rate limits; strict CSP and security headers;
  path-traversal protection; errors never leak stack traces.
- **Privacy:** actor names are pseudonymized in every report unless the operator explicitly reveals them.
- **Plugins are code.** Only load plugins you trust. The server loads them; clients never receive their code.
