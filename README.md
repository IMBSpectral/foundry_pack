# Foundry Operating System — Version 8 (no-sign-in demo)

This branch contains the latest integrated Foundry demo with 18 process modules, 27 job-title dashboards, a cross-module work queue, operational ledgers and stock reconciliation.

**Demo only:** the no-login mode creates a browser-scoped test dataset. Use fictional data. Do not use this version as an unauthenticated production system. Private production has a separate database, identity checks, and role assignment.

## Source and build

The suite combines the Vite/React module frontends, original TypeScript module functions, a Worker adapter, and a D1-compatible SQLite schema. The hosted demo runs all apps and the suite together; the root is not a standalone Node server.

Prerequisites: Node.js 24, npm, Python 3. Install dependencies in all 18 module directories.

In Windows CMD, from the repository root:
```cmd
for /d %D in (apps\*) do @cmd /c "cd /d %D && npm ci"
npm run build
npm test
set FOUNDRY_RELEASE_QA=1
npm test
```

In Linux/macOS:
```bash
for d in apps/*; do (cd "$d" && npm ci) || exit 1; done
npm run build
npm test
FOUNDRY_RELEASE_QA=1 npm test
```

The build generates `dist/server/index.js` and bundled module assets. Tests use in-memory SQLite, not a live company database. For hosted operation use a separate Worker-compatible deployment with a `DB` binding, apply the ordered SQL migrations in `drizzle/`, and configure a new host project. Live Site identifiers, credentials, generated build output, database contents and logs are intentionally not included.

The original standalone Forge Cloud instructions are retained in `docs/ORIGINAL_FOUNDRY_README.md`. The legacy `kit/` and `scripts/sync-kit.mjs` are retained for original repository reference; **do not run the legacy kit sync on this integrated release**, because it can overwrite module-specific integration changes.

## Release checks

The deployed version passed 578 extended checks and 57 native checks, plus anonymous session, isolation, baseline, and role guard regressions. Results do not constitute independent plant safety certification or complete production validation.
