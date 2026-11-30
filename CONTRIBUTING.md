# Contributing to Ghost Work

Thanks for helping make invisible work visible. Issues and pull requests are welcome in English or Spanish.

## Before you start

1. **Sign the CLA.** On your first pull request a bot asks you to sign the [Contributor License Agreement](CLA.md)
   by posting a comment. Pull requests cannot be merged without it. The CLA keeps the open core and the commercial
   license compatible; you keep the copyright of your work.
2. **Sign your commits.** `main` only accepts signed commits. The simplest way is SSH signing:

   ```bash
   git config gpg.format ssh
   git config user.signingkey ~/.ssh/id_ed25519.pub
   git config commit.gpgsign true
   ```

   Then add the same public key to GitHub as a **Signing key** (Settings → SSH and GPG keys).
3. **Never commit secrets or real data.** Use fictional examples. `npm run scan:secrets` must pass.

## Development

```bash
npm ci
npm run build        # TypeScript project references → packages/*/dist
npm test             # node:test, runs the TypeScript tests directly
npm run check        # build + type-check + tests + secret scan (run this before every push)
npm start            # dashboard on http://127.0.0.1:4777
```

Open the folder in VS Code: the `.vscode` folder has tasks (build, test, serve) and debug configurations.

## Guidelines

- The engine (`packages/core`) must stay **dependency-free** and must not use Node-only APIs: it also runs in browsers.
- Every new detector or classifier needs tests and must explain itself (a `reason` in segments, `evidence` in findings).
- User-facing text exists in English and Spanish.
- Measure processes, not people: never add features that rank or expose individual workers.
- Keep changes focused; describe *why* in the pull request.

## Plugins

New classifiers and detectors can often live in a plugin instead of the core. See
[docs/OPEN-CORE.md](docs/OPEN-CORE.md) and [examples/plugins/paper-trail.mjs](examples/plugins/paper-trail.mjs).
