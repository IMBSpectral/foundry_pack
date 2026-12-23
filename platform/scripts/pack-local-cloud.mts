/**
 * Local test backend for a pack module (e.g. foundry-suite/apps/product-engineering) on THIS PC.
 * Makes or updates the module's own Forge Cloud project: tables (kit + module schema), owner-only
 * policies, secrets, server functions, and the app's .env. No client data is involved.
 *
 *   npx tsx --env-file=.env scripts/pack-local-cloud.mts <path-to-module> [--port 5184] [--link PRODUCT=product-engineering]
 *
 *   --api    the function that answers read and EC2 (default api)
 *   --port   where the module's dev server runs (remembered in .local-cloud.json; default 5183)
 *   --link   lets this module read another module's API: sets <PREFIX>_URL, _READ_KEY and _ANON_KEY
 *            from that module's lines in .local-suite.env (set it up first). Repeatable.
 *
 * Writes (all gitignored in the pack repo):
 *   <module>/.local-cloud.json     the project id and schema hash
 *   <module>/.env                  VITE_FORGE_CLOUD_URL / VITE_FORGE_CLOUD_ANON_KEY
 *   <pack>/.local-suite.env        the PACK_MODULE_* lines for the suite (keys included)
 *   <pack>/LOCAL-TEST-LOGINS.txt   the module's first Admin login
 * Prints no keys or passwords.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { applyMigration, cloudUrl, enableCloud, getCloud, proposeMigration, readSecret, setPolicy, setSecret } from "../src/lib/cloud";
import { deployFunctions } from "../src/lib/cloud-functions";
import { repoDir } from "../src/lib/paths";

const args = process.argv.slice(2);
const opt = (name: string) => args.flatMap((a, i) => (a === `--${name}` && args[i + 1] ? [args[i + 1]] : []));
const modDir = path.resolve(args[0] ?? "");
// --api <name>: the function that answers read/ec2 (default "api"; heat-production uses "summary").
const apiFn = opt("api")[0] ?? "api";
if (!/^[a-z][a-z0-9-]*$/.test(apiFn) || !fs.existsSync(path.join(modDir, "functions", `${apiFn}.ts`))) {
  console.error(`Give the module folder (it must have functions/${apiFn}.ts).`);
  process.exit(1);
}
const packDir = path.resolve(modDir, "..", "..");
const slug = path.basename(modDir);
const ENV_ID = slug.toUpperCase().replace(/[^A-Z0-9]/g, "_");
const statePath = path.join(modDir, ".local-cloud.json");
const state = fs.existsSync(statePath) ? JSON.parse(fs.readFileSync(statePath, "utf8")) : {};
const projectId: string = state.projectId ?? crypto.randomUUID();
const rand = () => crypto.randomBytes(24).toString("base64url");

const cfg = await enableCloud(projectId);

// Schema: the kit's tables, then the module's. Every statement is IF NOT EXISTS, so re-running is safe.
const sql = [path.join(modDir, "functions", "_kit", "schema.sql"), path.join(modDir, "schema", "app.sql")]
  .filter((f) => fs.existsSync(f))
  .map((f) => fs.readFileSync(f, "utf8"))
  .join("\n");
const hash = crypto.createHash("sha256").update(sql).digest("hex").slice(0, 16);
if (state.schemaHash !== hash) {
  const id = await proposeMigration(projectId, `${slug} schema ${hash}`, sql);
  await applyMigration(projectId, id);
  console.log(`schema applied (${hash})`);
} else console.log("schema unchanged");

// Owner-only: rows belong to the module's system account; only its server function reads and writes them.
const tables = [...sql.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)].map((m) => m[1]);
// A schema can relax one table with a comment line: "-- policy: <table> read=authenticated write=owner".
type Access = "public" | "authenticated" | "owner";
const relaxed = new Map(
  [...sql.matchAll(/^--\s*policy:\s*(\w+)\s+read=(\w+)\s+write=(\w+)\s*$/gm)].map((m) => [m[1], { read: m[2] as Access, write: m[3] as Access }]),
);
for (const t of tables) await setPolicy(projectId, t, relaxed.get(t) ?? { read: "owner", write: "owner" });
if (relaxed.size) console.log(`relaxed: ${[...relaxed].map(([t, p]) => `${t} read=${p.read}`).join(", ")}`);
console.log(`owner-only access on ${tables.length} tables`);

// Secrets: kept if already set.
const adminEmail = `admin@${slug}.local`;
let adminPw: string | null = null;
const keep = async (name: string, make: () => string) => {
  const cur = await readSecret(projectId, name).catch(() => null);
  if (cur) return cur;
  const v = make();
  await setSecret(projectId, name, v);
  return v;
};
await keep("ROLE_SIGNING_KEY", rand);
await keep("ADMIN_EMAIL", () => adminEmail);
const pw = await keep("ADMIN_INITIAL_PASSWORD", () => (adminPw = rand().slice(0, 16)));
const readKey = await keep("READ_API_KEY", rand);
const ec2Key = await keep("EC2_API_KEY", rand);
const ssoKey = await keep("SUITE_SSO_KEY", rand);

// Links to other modules' read APIs. These always follow the other module's current keys.
const suiteEnv = path.join(packDir, ".local-suite.env");
const suiteVars = Object.fromEntries(
  (fs.existsSync(suiteEnv) ? fs.readFileSync(suiteEnv, "utf8").split(/\r?\n/) : []).flatMap((l) => {
    const i = l.indexOf("=");
    return i > 0 ? [[l.slice(0, i), l.slice(i + 1)]] : [];
  }),
);
for (const link of opt("link")) {
  const [prefix, other] = link.split("=");
  const oid = (other ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "_");
  const get = (k: string) => suiteVars[`PACK_MODULE_${oid}_${k}`];
  if (!/^[A-Z][A-Z0-9_]*$/.test(prefix ?? "") || !get("API_URL") || !get("READ_KEY")) {
    console.error(`--link ${link}: give PREFIX=module, and set up ${other} first.`);
    process.exit(1);
  }
  await setSecret(projectId, `${prefix}_URL`, get("API_URL"));
  await setSecret(projectId, `${prefix}_READ_KEY`, get("READ_KEY"));
  await setSecret(projectId, `${prefix}_ANON_KEY`, get("ANON_KEY") ?? "");
}

// Server functions: copy functions/ (no tests) into the project and deploy.
const fnDst = path.join(repoDir(projectId), "functions");
fs.rmSync(fnDst, { recursive: true, force: true });
fs.cpSync(path.join(modDir, "functions"), fnDst, { recursive: true, filter: (s) => !/\.test\.ts$/.test(s) });
const dep = await deployFunctions(projectId);
console.log(`functions deployed: ${dep.names.join(", ")}`);

const fresh = (await getCloud(projectId)) ?? cfg;
const url = cloudUrl(projectId);
fs.writeFileSync(path.join(modDir, ".env"), `# Local test backend on this PC (scripts/pack-local-cloud.mts). Not for any client.\nVITE_FORGE_CLOUD_URL=${url}\nVITE_FORGE_CLOUD_ANON_KEY=${fresh.anonKey}\n`);
fs.writeFileSync(statePath, JSON.stringify({ projectId, schemaHash: hash }, null, 2) + "\n");

// Suite lines (the module's address is set by whoever runs it; 5183 is the local default for new modules).
const lines = fs.existsSync(suiteEnv) ? fs.readFileSync(suiteEnv, "utf8").split("\n").filter((l) => l && !l.startsWith(`PACK_MODULE_${ENV_ID}_`)) : [];
const port = Number(opt("port")[0] ?? state.port ?? 5183);
lines.push(
  `PACK_MODULE_${ENV_ID}_URL=http://127.0.0.1:${port}`,
  `PACK_MODULE_${ENV_ID}_EC2_URL=${url}/functions/${apiFn}?action=ec2`,
  `PACK_MODULE_${ENV_ID}_EC2_KEY=${ec2Key}`,
  `PACK_MODULE_${ENV_ID}_ANON_KEY=${fresh.anonKey}`,
  `PACK_MODULE_${ENV_ID}_SSO_KEY=${ssoKey}`,
  `PACK_MODULE_${ENV_ID}_API_URL=${url}/functions/${apiFn}`,
  `PACK_MODULE_${ENV_ID}_READ_KEY=${readKey}`,
);
fs.writeFileSync(suiteEnv, lines.join("\n") + "\n");
fs.writeFileSync(statePath, JSON.stringify({ projectId, schemaHash: hash, port }, null, 2) + "\n");

if (adminPw) {
  const logins = path.join(packDir, "LOCAL-TEST-LOGINS.txt");
  fs.appendFileSync(logins, `\n${slug} (http://127.0.0.1:${port}) first Admin: ${adminEmail} / ${pw}\n`);
  console.log(`first Admin login written to LOCAL-TEST-LOGINS.txt`);
}
console.log(`project ${projectId} ready; .env written; suite lines in .local-suite.env`);
process.exit(0);
