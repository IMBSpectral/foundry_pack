// Machine reads for other Foundry modules and the owner dashboard. Read-only; nothing here writes.
//   GET ?action=read&v=1&name=heats&date=YYYY-MM-DD   header x-api-key = READ_API_KEY
//   GET ?action=ec2                                   header x-api-key = EC2_API_KEY
// Each is off until its secret is set (503). A wrong key gets 401 after a short delay. Keys are never logged or returned.
// Data is read with the same internal service identity as functions/auth.ts (derived from ROLE_SIGNING_KEY).
// Optional: PLANT_TZ_MIN = the plant's offset from UTC in minutes (default 330, India), used to find "today".
// Optional links (functions/_shared/links.ts): PRODUCT_* (02, part weight and grade) and PATTERN_* (03, cavities).
// With them each heat carries its grade and weight_kg (moulds × cavities × casting weight); without them both stay null.
import { buildHeatEc2, DEFAULT_LUNCH, heatsForDate, isDate, parseSlots, productionDate, slotStamps } from "./_shared/heats.ts";
import { ctxOf, readMasters } from "./_shared/links.ts";

type Row = Record<string, any>;
const DOMAIN = "app.local"; // same internal accounts as functions/auth.ts

const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { "content-type": "application/json" } });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
class Fail extends Error {
  status: number;
  constructor(m: string, status = 400) { super(m); this.status = status; }
}

async function mac(key: string, msg: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Constant-time string comparison for the API keys.
function safeEqual(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

async function checkKey(req: Request, envName: "READ_API_KEY" | "EC2_API_KEY") {
  const key = process.env[envName] ?? "";
  if (!key) throw new Fail(`This endpoint is not switched on (${envName} is not set).`, 503);
  if (!safeEqual(req.headers.get("x-api-key") ?? "", key)) {
    await wait(300);
    throw new Fail("Invalid or missing x-api-key.", 401);
  }
}

/** On a PC test setup, localhost inside the function container is the container; use the PC's IP instead. */
async function reachable(u: string): Promise<string> {
  if (!/^https?:\/\/(localhost|127\.0\.0\.1)(?=[:/])/.test(u)) return u;
  try {
    const dns = await import("node:dns");
    const { address } = await dns.promises.lookup("host.docker.internal", { family: 4 });
    return u.replace(/^(https?:\/\/)(localhost|127\.0\.0\.1)/, `$1${address}`);
  } catch {
    return u;
  }
}

/** A read-only REST helper signed in as the internal service identity. Caller headers pick live or test data, as in auth.ts. */
async function serviceDb(req: Request, secret: string) {
  const base = await reachable(process.env.FORGE_CLOUD_URL ?? "");
  if (!base) throw new Fail("FORGE_CLOUD_URL is not set.", 500);
  const anon = process.env.FORGE_ANON_KEY ?? "";
  const pass: Record<string, string> = {};
  for (const k of ["origin", "referer"]) {
    const v = req.headers.get(k);
    if (v) pass[k] = v;
  }
  const xf = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (xf) pass["x-forwarded-host"] = xf;
  const call = async (path: string, init: RequestInit & { token?: string } = {}) => {
    const { token, ...rest } = init;
    const r = await fetch(base + path, { ...rest, headers: { ...pass, apikey: anon, "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) } });
    const body: any = await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.status, body };
  };
  const cred = JSON.stringify({ email: "service@" + DOMAIN, password: await mac(secret, "svc") });
  let s = await call("/auth/login", { method: "POST", body: cred });
  if (!s.ok) s = await call("/auth/signup", { method: "POST", body: cred });
  if (!s.ok) throw new Fail("Sign-in service unavailable", 502);
  const token: string = s.body.token;
  return async (table: string, query: string): Promise<Row[]> => {
    const r = await call(`/rest/${table}${query}`, { token });
    if (!r.ok) throw new Fail(r.body?.error ?? `Database error ${r.status}`, 502);
    return Array.isArray(r.body) ? r.body : [];
  };
}

const tz = () => {
  const n = Number(process.env.PLANT_TZ_MIN ?? 330);
  return Number.isFinite(n) && n >= -720 && n <= 840 ? n : 330;
};

/** heat_entries of one production day: the 24 hour stamps, a few at a time (the REST filter is eq only). */
async function entriesOfDay(rest: (t: string, q: string) => Promise<Row[]>, date: string) {
  const out: Row[] = [];
  const stamps = slotStamps(date);
  for (let i = 0; i < stamps.length; i += 8) {
    const parts = await Promise.all(stamps.slice(i, i + 8).map((s) => rest("heat_entries", `?ts=eq.${encodeURIComponent(s)}&limit=100`)));
    for (const p of parts) out.push(...p);
  }
  return out;
}

export default async function (req: Request) {
  try {
    if (req.method !== "GET") throw new Fail("Use GET.", 405);
    const url = new URL(req.url);
    const action = url.searchParams.get("action") ?? "";
    if (action !== "read" && action !== "ec2") throw new Fail("Unknown request. Use ?action=read or ?action=ec2.", 400);
    await checkKey(req, action === "read" ? "READ_API_KEY" : "EC2_API_KEY");
    const secret = process.env.ROLE_SIGNING_KEY;
    if (!secret) throw new Fail("ROLE_SIGNING_KEY is not set.", 500);

    if (action === "read") {
      const v = url.searchParams.get("v") ?? "1";
      if (v !== "1") throw new Fail(`Read API version ${v} isn't supported. Use v=1.`);
      const name = url.searchParams.get("name") ?? "";
      if (name !== "heats") throw new Fail(`Nothing called ${name} can be read here. Use heats.`, 404);
      const date = url.searchParams.get("date");
      if (!isDate(date)) throw new Fail("date must be written as YYYY-MM-DD.");
      const rest = await serviceDb(req, secret);
      const [rows, masters] = await Promise.all([entriesOfDay(rest, date), readMasters()]);
      return json({ v: 1, name, data: heatsForDate(rows, date, ctxOf(masters)) });
    }

    // EC2: all entries and maintenance records are needed for the lining / patching counters (the app itself loads them all too).
    const rest = await serviceDb(req, secret);
    const now = Date.now();
    const off = tz();
    const date = productionDate(now, off);
    const [entries, maint, lunchRows, masters] = await Promise.all([
      rest("heat_entries", "?order=ts.asc&limit=20000"),
      rest("heat_maint", "?order=start.asc&limit=5000"),
      rest("heat_lunch", `?day=eq.${encodeURIComponent(date)}`).catch(() => [] as Row[]),
      readMasters(),
    ]);
    const lunch = (lunchRows[0] && parseSlots(lunchRows[0].slots)) || DEFAULT_LUNCH;
    return json(buildHeatEc2({ nowMs: now, tz: off, lunch, entries, maint, ctx: ctxOf(masters) }));
  } catch (e: any) {
    if (e instanceof Fail) return json({ error: e.message }, e.status);
    return json({ error: e?.message ?? "Failed" }, 500);
  }
}
