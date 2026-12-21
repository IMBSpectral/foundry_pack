// GENERATED from kit/functions/_kit/core.ts by scripts/sync-kit.mjs. Edit kit/, not this copy.
// Foundry module kit: the server side every module shares.
// Copied into each app as functions/_kit/ by scripts/sync-kit.mjs. Edit kit/, never the copies.
//
// What it gives a module:
// - Accounts: email stored encrypted (AES-GCM), password as a peppered PBKDF2 hash. The platform sign-in
//   account behind each person has a random alias and a server-derived password nobody knows.
// - Roles, people and settings, each signed with ROLE_SIGNING_KEY, so a row edited directly in the database is ignored.
// - Every table is owned by the module's system account (policy "owner"), and all reads and writes go through
//   this function. A signed-in person can't read or change tables directly; their role is checked here.
// - Admin pass-through from the suite (auth.sso), a versioned read API for other modules (READ_API_KEY),
//   the EC2 summary for the suite (EC2_API_KEY), and a signed audit log.
//
// Secrets per module: ROLE_SIGNING_KEY, ADMIN_EMAIL, ADMIN_INITIAL_PASSWORD, and optionally
// READ_API_KEY, EC2_API_KEY, SUITE_SSO_KEY.

export type Row = Record<string, any>;
export type Db = (method: string, table: string, query?: string, body?: unknown) => Promise<any>;
export type Perm = { key: string; label: string; group: string };
export type RoleDef = { key: string; name: string; permissions: string[] };
export type Me = { uid: string; name: string; role: string };

export type Kpi = { label: string; value: number | string; unit?: string; target?: number; tone?: "good" | "warn" | "bad" | "neutral"; hint?: string };
/** One row of a fact list: a key (part, furnace, hour…), a count, and optional estimated pieces. */
export type FactRow = { key: string; value: number; pieces?: number };
/**
 * facts: numbers for the suite's owner dashboard (see REA-V1 web/src/lib/iotx/ec2.ts for the accepted keys).
 * Each module sends only its own: e.g. pouring sends moulds_poured_today and estimated_pieces_today.
 */
export type Ec2Facts = { date?: string } & Record<string, string | number | FactRow[] | undefined>;
export type Ec2Summary = { asOf: string; kpis: Kpi[]; alerts: { text: string; level: "info" | "warn" | "bad" }[]; facts?: Ec2Facts };

/** What a module's own actions get. */
export interface Ctx {
  db: Db;
  me: Me;
  perms: string[];
  isAdmin: boolean;
  settings: Record<string, string>;
  can: (perm: string) => boolean;
  need: (perm: string) => void;
  audit: (action: string, ref: string, detail?: unknown) => Promise<void>;
}
/** What the read API and EC2 get: the system database and settings, no person. */
export interface SysCtx {
  db: Db;
  settings: Record<string, string>;
}

export interface ModuleDef {
  /** Same id the suite uses, e.g. "product-engineering". Checked in pass-through tokens. */
  id: string;
  perms: Perm[];
  /** Built-in roles besides Admin (Admin always has every permission). */
  roles: RoleDef[];
  settings: Record<string, string>;
  /** Check and normalise one setting from Admin → Settings; throw fail(400, …) when it's wrong. */
  setting?: (key: string, value: unknown) => string;
  /** The module's tables besides the kit's own, so seed and checks know them. */
  tables: string[];
  actions: Record<string, (c: Ctx, body: Row) => Promise<unknown>>;
  /** Read API v1 for other modules: GET ?action=read&name=<name>&v=1 with x-api-key = READ_API_KEY. */
  read?: Record<string, (c: SysCtx, q: URLSearchParams) => Promise<unknown>>;
  /** EC2 summary for the suite: GET ?action=ec2 with x-api-key = EC2_API_KEY. */
  ec2?: (c: SysCtx) => Promise<Ec2Summary>;
  /** Scheduled work: POST {action:"cron"}. */
  cron?: (c: SysCtx) => Promise<unknown>;
}

export const KIT_TABLES = ["accounts", "profiles", "roles", "settings", "audit_log"];
export const ADMIN_PERMS: Perm[] = [
  { key: "admin.users", label: "Add and manage people", group: "Admin" },
  { key: "admin.roles", label: "Create and edit roles", group: "Admin" },
  { key: "admin.settings", label: "Change settings", group: "Admin" },
  { key: "admin.audit", label: "See the audit log", group: "Admin" },
];

export const fail = (status: number, message: string) => Object.assign(new Error(message), { status });
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
const enc = new TextEncoder();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const hex = (u: Uint8Array) => Array.from(u).map((b) => b.toString(16).padStart(2, "0")).join("");
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ALIAS_DOMAIN = "accounts.example.com";

// ---- small input helpers for module actions ----
export const text = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);
export function required(v: unknown, label: string, max = 200) {
  const s = text(v, max);
  if (!s) throw fail(400, `${label} is required.`);
  return s;
}
export function number(v: unknown, label: string, opts: { min?: number; max?: number; int?: boolean; optional?: boolean } = {}) {
  if ((v === undefined || v === null || String(v).trim() === "") && opts.optional) return null;
  const n = Number(String(v ?? "").trim());
  if (!Number.isFinite(n) || (opts.int && !Number.isInteger(n))) throw fail(400, `${label} must be a ${opts.int ? "whole " : ""}number.`);
  if (opts.min !== undefined && n < opts.min) throw fail(400, `${label} can't be below ${opts.min}.`);
  if (opts.max !== undefined && n > opts.max) throw fail(400, `${label} can't be above ${opts.max}.`);
  return n;
}
export function oneOf<T extends string>(v: unknown, allowed: readonly T[], label: string): T {
  const s = String(v ?? "") as T;
  if (!allowed.includes(s)) throw fail(400, `${label} must be one of: ${allowed.join(", ")}.`);
  return s;
}
/** A value safe to put in a REST filter (eq.<value>). */
export const q = (v: unknown) => encodeURIComponent(String(v ?? ""));

// ---- crypto ----
export async function sign(secret: string, msg: string) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(msg))));
}
async function aesKey(secret: string) {
  const h = await crypto.subtle.digest("SHA-256", enc.encode(secret + "|enc"));
  return crypto.subtle.importKey("raw", h, "AES-GCM", false, ["encrypt", "decrypt"]);
}
async function encrypt(secret: string, s: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(secret), enc.encode(s)));
  return b64(iv) + "." + b64(ct);
}
async function decrypt(secret: string, s: string) {
  const [a, b] = s.split(".");
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(a) }, await aesKey(secret), unb64(b));
  return new TextDecoder().decode(pt);
}
async function hashPw(secret: string, salt: string, pw: string) {
  const k = await crypto.subtle.importKey("raw", enc.encode(pw), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode(secret + "|" + salt), iterations: 100000 }, k, 256);
  return hex(new Uint8Array(bits));
}
/** Constant-time comparison for keys and signatures. */
export function same(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

const roleMsg = (key: string, name: string, perms: string) => `roles|${key}|${name}|${perms}`;
const profileMsg = (uid: string, role: string, name: string) => `profiles|${uid}|${role}|${name}`;
const settingMsg = (key: string, value: string) => `settings|${key}|${value}`;
const accMsg = (a: Row) => `accounts|${a.uid}|${a.ek}|${a.ec}|${a.ph}|${a.salt}|${a.alias}`;
const auditMsg = (a: Row) => `audit|${a.at}|${a.uid}|${a.who}|${a.action}|${a.ref}|${a.detail}`;
const emailKey = (secret: string, email: string) => sign(secret, "email|" + email);

// ---- database access ----
// Headers of the browser request, passed on so the platform picks the same database (live or test) as the site.
let callerHeaders: Record<string, string> = {};
function captureCaller(req: Request) {
  const h: Record<string, string> = {};
  for (const k of ["origin", "referer", "host", "x-forwarded-host"]) {
    const v = req.headers.get(k);
    if (v) h[k === "host" || k === "x-forwarded-host" ? "x-forwarded-host" : k] = v;
  }
  callerHeaders = h;
}

// Functions run in a container. On a PC test setup the backend address is localhost, which inside the
// container is the container itself. Use the PC's address as an IP (a host name would be treated as a
// custom domain by the platform). Servers use a public address and are left alone.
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
let basePromise: Promise<string> | null = null;
export function cloudBase(): Promise<string> {
  basePromise ??= reachable(process.env.FORGE_CLOUD_URL ?? "");
  return basePromise;
}

function makeDb(auth: string): Db {
  const anon = process.env.FORGE_ANON_KEY ?? "";
  return async (method, table, query = "", body) => {
    const r = await fetch(`${await cloudBase()}/rest/${table}${query}`, {
      method,
      headers: { ...callerHeaders, apikey: anon, "content-type": "application/json", authorization: auth },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const raw = await r.text();
    let data: any = raw;
    try {
      data = JSON.parse(raw);
    } catch {}
    if (!r.ok) throw Object.assign(new Error(data?.error ?? `Database error ${r.status}`), { status: r.status });
    return data;
  };
}

async function platform(path: string, body: unknown) {
  const r = await fetch(`${await cloudBase()}/auth/${path}`, {
    method: "POST",
    headers: { ...callerHeaders, apikey: process.env.FORGE_ANON_KEY ?? "", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const d: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d?.error ?? `Sign-in service error ${r.status}`);
  return d as { user: { id: string; email: string }; token: string };
}
const platPw = (secret: string, alias: string) => sign(secret, "plat|" + alias);
async function newPlatformAccount(secret: string) {
  const alias = `${crypto.randomUUID()}@${ALIAS_DOMAIN}`;
  const s = await platform("signup", { email: alias, password: await platPw(secret, alias) });
  return { alias, ...s };
}

// The module's system account owns every row. Its session is kept while the function stays warm.
let sysCache: { token: string; at: number } | null = null;
async function systemToken(secret: string, fresh = false) {
  if (!fresh && sysCache && Date.now() - sysCache.at < 30 * 60_000) return sysCache.token;
  const alias = `system@${ALIAS_DOMAIN}`;
  const pw = await platPw(secret, alias);
  let s;
  try {
    s = await platform("login", { email: alias, password: pw });
  } catch {
    s = await platform("signup", { email: alias, password: pw });
  }
  sysCache = { token: s.token, at: Date.now() };
  return s.token;
}
async function systemDb(secret: string): Promise<Db> {
  const token = await systemToken(secret);
  const db = makeDb(`Bearer ${token}`);
  return async (...args) => {
    try {
      return await db(...args);
    } catch (e: any) {
      if (e?.status !== 401) throw e;
      return makeDb(`Bearer ${await systemToken(secret, true)}`)(...args);
    }
  };
}

/** Every row of a table (paged), for small master tables. */
export async function all(db: Db, table: string, query = "") {
  const out: Row[] = [];
  const sep = query ? "&" : "?";
  for (let offset = 0; offset < 100_000; offset += 1000) {
    const page = (await db("GET", table, `${query}${sep}limit=1000&offset=${offset}`)) as Row[];
    out.push(...page);
    if (page.length < 1000) break;
  }
  return out;
}

// ---- people, roles, settings ----
interface Acc { id: string; uid: string; ek: string; ec: string; ph: string; salt: string; alias: string }
interface World {
  roles: Map<string, RoleDef>;
  rawRoles: Map<string, Row>;
  profiles: Map<string, Me>;
  rawProfiles: Map<string, Row>;
  accounts: Map<string, Acc>;
  rawAccounts: Row[];
  settings: Record<string, string>;
  rawSettings: Map<string, Row>;
}

async function loadWorld(db: Db, secret: string): Promise<World> {
  const [r, p, s, a] = await Promise.all([all(db, "roles"), all(db, "profiles"), all(db, "settings"), all(db, "accounts")]);
  const w: World = { roles: new Map(), rawRoles: new Map(), profiles: new Map(), rawProfiles: new Map(), accounts: new Map(), rawAccounts: a, settings: {}, rawSettings: new Map() };
  for (const row of r) {
    w.rawRoles.set(row.key, row);
    if (same(row.sig, await sign(secret, roleMsg(row.key, row.name, row.permissions)))) {
      try {
        w.roles.set(row.key, { key: row.key, name: row.name, permissions: JSON.parse(row.permissions) });
      } catch {}
    }
  }
  for (const row of p) {
    w.rawProfiles.set(row.uid, row);
    if (same(row.sig, await sign(secret, profileMsg(row.uid, row.role, row.name)))) w.profiles.set(row.uid, { uid: row.uid, name: row.name, role: row.role });
  }
  for (const row of s) {
    w.rawSettings.set(row.key, row);
    if (same(row.sig, await sign(secret, settingMsg(row.key, row.value)))) w.settings[row.key] = row.value;
  }
  for (const row of a) if (same(row.sig, await sign(secret, accMsg(row)))) w.accounts.set(row.uid, row as Acc);
  return w;
}

async function putRole(db: Db, secret: string, w: World, key: string, name: string, perms: string[]) {
  const permissions = JSON.stringify(perms);
  const row = { key, name, permissions, sig: await sign(secret, roleMsg(key, name, permissions)) };
  const ex = w.rawRoles.get(key);
  if (ex) await db("PATCH", "roles", `?id=eq.${q(ex.id)}`, row);
  else w.rawRoles.set(key, (await db("POST", "roles", "", row))[0] ?? row);
  w.roles.set(key, { key, name, permissions: perms });
}
async function putProfile(db: Db, secret: string, w: World, uid: string, name: string, role: string) {
  const row = { uid, name, role, sig: await sign(secret, profileMsg(uid, role, name)) };
  const ex = w.rawProfiles.get(uid);
  if (ex) await db("PATCH", "profiles", `?id=eq.${q(ex.id)}`, row);
  else w.rawProfiles.set(uid, (await db("POST", "profiles", "", row))[0] ?? row);
  w.profiles.set(uid, { uid, name, role });
}
async function putSetting(db: Db, secret: string, w: World, key: string, value: string) {
  const row = { key, value, sig: await sign(secret, settingMsg(key, value)) };
  const ex = w.rawSettings.get(key);
  if (ex) await db("PATCH", "settings", `?id=eq.${q(ex.id)}`, row);
  else w.rawSettings.set(key, (await db("POST", "settings", "", row))[0] ?? row);
  w.settings[key] = value;
}
async function createAccount(db: Db, secret: string, w: World, a: { uid: string; alias: string; email: string; password: string; name: string; role: string }) {
  const salt = crypto.randomUUID();
  const row: Row = { uid: a.uid, alias: a.alias, salt, ek: await emailKey(secret, a.email), ec: await encrypt(secret, a.email), ph: await hashPw(secret, salt, a.password) };
  row.sig = await sign(secret, accMsg(row));
  const saved = (await db("POST", "accounts", "", row))[0] ?? row;
  w.accounts.set(a.uid, saved as Acc);
  await putProfile(db, secret, w, a.uid, a.name, a.role);
}
async function patchAccount(db: Db, secret: string, acc: Acc, patch: { email?: string; password?: string }) {
  const row: Row = { uid: acc.uid, alias: acc.alias, salt: acc.salt, ek: acc.ek, ec: acc.ec, ph: acc.ph };
  if (patch.email) {
    row.ek = await emailKey(secret, patch.email);
    row.ec = await encrypt(secret, patch.email);
  }
  if (patch.password) {
    row.salt = crypto.randomUUID();
    row.ph = await hashPw(secret, row.salt, patch.password);
  }
  row.sig = await sign(secret, accMsg(row));
  await db("PATCH", "accounts", `?id=eq.${q(acc.id)}`, row);
}

async function writeAudit(db: Db, secret: string, me: Me, action: string, ref: string, detail?: unknown) {
  const row: Row = {
    at: new Date().toISOString(),
    uid: me.uid,
    who: me.name,
    action: action.slice(0, 60),
    ref: String(ref ?? "").slice(0, 120),
    detail: detail === undefined ? "" : JSON.stringify(detail).slice(0, 4000),
  };
  row.sig = await sign(secret, auditMsg(row));
  await db("POST", "audit_log", "", row);
}

// ---- the handler ----
export function serve(def: ModuleDef) {
  const ALL = [...def.perms, ...ADMIN_PERMS];
  const ALL_KEYS = ALL.map((p) => p.key);
  const ADMIN_EMAIL = () => (process.env.ADMIN_EMAIL ?? "admin@example.com").trim().toLowerCase();

  const permsFor = (w: World, role: string) => (role === "admin" ? ALL_KEYS : (w.roles.get(role)?.permissions ?? []).filter((p) => ALL_KEYS.includes(p)));

  async function seed(db: Db, secret: string, w: World) {
    if (!w.roles.has("admin")) await putRole(db, secret, w, "admin", "Admin", ALL_KEYS).catch(() => {});
    for (const r of def.roles) if (!w.roles.has(r.key)) await putRole(db, secret, w, r.key, r.name, r.permissions).catch(() => {});
    for (const [k, v] of Object.entries(def.settings)) if (!(k in w.settings)) await putSetting(db, secret, w, k, v).catch(() => {});
  }

  const roleList = (w: World) =>
    [...w.roles.values()].map((r) => ({ key: r.key, name: r.name, system: r.key === "admin" || def.roles.some((d) => d.key === r.key), locked: r.key === "admin", permissions: permsFor(w, r.key) }));

  async function findAccount(db: Db, secret: string, email: string) {
    const ek = await emailKey(secret, email);
    for (const r of (await db("GET", "accounts", `?ek=eq.${q(ek)}`)) as Row[]) if (same(r.sig, await sign(secret, accMsg(r)))) return r as Acc;
    return null;
  }

  async function sessionFor(secret: string, acc: Acc) {
    return platform("login", { email: acc.alias, password: await platPw(secret, acc.alias) });
  }

  async function login(secret: string, body: Row) {
    const email = text(body.email).toLowerCase();
    const password = String(body.password ?? "");
    const bad = () => fail(401, "Wrong email or password.");
    if (!email || !password) throw bad();
    const db = await systemDb(secret);
    const acc = await findAccount(db, secret, email);
    if (!acc) {
      // First start: the Admin account is made from the ADMIN_EMAIL and ADMIN_INITIAL_PASSWORD secrets.
      const init = process.env.ADMIN_INITIAL_PASSWORD;
      const w = await loadWorld(db, secret);
      const anyAdmin = [...w.profiles.values()].some((p) => p.role === "admin");
      if (!anyAdmin && email === ADMIN_EMAIL() && init && same(password, init)) {
        await seed(db, secret, w);
        const p = await newPlatformAccount(secret);
        await createAccount(db, secret, w, { uid: p.user.id, alias: p.alias, email, password, name: "Admin", role: "admin" });
        return { token: p.token, user: p.user };
      }
      await wait(500);
      throw bad();
    }
    if (!same(await hashPw(secret, acc.salt, password), acc.ph)) {
      await wait(500);
      throw bad();
    }
    return sessionFor(secret, acc);
  }

  // Admin pass-through: the suite signs {email, name, aud, exp} with SUITE_SSO_KEY and opens the module with it.
  // Only the suite's admins get tokens. A person without an account here gets one as Admin (no password: they
  // can only come in through the suite until an Admin sets one).
  async function sso(secret: string, body: Row) {
    const key = process.env.SUITE_SSO_KEY;
    if (!key) throw fail(403, "Sign-in from the suite isn't set up for this module.");
    const token = String(body.token ?? "");
    const [payload, sig] = token.split(".");
    if (!payload || !sig || !same(sig, await sign(key, payload))) throw fail(401, "The suite sign-in link isn't valid.");
    let p: Row;
    try {
      p = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/")));
    } catch {
      throw fail(401, "The suite sign-in link isn't valid.");
    }
    if (p.aud !== def.id) throw fail(401, "This suite sign-in link is for another module.");
    const now = Date.now();
    if (typeof p.exp !== "number" || p.exp < now || p.exp > now + 5 * 60_000) throw fail(401, "The suite sign-in link has expired. Open the module again.");
    const email = text(p.email).toLowerCase();
    if (!EMAIL_RE.test(email)) throw fail(401, "The suite sign-in link isn't valid.");
    const db = await systemDb(secret);
    const acc = await findAccount(db, secret, email);
    const w = await loadWorld(db, secret);
    await seed(db, secret, w);
    const assignedRole = text(p.role) || "admin";
    if (assignedRole !== "admin" && !def.roles.some(r => r.key === assignedRole)) throw fail(403, "Invalid assigned role.");
    if (acc) {
      const profile = w.profiles.get(acc.uid);
      if (profile?.role !== assignedRole) await putProfile(db, secret, w, acc.uid, profile?.name || text(p.name, 60) || email, assignedRole);
      return sessionFor(secret, acc);
    }
    const pl = await newPlatformAccount(secret);
    const pw = crypto.randomUUID() + crypto.randomUUID();
    const name = text(p.name, 60) || email.split("@")[0];
    await createAccount(db, secret, w, { uid: pl.user.id, alias: pl.alias, email, password: pw, name, role: assignedRole });
    await writeAudit(db, secret, { uid: pl.user.id, name, role: assignedRole }, "auth.sso.created", email);
    return { token: pl.token, user: pl.user };
  }

  async function handle(action: string, body: Row, user: { id: string }, secret: string) {
    const db = await systemDb(secret);
    const w = await loadWorld(db, secret);
    await seed(db, secret, w);
    const me = w.profiles.get(user.id);
    if (!me) throw fail(403, "This account hasn't been added by an Admin.");
    const isAdmin = me.role === "admin";
    const perms = permsFor(w, me.role);
    const can = (p: string) => perms.includes(p);
    const need = (p: string) => {
      if (!can(p)) throw fail(403, "Your role doesn't have permission for this.");
    };
    const settings = { ...def.settings, ...w.settings };
    const audit = (a: string, ref: string, detail?: unknown) => writeAudit(db, secret, me, a, ref, detail);
    const adminCount = () => [...w.profiles.values()].filter((p) => p.role === "admin").length;
    const emailOf = async (uid: string) => {
      const a = w.accounts.get(uid);
      if (!a) return "";
      try {
        return await decrypt(secret, a.ec);
      } catch {
        return "";
      }
    };

    switch (action) {
      case "bootstrap":
        return {
          module: def.id,
          me: { ...me, roleName: w.roles.get(me.role)?.name ?? me.role, perms, email: await emailOf(me.uid) },
          settings,
          roles: roleList(w),
          perms: ALL,
          now: Date.now(),
        };

      case "users.list": {
        need("admin.users");
        const list = [];
        for (const p of [...w.profiles.values()].sort((a, b) => a.name.localeCompare(b.name))) list.push({ ...p, email: await emailOf(p.uid), hasLogin: w.accounts.has(p.uid) });
        return { users: list };
      }

      case "users.create": {
        need("admin.users");
        const email = text(body.email).toLowerCase();
        const password = String(body.password ?? "");
        const role = String(body.role ?? "");
        const name = text(body.name, 60) || email.split("@")[0];
        if (!EMAIL_RE.test(email)) throw fail(400, "Enter a valid email address.");
        if (password.length < 8) throw fail(400, "The password needs at least 8 characters.");
        if (!w.roles.has(role)) throw fail(400, "That role doesn't exist.");
        if (role === "admin" && !isAdmin) throw fail(403, "Only an Admin can add another Admin.");
        const ek = await emailKey(secret, email);
        if ([...w.accounts.values()].some((a) => a.ek === ek)) throw fail(400, "Someone with this email already exists.");
        const p = await newPlatformAccount(secret);
        await createAccount(db, secret, w, { uid: p.user.id, alias: p.alias, email, password, name, role });
        await audit("users.create", email, { name, role });
        return { ok: true, uid: p.user.id };
      }

      case "users.update": {
        need("admin.users");
        const uid = String(body.uid);
        const target = w.profiles.get(uid);
        if (!target) throw fail(404, "Person not found.");
        const acc = w.accounts.get(uid);
        if (target.role === "admin" && !isAdmin) throw fail(403, "Only an Admin can edit an Admin.");
        const name = body.name !== undefined ? text(body.name, 60) || target.name : target.name;
        const role = body.role !== undefined ? String(body.role) : target.role;
        if (!w.roles.has(role)) throw fail(400, "That role doesn't exist.");
        if (role !== target.role) {
          if ((role === "admin" || target.role === "admin") && !isAdmin) throw fail(403, "Only an Admin can grant or remove the Admin role.");
          if (target.role === "admin" && adminCount() <= 1) throw fail(400, "There must be at least one Admin.");
        }
        const patch: { email?: string; password?: string } = {};
        if (text(body.email)) {
          const email = text(body.email).toLowerCase();
          if (!EMAIL_RE.test(email)) throw fail(400, "Enter a valid email address.");
          const ek = await emailKey(secret, email);
          if (!acc || acc.ek !== ek) {
            if ([...w.accounts.values()].some((a) => a.ek === ek)) throw fail(400, "Someone with this email already exists.");
            patch.email = email;
          }
        }
        if (String(body.password ?? "") !== "") {
          if (!isAdmin) throw fail(403, "Only an Admin can change passwords.");
          if (String(body.password).length < 8) throw fail(400, "The password needs at least 8 characters.");
          patch.password = String(body.password);
        }
        if ((patch.email || patch.password) && !acc) throw fail(400, "This person has no login to edit. Remove them and add them again.");
        if (acc && (patch.email || patch.password)) await patchAccount(db, secret, acc, patch);
        if (name !== target.name || role !== target.role) await putProfile(db, secret, w, uid, name, role);
        await audit("users.update", uid, { name, role, email: !!patch.email, password: !!patch.password });
        return { ok: true };
      }

      case "users.remove": {
        need("admin.users");
        const uid = String(body.uid);
        const target = w.profiles.get(uid) ?? (w.rawProfiles.has(uid) ? { uid, name: "", role: "" } : undefined);
        if (!target) throw fail(404, "Person not found.");
        if (uid === me.uid) throw fail(400, "You can't remove yourself.");
        if (target.role === "admin" && !isAdmin) throw fail(403, "Only an Admin can remove an Admin.");
        if (target.role === "admin" && adminCount() <= 1) throw fail(400, "There must be at least one Admin.");
        for (const a of w.rawAccounts.filter((x) => x.uid === uid)) await db("DELETE", "accounts", `?id=eq.${q(a.id)}`);
        const p = w.rawProfiles.get(uid);
        if (p) await db("DELETE", "profiles", `?id=eq.${q(p.id)}`);
        await audit("users.remove", uid, { name: target.name });
        return { ok: true };
      }

      case "roles.save": {
        need("admin.roles");
        const name = text(body.name, 40);
        if (!name) throw fail(400, "Give the role a name.");
        let key = String(body.key ?? "");
        if (!key) {
          key = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "role";
          while (w.roles.has(key) || w.rawRoles.has(key)) key += "-2";
        }
        if (key === "admin") throw fail(400, "The Admin role always has every permission and can't be edited.");
        const list = (Array.isArray(body.permissions) ? body.permissions : []).filter((p: string) => ALL_KEYS.includes(p));
        await putRole(db, secret, w, key, name, list);
        await audit("roles.save", key, { name, permissions: list });
        return { ok: true, key };
      }

      case "roles.delete": {
        need("admin.roles");
        const key = String(body.key);
        if (key === "admin" || def.roles.some((d) => d.key === key)) throw fail(400, "Built-in roles can't be deleted.");
        const users = [...w.profiles.values()].filter((p) => p.role === key).length;
        if (users) throw fail(400, `${users} ${users === 1 ? "person still has" : "people still have"} this role. Move them first.`);
        const ex = w.rawRoles.get(key);
        if (ex) await db("DELETE", "roles", `?id=eq.${q(ex.id)}`);
        await audit("roles.delete", key);
        return { ok: true };
      }

      case "settings.save": {
        need("admin.settings");
        const v = (body.values ?? {}) as Row;
        const writes: [string, string][] = [];
        for (const k of Object.keys(v)) {
          if (!(k in def.settings)) continue;
          writes.push([k, def.setting ? def.setting(k, v[k]) : text(v[k], 2000)]);
        }
        const changed = writes.filter(([k, val]) => w.settings[k] !== val);
        for (const [k, val] of changed) await putSetting(db, secret, w, k, val);
        if (changed.length) await audit("settings.save", changed.map(([k]) => k).join(","), Object.fromEntries(changed));
        return { ok: true, saved: changed.length, settings: { ...def.settings, ...w.settings } };
      }

      case "audit.list": {
        need("admin.audit");
        const limit = Math.min(500, Math.max(1, Number(body.limit) || 200));
        const rows = (await db("GET", "audit_log", `?order=at.desc&limit=${limit}`)) as Row[];
        const out = [];
        for (const r of rows) out.push({ at: r.at, who: r.who, action: r.action, ref: r.ref, detail: r.detail, ok: same(r.sig, await sign(secret, auditMsg(r))) });
        return { entries: out };
      }
    }

    const fn = def.actions[action];
    if (!fn) throw fail(400, `Unknown action: ${action}`);
    return fn({ db, me, perms, isAdmin, settings, can, need, audit }, body);
  }

  return async function (req: Request, ctx: { user: { id: string; email: string } | null }) {
    try {
      captureCaller(req);
      const secret = process.env.ROLE_SIGNING_KEY;
      if (!secret) throw fail(500, "ROLE_SIGNING_KEY is not set yet. Add it under Cloud → Secrets.");
      const url = new URL(req.url);
      const apiKey = req.headers.get("x-api-key") ?? "";

      // Machine calls: other modules (read API) and the suite (EC2). Keyed, read-only.
      if (req.method === "GET" && apiKey) {
        const action = url.searchParams.get("action") ?? "";
        const sys = async (): Promise<SysCtx> => {
          const db = await systemDb(secret);
          const w = await loadWorld(db, secret);
          return { db, settings: { ...def.settings, ...w.settings } };
        };
        if (action === "ec2") {
          const k = process.env.EC2_API_KEY ?? "";
          if (!k || !same(apiKey, k)) throw fail(401, "Wrong key.");
          if (!def.ec2) throw fail(404, "This module has no EC2 summary.");
          return json(await def.ec2(await sys()));
        }
        if (action === "read") {
          const k = process.env.READ_API_KEY ?? "";
          if (!k || !same(apiKey, k)) throw fail(401, "Wrong key.");
          const v = url.searchParams.get("v") ?? "1";
          if (v !== "1") throw fail(400, `Read API version ${v} isn't supported. Use v=1.`);
          const name = url.searchParams.get("name") ?? "";
          const fn = def.read?.[name];
          if (!fn) throw fail(404, `Nothing called ${name} can be read from ${def.id}.`);
          return json({ v: 1, module: def.id, name, data: await fn(await sys(), url.searchParams) });
        }
        throw fail(400, "Unknown request.");
      }

      const body: Row = req.method === "GET" ? { action: "bootstrap" } : await req.json().catch(() => ({}));
      const action = String(body.action ?? "bootstrap");
      if (action === "auth.login") return json(await login(secret, body));
      if (action === "auth.sso") return json(await sso(secret, body));
      if (action === "cron") {
        if (!def.cron) return json({ skipped: "nothing scheduled" });
        const db = await systemDb(secret);
        const w = await loadWorld(db, secret);
        return json(await def.cron({ db, settings: { ...def.settings, ...w.settings } }));
      }
      if (!ctx.user) throw fail(401, "Sign in first.");
      return json(await handle(action, body, ctx.user, secret));
    } catch (e: any) {
      return json({ error: e?.message ?? "Something went wrong." }, e?.status ?? 400);
    }
  };
}

/** Read another module's API (v1). Set <PREFIX>_URL (its api function URL), <PREFIX>_ANON_KEY and <PREFIX>_READ_KEY. */
export async function readModule<T = unknown>(prefix: string, name: string, params: Record<string, string> = {}): Promise<T | null> {
  const url = process.env[`${prefix}_URL`];
  const key = process.env[`${prefix}_READ_KEY`];
  if (!url || !key) return null;
  const u = new URL(await reachable(url));
  u.searchParams.set("action", "read");
  u.searchParams.set("v", "1");
  u.searchParams.set("name", name);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  const r = await fetch(u, { headers: { "x-api-key": key, apikey: process.env[`${prefix}_ANON_KEY`] ?? "" }, signal: AbortSignal.timeout(8000) });
  const d: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d?.error ?? `${prefix} read failed (${r.status})`);
  return d.data as T;
}
