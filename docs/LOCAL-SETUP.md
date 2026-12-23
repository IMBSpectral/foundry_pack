# Running the Foundry Suite on your own PC

This guide sets up the whole Foundry Suite on your PC: the suite itself (`platform/`), its
Calendar, Tasks, Team chat and Meet (`workspace/`), and the 18 Foundry apps (`apps/`). It all comes
from this one repo. The Foundry Suite is standalone: it doesn't need the IOTx suite and never
connects to it. Everything runs locally, and your keys and logins are made on your machine.

Takes about an hour the first time.

## What you need

- **Access to the GitHub repo `IMBSpectral/foundry_pack`.**
- **Software:**
  - Node 20 or newer
  - Git
  - Docker Desktop (it must be running whenever you work)
- **An Anthropic API key**, only if you'll use the AI Builder or the AI features. Ask Karan for the
  team key. Don't use a personal key, and never commit it.

```bash
git clone https://github.com/IMBSpectral/foundry_pack.git foundry-suite
cd foundry-suite
```

The commands below start from the `foundry-suite` folder.

## 1. Start the database

```bash
docker run -d --name forge-postgres -p 127.0.0.1:15433:5432 \
  -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=foundry \
  --restart unless-stopped postgres:17
docker exec forge-postgres createdb -U postgres foundry_workspace
```

If you already have a `forge-postgres` container, just create the two databases in it:
`docker exec forge-postgres createdb -U postgres foundry` and the same for `foundry_workspace`.

## 2. Set up the suite

```bash
cd platform
npm install
cp .env.example .env
```

Edit `platform/.env`:

| Setting | Value |
|---|---|
| `DATABASE_URL` | already set to the `foundry` database |
| `AUTH_SECRET` | a long random string (see below) |
| `PREVIEW_TOKEN_SECRET` | another long random string |
| `DEV_LOGIN_TOKEN` | another long random string, at least 24 characters. Turns on the local sign-in link |
| `PROJECTS_ROOT` | a folder for app data, e.g. `C:/foundry-data` (create it first) |
| `SUITE_SUPER_ADMINS` | `dev@localhost` (that user sees the Builder) |
| `IOTX_SERVICE_KEY` | another long random string. The workspace uses the same one |
| `ANTHROPIC_API_KEY` | the team key, if you use the AI. Otherwise leave it empty |

Make a random string with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

Leave the Google and GitHub settings empty. You don't need them locally.

Create the tables and the local user:

```bash
npx prisma db push
npx tsx scripts/seed-dev-session.ts
```

The second command creates `dev@localhost` with a workspace.

## 3. Set up the workspace (Calendar, Tasks, Team chat, Meet)

```bash
cd ../workspace
npm install
cp .env.example .env
```

In `workspace/.env`, set `IOTX_SERVICE_KEY` to the same value as in `platform/.env`. The rest is
already filled in. Then:

```bash
npx prisma generate
npx prisma db push
```

## Start it

Two terminals:

```bash
cd workspace && npm run dev      # port 3100
cd platform  && npm run dev      # port 3000
```

Leave both running. The first start may stop after a few seconds with a Next.js "upgrade
recommended" notice. Run `npm run dev` again and it carries on. Don't run the upgrade it suggests:
the suite is pinned to its current Next.js version.

Sign in by opening this link, with your `DEV_LOGIN_TOKEN` at the end:

```
http://localhost:3000/api/dev-login?token=<your DEV_LOGIN_TOKEN>
```

You now have the full suite: Home, Mail, Files, Sheets, Docs, Slides, Insights, the Builder,
Calendar, Tasks, Team chat, Meet and the EC2 owner dashboard. The 18 Foundry apps appear once you
do steps 4 to 6.

## 4. Create each app's backend

Each app gets its own database, keys and first Admin login on your PC. Open another terminal in
`platform/` and run the commands below, **in this order**. An app can only link to apps that
are already set up, so the order matters. The suite must still be running.

```bash
S="npx tsx --env-file=.env scripts/pack-local-cloud.mts ../apps"

$S/customer-order       --port 5201
$S/product-engineering  --port 5183
$S/pattern-tooling      --port 5184 --link PRODUCT=product-engineering
$S/mould-production     --port 5181
$S/heat-production      --port 5182 --api summary --link MOULDING=mould-production
$S/stores               --port 5205 --link PRODUCT=product-engineering
$S/core-shop            --port 5207 --link PRODUCT=product-engineering --link PATTERN=pattern-tooling
$S/metallurgy-lab       --port 5209 --link HEAT=heat-production --link PRODUCT=product-engineering
$S/pouring              --port 5185 --link PATTERN=pattern-tooling --link HEAT=heat-production
$S/production-planning  --port 5186 --link PRODUCT=product-engineering --link PATTERN=pattern-tooling --link MOULDING=mould-production --link POURING=pouring
$S/shakeout-recovery    --port 5211 --link POURING=pouring
$S/fettling             --port 5212 --link RECOVERY=shakeout-recovery
$S/heat-treatment       --port 5213 --link RECOVERY=shakeout-recovery --link FETTLING=fettling --link PRODUCT=product-engineering
$S/quality              --port 5214 --link RECOVERY=shakeout-recovery --link FETTLING=fettling --link TREATMENT=heat-treatment --link PRODUCT=product-engineering
$S/machining            --port 5215 --link RECOVERY=shakeout-recovery --link FETTLING=fettling --link TREATMENT=heat-treatment --link QUALITY=quality --link PRODUCT=product-engineering
# Quality and Machining read each other: run Quality again now that Machining exists
$S/quality              --port 5214 --link RECOVERY=shakeout-recovery --link FETTLING=fettling --link TREATMENT=heat-treatment --link PRODUCT=product-engineering --link MACHINING=machining
$S/dispatch             --port 5217 --link QUALITY=quality --link CUSTOMER=customer-order
$S/wip-traceability     --port 5216 --link POURING=pouring --link RECOVERY=shakeout-recovery --link FETTLING=fettling --link TREATMENT=heat-treatment --link QUALITY=quality --link MACHINING=machining --link DISPATCH=dispatch
$S/maintenance          --port 5218
```

Running a line again is safe. It keeps the app's keys and data.

The script writes these files in the `foundry-suite` folder. They hold keys and passwords, so they're kept
out of Git. Don't share or commit them:

| File | What's in it |
|---|---|
| `apps/<app>/.env` | the app's address and key on your PC |
| `.local-suite.env` | the suite's lines for all 18 apps |
| `LOCAL-TEST-LOGINS.txt` | each app's first Admin email and password |

## 5. Connect the apps to the suite

1. Copy every line from `.local-suite.env` to the end of `platform/.env`.
2. Stop the suite (Ctrl+C) and start it again with `npm run dev`.

## 6. Start the apps

Start only the apps you're working on. For each one, in its own terminal:

```bash
cd apps/mould-production
npm install          # first time only
npm run dev -- --port 5181
```

Always use the port from step 4. The suite expects each app there.

| App | Port | App | Port |
|---|---|---|---|
| customer-order | 5201 | pouring | 5185 |
| product-engineering | 5183 | shakeout-recovery | 5211 |
| pattern-tooling | 5184 | fettling | 5212 |
| production-planning | 5186 | heat-treatment | 5213 |
| stores | 5205 | quality | 5214 |
| mould-production | 5181 | machining | 5215 |
| core-shop | 5207 | wip-traceability | 5216 |
| heat-production | 5182 | dispatch | 5217 |
| metallurgy-lab | 5209 | maintenance | 5218 |

## 7. Use it

- **The suite:** go to http://localhost:3000, signed in as `dev@localhost`. The Foundry apps are in
  the left sidebar. As a suite admin you open each app already signed in.
- **An app on its own:** open its port, e.g. http://127.0.0.1:5181. Sign in with its Admin login
  from `LOCAL-TEST-LOGINS.txt`.

## Every day after that

1. Start Docker Desktop.
2. Run `npm run dev` in `workspace/`, then in `platform/`.
3. Start the apps you need (step 6).

## When something goes wrong

| What you see | What to do |
|---|---|
| "can't reach database" or `ECONNREFUSED 15433` | Docker Desktop isn't running, or the `forge-postgres` container is stopped. Run `docker start forge-postgres` |
| The sign-in link says "Not found" | `DEV_LOGIN_TOKEN` is missing or shorter than 24 characters, or the suite wasn't restarted after you set it |
| "set up X first" from the script | Run the app it names first (follow the order in step 4) |
| An app shows "not connected" | The app it reads from isn't set up or isn't running. This is normal for apps you haven't started |
| An app is missing from the suite sidebar | Its lines aren't in `platform/.env` yet, or the suite wasn't restarted (step 5) |
| Calendar, Tasks, Team chat or Meet won't open | The workspace isn't running on port 3100, or `IOTX_SERVICE_KEY` differs between `platform/.env` and `workspace/.env` |
| A server function fails | Docker must be running, because server functions run in containers |

## Never

- Share or commit any `.env` file, `.local-suite.env` or `LOCAL-TEST-LOGINS.txt`.
- Set `DEV_LOGIN_TOKEN` on a real server.
- Point a local app at a client's server. These steps only touch your PC.
