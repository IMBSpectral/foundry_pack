# Foundry Pack

The Foundry Operating System: standalone web apps for a metal-casting foundry. Each app owns its
own data and talks to the others only through small, versioned read APIs. There is no client
branding or data in this repo. Each client gets its own name, colours, icon and databases through
configuration.

Every app is Vite 5 + React 18 + Tailwind 3 + TypeScript, with its own Forge Cloud backend
(a database plus one server function, `functions/api.ts`).

## Apps

| No. | App | Folder | Port | Owns |
|---|---|---|---|---|
| 02 | Product & Engineering | `apps/product-engineering` | 5183 | Parts, grades, drawings, approved revisions |
| 03 | Pattern & Tooling | `apps/pattern-tooling` | 5184 | Patterns, cavity layouts, pair groups, pattern life |
| 04 | Production Planning | `apps/production-planning` | 5186 | Demand, production orders, weekly plans, plan vs actual |
| 06 | Moulding (Mould Production) | `apps/mould-production` | 5181 | Hourly moulds, daily goals, escalation alerts |
| 08 | Melting (Heat Production) | `apps/heat-production` | 5182 | Furnace heats, lining and patching |
| 10 | Pouring & Heat Allocation | `apps/pouring` | 5185 | Pour records, heat-to-pattern allocation, estimated pieces |

`pack.json` lists the apps, what each one provides and what it reads.

## How the apps fit together

- **One owner per record.** A part is created only in 02, a pattern only in 03, a heat only in 08,
  and a pour record only in 10. Other apps read those through the owner's read API and keep a local
  copy, so they keep working when the owner is down.
- **Read API v1.** `GET <app>/functions/api?action=read&v=1&name=<name>`, with header
  `x-api-key: <READ_API_KEY>`. Only approved data is served.
- **Links.** A link to another app is three server secrets: `<PREFIX>_URL`, `<PREFIX>_READ_KEY`
  and `<PREFIX>_ANON_KEY`. The prefixes are PRODUCT, PATTERN, MOULDING, HEAT and POURING. Every
  link is optional, and an app shows "not connected" rather than wrong numbers.
- **Owner dashboard.** Each app answers `?action=ec2` (header `x-api-key: <EC2_API_KEY>`) with KPIs,
  alerts and `facts`. The suite's EC2 page combines the facts into the owner dashboard.
- **Quantities stay separate.** A mould is not a casting. Estimated pieces = moulds poured ×
  approved cavities, and are always labelled as an estimate.

## Shared kit

`kit/` holds what every new app shares:
- accounts, roles, settings and the audit log (HMAC-signed rows);
- the read and EC2 endpoints;
- suite pass-through sign-in;
- change control (draft revision, then approval);
- local copies of other apps' lists;
- the UI components.

Apps with `"kit": true` in `pack.json` get a copy:

```bash
node scripts/sync-kit.mjs           # copy kit/ into every kit app
node scripts/sync-kit.mjs --check   # fail if a copy has drifted
```

Edit `kit/`, never the copies.

## Setting an app up for a client

In the app's folder:

1. **Branding:** edit `brand.config.json`: `company`, `appName`, `shortName`, `description`, the
   colours, and `public/icon.svg`.
2. **Database:** copy `.env.example` to `.env` and fill in the client's **own** Forge Cloud project.
   There is no default, so a copy can't reach another client's data.
3. **Tables and access:** apply `schema/app.sql`, plus `functions/_kit/schema.sql` for kit apps.
   Kit apps are owner-only on every table. Moulding and Melting declare their table access in
   `-- policy:` lines in their schema.
4. **Server secrets:**
   - Every app: `ROLE_SIGNING_KEY`.
   - Kit apps and Moulding: `ADMIN_EMAIL` and `ADMIN_INITIAL_PASSWORD`; the first sign-in with
     these creates the Admin.
   - Optional, for other apps and the suite: `READ_API_KEY`, `EC2_API_KEY` and `SUITE_SSO_KEY`.
   - Links to other apps, as above.
5. **Build and test:**

```bash
npm install
npx vitest run
npm run build     # output in dist/
```

## The suite

The Foundry Suite is the shell that shows these apps as tabs, with Home, Mail, Admin and the EC2
owner dashboard. It is set on the suite server with:
- `SUITE_PACK=foundry`;
- `SUITE_SUPER_ADMINS`: who sees the AI Builder;
- `PACK_MODULE_<ID>_*` for each app's address and keys.

Suite admins open an app already signed in; everyone else signs in to each app at its own address.

## Licences

Third-party packages are all permissive (MIT, ISC, BSD-3-Clause). Each app's
`THIRD_PARTY_NOTICES.md` lists them with their licence texts. Ship that file with the app.
