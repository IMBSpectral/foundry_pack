// Server side of accounts, roles, settings, hourly entries and escalation.
// Roles, role assignments, settings and accounts are stored with an HMAC signature made with ROLE_SIGNING_KEY,
// which only this function knows. A row edited directly in the database has no valid signature and is ignored.
// Accounts: the email is stored encrypted (AES-GCM) and the password only as a peppered PBKDF2 hash.
// The platform sign-in account behind each user has a random alias and a server-derived password nobody knows,
// so the only way to get a session is auth.login below, which checks the password stored here.
import { ALL_PERMS, DEFAULT_ROLES, DEFAULT_SETTINGS, SETTING_KEYS } from "./_shared/perms.ts";
import { addDays, clampSplit, escalationLevel, lunchFor, parseLunchDays, parseShiftAssign, productionDate, shiftOfSlot, slotEndMs, slotLabel, slotStartMs } from "./_shared/shifts.ts";
import { sendEmail, sendWhatsApp } from "./_shared/notify.ts";
import { breakdownSubs } from "./_shared/breakdown.ts";
import { parseSplit, rebuildPartMoulds } from "./_shared/partmoulds.ts";
import { cavitiesByPart, mergeParts, patternLayouts, productParts, reachable, type LinkState } from "./_shared/linked.ts";
import { buildMouldEc2, checkRange, datesInRange, isDate, mouldsByDayPair, mouldsByDayPart, mouldsByHour } from "./_shared/summary.ts";
import { cleanCavity, cleanPairCode, hourPair, pairMap, pairProblem, partKey, resolvePairing, toLocalPair, type Pairing } from "./_shared/pairing.ts";

type Row = Record<string, any>;
type Db = (method: string, table: string, query?: string, body?: unknown) => Promise<any>;

// The first sign-in with this email and the ADMIN_INITIAL_PASSWORD secret creates the Admin account.
// Set ADMIN_EMAIL per client as a server secret.
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL ?? "admin@example.com").toLowerCase();
const ALIAS_DOMAIN = "accounts.example.com";
const LEVEL_TEXT = ["", "operator reminder", "manager alert", "admin alert"];

const fail = (status: number, message: string) => Object.assign(new Error(message), { status });
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
const enc = new TextEncoder();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const hex = (u: Uint8Array) => Array.from(u).map((b) => b.toString(16).padStart(2, "0")).join("");
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Part pairing (functions/_shared/pairing.ts): this app's parts and Product & Engineering's, this app's own
 * pairing list (part_pairs), and Pattern & Tooling's approved layouts when linked. If Pattern & Tooling is linked
 * but doesn't answer, only the local list is used and `pattern.error` says why.
 */
async function loadPairing(db: Db): Promise<{ pairing: Pairing; pattern: LinkState; known: Set<string> }> {
  const [local, own, product, pattern] = await Promise.all([
    db("GET", "parts", "?limit=2000").catch(() => []) as Promise<Row[]>,
    db("GET", "part_pairs", "?limit=2000").catch(() => []) as Promise<Row[]>,
    productParts(),
    patternLayouts(),
  ]);
  const known = [...(Array.isArray(local) ? local : []), ...product.parts].map((r) => ({ part_no: String(r.part_no ?? ""), part_name: String(r.part_name ?? ""), customer: String(r.customer ?? "") }));
  const layouts = pattern.state.linked && !pattern.state.error ? pattern.layouts : null;
  return { pairing: resolvePairing(known, (Array.isArray(own) ? own : []).map(toLocalPair), layouts), pattern: pattern.state, known: new Set(known.map((k) => partKey(k.part_no))) };
}

async function sign(secret: string, msg: string) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(msg))));
}
async function aesKey(secret: string) {
  const h = await crypto.subtle.digest("SHA-256", enc.encode(secret + "|enc"));
  return crypto.subtle.importKey("raw", h, "AES-GCM", false, ["encrypt", "decrypt"]);
}
async function encrypt(secret: string, text: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(secret), enc.encode(text)));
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

const roleMsg = (key: string, name: string, perms: string) => `roles|${key}|${name}|${perms}`;
const profileMsg = (uid: string, role: string, name: string) => `profiles|${uid}|${role}|${name}`;
const settingMsg = (key: string, value: string) => `settings|${key}|${value}`;
const accMsg = (a: Row) => `accounts|${a.uid}|${a.ek}|${a.ec}|${a.ph}|${a.salt}|${a.alias}`;
const emailKey = (secret: string, email: string) => sign(secret, "email|" + email);

// Headers of the browser request, passed on so the platform picks the same database (live or test) as the site the user is on.
let callerHeaders: Record<string, string> = {};
function captureCaller(req: Request) {
  const h: Record<string, string> = {};
  for (const k of ["origin", "referer", "host", "x-forwarded-host"]) {
    const v = req.headers.get(k);
    if (v) h[k === "host" || k === "x-forwarded-host" ? "x-forwarded-host" : k] = v;
  }
  callerHeaders = h;
}

// Servers have a public FORGE_CLOUD_URL, which is used as is; only a PC test setup's localhost is rewritten.
let basePromise: Promise<string> | null = null;
const cloudBase = () => (basePromise ??= reachable(process.env.FORGE_CLOUD_URL ?? ""));

function makeDb(auth: string): Db {
  const anon = process.env.FORGE_ANON_KEY ?? "";
  return async (method, table, query = "", body) => {
    const r = await fetch(`${await cloudBase()}/rest/${table}${query}`, {
      method,
      headers: { ...callerHeaders, apikey: anon, "content-type": "application/json", ...(auth ? { authorization: auth } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await r.text();
    let data: any = text;
    try {
      data = JSON.parse(text);
    } catch {}
    if (!r.ok) throw new Error(data?.error ?? `Database error ${r.status}`);
    return data;
  };
}

// ---- platform sign-in accounts (never shown to anyone) ----
async function platform(path: string, body: unknown) {
  const r = await fetch(`${await cloudBase()}/auth/${path}`, {
    method: "POST",
    headers: { apikey: process.env.FORGE_ANON_KEY ?? "", "content-type": "application/json" },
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
// A service session used to look accounts up before anyone has signed in, and by the scheduled escalation.
async function systemDb(secret: string) {
  const alias = `system@${ALIAS_DOMAIN}`;
  const pw = await platPw(secret, alias);
  let s;
  try {
    s = await platform("login", { email: alias, password: pw });
  } catch {
    s = await platform("signup", { email: alias, password: pw });
  }
  const auth = `Bearer ${s.token}`;
  return { db: makeDb(auth), auth };
}

interface Acc { id: string; uid: string; ek: string; ec: string; ph: string; salt: string; alias: string }
interface World {
  roles: Map<string, { key: string; name: string; permissions: string[] }>;
  rawRoles: Map<string, Row>;
  profiles: Map<string, { uid: string; name: string; role: string }>;
  rawProfiles: Map<string, Row>;
  accounts: Map<string, Acc>;
  rawAccounts: Row[];
  settings: Record<string, string>;
  rawSettings: Map<string, Row>;
}

async function loadWorld(db: Db, secret: string): Promise<World> {
  const [r, p, s, a] = await Promise.all([
    db("GET", "roles", "?limit=1000"),
    db("GET", "profiles", "?limit=5000"),
    db("GET", "settings", "?limit=500"),
    db("GET", "accounts", "?limit=5000"),
  ]);
  const w: World = { roles: new Map(), rawRoles: new Map(), profiles: new Map(), rawProfiles: new Map(), accounts: new Map(), rawAccounts: a as Row[], settings: {}, rawSettings: new Map() };
  for (const row of r as Row[]) {
    w.rawRoles.set(row.key, row);
    if (row.sig === (await sign(secret, roleMsg(row.key, row.name, row.permissions)))) {
      try {
        w.roles.set(row.key, { key: row.key, name: row.name, permissions: JSON.parse(row.permissions) });
      } catch {}
    }
  }
  for (const row of p as Row[]) {
    w.rawProfiles.set(row.uid, row);
    if (row.sig === (await sign(secret, profileMsg(row.uid, row.role, row.name)))) w.profiles.set(row.uid, { uid: row.uid, name: row.name, role: row.role });
  }
  for (const row of s as Row[]) {
    w.rawSettings.set(row.key, row);
    if (row.sig === (await sign(secret, settingMsg(row.key, row.value)))) w.settings[row.key] = row.value;
  }
  for (const row of a as Row[]) {
    if (row.sig === (await sign(secret, accMsg(row)))) w.accounts.set(row.uid, row as Acc);
  }
  return w;
}

async function putRole(db: Db, secret: string, w: World, key: string, name: string, perms: string[]) {
  const permissions = JSON.stringify(perms);
  const row = { key, name, permissions, sig: await sign(secret, roleMsg(key, name, permissions)) };
  const ex = w.rawRoles.get(key);
  if (ex) await db("PATCH", "roles", `?id=eq.${ex.id}`, row);
  else await db("POST", "roles", "", row);
  w.roles.set(key, { key, name, permissions: perms });
}

async function putProfile(db: Db, secret: string, w: World, uid: string, name: string, role: string) {
  const row = { uid, name, role, sig: await sign(secret, profileMsg(uid, role, name)) };
  const ex = w.rawProfiles.get(uid);
  if (ex) await db("PATCH", "profiles", `?id=eq.${ex.id}`, row);
  else await db("POST", "profiles", "", row);
  w.profiles.set(uid, { uid, name, role });
}

async function putSetting(db: Db, secret: string, w: World, key: string, value: string) {
  const row = { key, value, sig: await sign(secret, settingMsg(key, value)) };
  const ex = w.rawSettings.get(key);
  if (ex) await db("PATCH", "settings", `?id=eq.${ex.id}`, row);
  else await db("POST", "settings", "", row);
  w.settings[key] = value;
}

async function createAccount(db: Db, secret: string, w: World, a: { uid: string; alias: string; email: string; password: string; name: string; role: string }) {
  const salt = crypto.randomUUID();
  const row: Row = { uid: a.uid, alias: a.alias, salt, ek: await emailKey(secret, a.email), ec: await encrypt(secret, a.email), ph: await hashPw(secret, salt, a.password) };
  row.sig = await sign(secret, accMsg(row));
  await db("POST", "accounts", "", row);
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
  await db("PATCH", "accounts", `?id=eq.${acc.id}`, row);
}

async function seed(db: Db, secret: string, w: World) {
  for (const r of DEFAULT_ROLES) {
    if (!w.roles.has(r.key)) await putRole(db, secret, w, r.key, r.name, r.permissions).catch(() => {});
  }
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    if (!(k in w.settings)) await putSetting(db, secret, w, k, k === "go_live" ? String(Date.now()) : v).catch(() => {});
  }
}

const permsFor = (w: World, role: string): string[] =>
  role === "admin" ? ALL_PERMS : (w.roles.get(role)?.permissions ?? []).filter((p) => ALL_PERMS.includes(p));

const num = (s: Record<string, string>, k: string) => Number(s[k] ?? DEFAULT_SETTINGS[k]);
const cleanSlots = (a: unknown): number[] =>
  [...new Set((Array.isArray(a) ? a : []).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < 24))].sort((x, y) => x - y);
// Lunch hours for a date: the day's own choice (set from Hourly entry) or the default list from Admin.
const lunchOf = (s: Record<string, string>, date?: string): number[] => {
  let d: number[] = [];
  try {
    d = cleanSlots(JSON.parse(s.lunch ?? "[]"));
  } catch {}
  return lunchFor(d, parseLunchDays(s.lunch_days), date);
};

function roleList(w: World) {
  return [...w.roles.values()].map((r) => ({
    key: r.key,
    name: r.name,
    system: DEFAULT_ROLES.some((d) => d.key === r.key),
    locked: r.key === "admin",
    permissions: permsFor(w, r.key),
  }));
}

// Creates the alert rows that are due and sends ONE email / WhatsApp message listing the newly missed hours.
// Each alert row exists once (unique index), so a message is only sent the first time an hour reaches a level.
async function runEscalation(db: Db, auth: string, settings: Record<string, string>) {
  const now = Date.now();
  const off = num(settings, "tz");
  const goLive = Number(settings.go_live) || now;
  const gaps: [number, number, number] = [num(settings, "esc1"), num(settings, "esc2"), num(settings, "esc3")];
  const entries = (await db("GET", "hourly_entries", "?limit=2000")) as Row[];
  const alerts = (await db("GET", "alerts", "?limit=3000")) as Row[];
  const entered = new Set(entries.map((e) => `${e.date}:${e.slot}`));
  const offDates = new Set(((await db("GET", "week_offs", "?limit=500").catch(() => [])) as Row[]).map((r) => String(r.date)));
  const have = new Set(alerts.map((a) => `${a.date}:${a.slot}:${a.level}`));
  const today = productionDate(now, off);
  const fresh = new Map<string, { date: string; slot: number; level: number; over: number }>();
  let created = 0;
  for (const date of [addDays(today, -1), today]) {
    for (let slot = 0; slot < 24; slot++) {
      const end = slotEndMs(date, slot, off);
      if (end > now || end <= goLive || offDates.has(date) || lunchOf(settings, date).includes(slot) || entered.has(`${date}:${slot}`)) continue;
      const lvl = escalationLevel(now, end, gaps);
      for (let level = 1; level <= lvl; level++) {
        if (have.has(`${date}:${slot}:${level}`)) continue;
        try {
          await db("POST", "alerts", "", { date, slot, level, raised_at: new Date(now).toISOString() });
          created++;
          fresh.set(`${date}:${slot}`, { date, slot, level, over: Math.floor((now - end) / 60000) });
        } catch {}
      }
    }
  }
  const notified: string[] = [];
  const minLevel = 3; // email and WhatsApp go out at the admin alert only
  const out = [...fresh.values()].filter((f) => f.level >= minLevel);
  if (out.length) {
    const lines = out.map((f) => `- ${slotLabel(f.slot)} on ${f.date}: no entry ${f.over} min after the hour closed (${LEVEL_TEXT[f.level]})`);
    const subject = out.length === 1 ? `Missed hourly entry: ${slotLabel(out[0].slot)} on ${out[0].date}` : `${out.length} missed hourly entries`;
    const text = `Production data is missing:\n${lines.join("\n")}\n\nThe supervisor has not entered the moulds for these hours. Please follow up.`;
    const to = (settings.admin_email ?? "").trim();
    if (to) notified.push(await sendEmail(auth, to, subject, text));
    const wa = (settings.whatsapp_to ?? "").trim();
    if (wa) notified.push(await sendWhatsApp(wa, `${subject}\n${lines.join("\n")}`));
  }
  return { created, notified };
}

// ---- sign-in (no session needed) ----
async function login(secret: string, body: Row) {
  const email = String(body.email ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");
  const bad = () => fail(401, "Wrong email or password.");
  if (!email || !password) throw bad();
  const { db } = await systemDb(secret);
  const ek = await emailKey(secret, email);
  const rows = (await db("GET", "accounts", `?ek=eq.${ek}`)) as Row[];
  let acc: Row | undefined;
  for (const r of rows) {
    if (r.sig === (await sign(secret, accMsg(r)))) acc = r;
  }
  if (!acc) {
    // First start: the Admin account is created from the ADMIN_INITIAL_PASSWORD secret.
    const init = process.env.ADMIN_INITIAL_PASSWORD;
    if (email === ADMIN_EMAIL && init && password === init) {
      const p = await newPlatformAccount(secret);
      const adb = makeDb(`Bearer ${p.token}`);
      const w = await loadWorld(adb, secret);
      await seed(adb, secret, w);
      await createAccount(adb, secret, w, { uid: p.user.id, alias: p.alias, email, password, name: "Admin", role: "admin" });
      return { token: p.token, user: p.user };
    }
    await wait(500);
    throw bad();
  }
  if ((await hashPw(secret, acc.salt, password)) !== acc.ph) {
    await wait(500);
    throw bad();
  }
  return platform("login", { email: acc.alias, password: await platPw(secret, acc.alias) });
}

/**
 * Admin pass-through from the suite: the suite opens this app with #sso=<token>, signed with SUITE_SSO_KEY
 * (same format as the kit's auth.sso: base64url JSON {email, name, aud, exp} + "." + hex HMAC-SHA256).
 * A suite admin with no account here gets an Admin account on first use.
 */
async function sso(secret: string, body: Row) {
  const key = process.env.SUITE_SSO_KEY;
  if (!key) throw fail(403, "Sign-in from the suite isn't set up for this app.");
  const bad = () => fail(401, "The suite sign-in link isn't valid.");
  const [payload, sig] = String(body.token ?? "").split(".");
  if (!payload || !sig || sig !== (await sign(key, payload))) throw bad();
  let p: Row;
  try {
    p = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/")));
  } catch {
    throw bad();
  }
  if (p.aud !== "mould-production") throw fail(401, "This suite sign-in link is for another app.");
  const now = Date.now();
  if (typeof p.exp !== "number" || p.exp < now || p.exp > now + 5 * 60_000) throw fail(401, "The suite sign-in link has expired. Open the app again from the suite.");
  const email = String(p.email ?? "").trim().toLowerCase();
  if (!EMAIL_RE.test(email)) throw bad();
  const { db } = await systemDb(secret);
  const assignedRole = String(p.role || "admin");
  if (!DEFAULT_ROLES.some(r => r.key === assignedRole)) throw fail(403, "Invalid assigned role.");
  const ek = await emailKey(secret, email);
  for (const r of (await db("GET", "accounts", `?ek=eq.${ek}`)) as Row[]) {
    if (r.sig === (await sign(secret, accMsg(r)))) { const w = await loadWorld(db, secret); await seed(db, secret, w); const profile = w.profiles.get(r.uid); if (profile?.role !== assignedRole) await putProfile(db, secret, w, r.uid, profile?.name || email, assignedRole); return platform("login", { email: r.alias, password: await platPw(secret, r.alias) }); }
  }
  const pl = await newPlatformAccount(secret);
  const adb = makeDb(`Bearer ${pl.token}`);
  const w = await loadWorld(adb, secret);
  await seed(adb, secret, w);
  const name = String(p.name ?? "").trim().slice(0, 60) || email.split("@")[0];
  await createAccount(adb, secret, w, { uid: pl.user.id, alias: pl.alias, email, password: crypto.randomUUID() + crypto.randomUUID(), name, role: assignedRole });
  return { token: pl.token, user: pl.user };
}

async function handle(action: string, body: Row, user: { id: string; email: string }, secret: string, db: Db, auth: string) {
  const w = await loadWorld(db, secret);
  await seed(db, secret, w);

  const me = w.profiles.get(user.id);
  if (!me) throw fail(403, "This account hasn't been added by an Admin.");
  const isAdmin = me.role === "admin";
  const perms = permsFor(w, me.role);
  const need = (p: string) => {
    if (!perms.includes(p)) throw fail(403, "Your role doesn't have permission for this.");
  };
  const settings = { ...DEFAULT_SETTINGS, ...w.settings };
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
        me: { uid: me.uid, name: me.name, role: me.role, roleName: w.roles.get(me.role)?.name ?? me.role, perms, email: await emailOf(me.uid) },
        settings,
        roles: roleList(w),
        now: Date.now(),
      };

    case "users.list": {
      need("admin.users");
      const list = [];
      for (const p of [...w.profiles.values()].sort((a, b) => a.name.localeCompare(b.name))) {
        list.push({ ...p, email: await emailOf(p.uid), hasLogin: w.accounts.has(p.uid) });
      }
      return { users: list };
    }

    case "users.create": {
      need("admin.users");
      const email = String(body.email ?? "").trim().toLowerCase();
      const password = String(body.password ?? "");
      const role = String(body.role ?? "operator");
      const name = String(body.name ?? "").trim().slice(0, 60) || email.split("@")[0];
      if (!EMAIL_RE.test(email)) throw fail(400, "Enter a valid email address.");
      if (password.length < 8) throw fail(400, "The password needs at least 8 characters.");
      if (!w.roles.has(role)) throw fail(400, "That role doesn't exist.");
      if (role === "admin" && !isAdmin) throw fail(403, "Only an Admin can add another Admin.");
      const ek = await emailKey(secret, email);
      if ([...w.accounts.values()].some((a) => a.ek === ek)) throw fail(400, "A user with this email already exists.");
      const p = await newPlatformAccount(secret);
      await createAccount(db, secret, w, { uid: p.user.id, alias: p.alias, email, password, name, role });
      return { ok: true, uid: p.user.id };
    }

    case "users.update": {
      need("admin.users");
      const uid = String(body.uid);
      const target = w.profiles.get(uid);
      if (!target) throw fail(404, "User not found.");
      const acc = w.accounts.get(uid);
      if (target.role === "admin" && !isAdmin) throw fail(403, "Only an Admin can edit an Admin.");
      const name = body.name !== undefined ? String(body.name).trim().slice(0, 60) || target.name : target.name;
      const role = body.role !== undefined ? String(body.role) : target.role;
      if (!w.roles.has(role)) throw fail(400, "That role doesn't exist.");
      if (role !== target.role) {
        if ((role === "admin" || target.role === "admin") && !isAdmin) throw fail(403, "Only an Admin can grant or remove the Admin role.");
        if (target.role === "admin" && adminCount() <= 1) throw fail(400, "There must be at least one Admin.");
      }
      const patch: { email?: string; password?: string } = {};
      if (body.email !== undefined && String(body.email).trim() !== "") {
        const email = String(body.email).trim().toLowerCase();
        if (!EMAIL_RE.test(email)) throw fail(400, "Enter a valid email address.");
        const ek = await emailKey(secret, email);
        if (!acc || acc.ek !== ek) {
          if ([...w.accounts.values()].some((a) => a.ek === ek)) throw fail(400, "A user with this email already exists.");
          patch.email = email;
        }
      }
      if (body.password !== undefined && String(body.password) !== "") {
        if (!isAdmin) throw fail(403, "Only an Admin can change passwords.");
        if (String(body.password).length < 8) throw fail(400, "The password needs at least 8 characters.");
        patch.password = String(body.password);
      }
      if ((patch.email || patch.password) && !acc) throw fail(400, "This user has no login to edit. Remove them and add them again.");
      if (acc && (patch.email || patch.password)) await patchAccount(db, secret, acc, patch);
      if (name !== target.name || role !== target.role) await putProfile(db, secret, w, uid, name, role);
      return { ok: true };
    }

    case "users.remove": {
      need("admin.users");
      const uid = String(body.uid);
      const target = w.profiles.get(uid) ?? (w.rawProfiles.has(uid) ? { uid, name: "", role: "" } : undefined);
      if (!target) throw fail(404, "User not found.");
      if (uid === me.uid) throw fail(400, "You can't remove yourself.");
      if (target.role === "admin" && !isAdmin) throw fail(403, "Only an Admin can remove an Admin.");
      if (target.role === "admin" && adminCount() <= 1) throw fail(400, "There must be at least one Admin.");
      for (const a of w.rawAccounts.filter((x) => x.uid === uid)) await db("DELETE", "accounts", `?id=eq.${a.id}`);
      const p = w.rawProfiles.get(uid);
      if (p) await db("DELETE", "profiles", `?id=eq.${p.id}`);
      return { ok: true };
    }

    case "users.setRole": {
      need("admin.users");
      const target = w.profiles.get(String(body.uid));
      const role = String(body.role);
      if (!target) throw fail(404, "User not found.");
      if (!w.roles.has(role)) throw fail(400, "That role doesn't exist.");
      if (role !== target.role) {
        if ((role === "admin" || target.role === "admin") && !isAdmin) throw fail(403, "Only an Admin can grant or remove the Admin role.");
        if (target.role === "admin" && adminCount() <= 1) throw fail(400, "There must be at least one Admin.");
      }
      await putProfile(db, secret, w, target.uid, target.name, role);
      return { ok: true };
    }

    case "roles.save": {
      need("admin.roles");
      const name = String(body.name ?? "").trim().slice(0, 40);
      if (!name) throw fail(400, "Give the role a name.");
      let key = String(body.key ?? "");
      if (!key) {
        key = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "role";
        while (w.roles.has(key) || w.rawRoles.has(key)) key += "-2";
      }
      if (key === "admin") throw fail(400, "The Admin role always has every permission and can't be edited.");
      const list = (Array.isArray(body.permissions) ? body.permissions : []).filter((p: string) => ALL_PERMS.includes(p));
      await putRole(db, secret, w, key, name, list);
      return { ok: true, key };
    }

    case "roles.delete": {
      need("admin.roles");
      const key = String(body.key);
      if (DEFAULT_ROLES.some((d) => d.key === key)) throw fail(400, "Built-in roles can't be deleted.");
      const users = [...w.profiles.values()].filter((p) => p.role === key).length;
      if (users) throw fail(400, `${users} user(s) still have this role. Move them first.`);
      const ex = w.rawRoles.get(key);
      if (ex) await db("DELETE", "roles", `?id=eq.${ex.id}`);
      return { ok: true };
    }

    case "settings.save": {
      need("admin.settings");
      const v = (body.values ?? {}) as Record<string, unknown>;
      // Validate everything first, then write all changed settings together.
      const writes: [string, string][] = [];
      const has = (k: string) => k in v && String(v[k] ?? "").trim() !== "";
      const int = (k: string, label: string, lo: number, hi: number) => {
        if (!has(k)) return;
        const n = Number(String(v[k]).trim());
        if (!Number.isInteger(n) || n < lo || n > hi) throw fail(400, `${label} must be a whole number from ${lo} to ${hi}.`);
        writes.push([k, String(n)]);
      };
      int("esc1", "Operator reminder", 0, 240);
      int("esc2", "Manager alert", 0, 240);
      int("esc3", "Admin alert", 0, 240);
      int("target", "Target boxes per hour", 1, 200);
      int("tz", "Plant time zone", -720, 840);
      int("max_moulds", "Max boxes per hour accepted", 1, 500);
      int("shift_split", "Shift A length (hours)", 1, 23);
      if ("admin_email" in v) {
        const e = String(v.admin_email ?? "").trim().toLowerCase();
        if (e && !EMAIL_RE.test(e)) throw fail(400, "Enter a valid escalation email address.");
        writes.push(["admin_email", e]);
      }
      if ("whatsapp_to" in v) {
        const p = String(v.whatsapp_to ?? "").replace(/[\s-]/g, "");
        if (p && !/^\+\d{8,15}$/.test(p)) throw fail(400, "WhatsApp number must include the country code, like +919876543210.");
        writes.push(["whatsapp_to", p]);
      }
      if ("lunch" in v) {
        const l = [...new Set((Array.isArray(v.lunch) ? v.lunch : []).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < 24))].sort((x, y) => x - y);
        writes.push(["lunch", JSON.stringify(l)]);
      }
      const changed = writes.filter(([k, val]) => w.settings[k] !== val);
      await Promise.all(changed.map(([k, val]) => putSetting(db, secret, w, k, val)));
      return { ok: true, saved: changed.length, settings: { ...DEFAULT_SETTINGS, ...w.settings } };
    }

    case "lunch.set": {
      // The supervisor moves lunch for one day (for example earlier after a breakdown). Working through a lunch hour is allowed too.
      need("entry.create");
      const date = String(body.date ?? "");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw fail(400, "Bad date.");
      const today = productionDate(Date.now(), num(settings, "tz"));
      if (!perms.includes("entry.edit") && date !== today) throw fail(403, "You can only change lunch for the current production day.");
      const slots = cleanSlots(body.slots);
      const days = parseLunchDays(settings.lunch_days);
      if (body.reset) delete days[date];
      else days[date] = slots;
      const keep = addDays(today, -45);
      for (const k of Object.keys(days)) if (k < keep) delete days[k];
      await putSetting(db, secret, w, "lunch_days", JSON.stringify(days));
      return { ok: true, settings: { ...DEFAULT_SETTINGS, ...w.settings } };
    }

    case "shifts.list": {
      if (!perms.includes("entry.create") && !perms.includes("entry.edit")) throw fail(403, "Your role doesn't have permission for this.");
      const assign = parseShiftAssign(settings.shift_assign);
      const users = [...w.profiles.values()]
        .filter((p) => permsFor(w, p.role).includes("entry.create"))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((p) => ({ uid: p.uid, name: p.name, role: p.role, roleName: w.roles.get(p.role)?.name ?? p.role, shift: assign[p.uid] ?? "" }));
      return { users };
    }

    case "shifts.set": {
      need("entry.edit");
      const uid = String(body.uid ?? "");
      const shift = String(body.shift ?? "");
      if (!w.profiles.has(uid)) throw fail(404, "User not found.");
      if (!["A", "B", ""].includes(shift)) throw fail(400, "Shift must be A or B.");
      const assign = parseShiftAssign(settings.shift_assign);
      for (const k of Object.keys(assign)) if (!w.profiles.has(k)) delete assign[k];
      if (shift) assign[uid] = shift as "A" | "B";
      else delete assign[uid];
      await putSetting(db, secret, w, "shift_assign", JSON.stringify(assign));
      return { ok: true };
    }

    case "parts.list": {
      const rows = (await db("GET", "parts", "?limit=2000")) as Row[];
      const local = rows.map((r) => ({ id: r.id, customer: r.customer ?? "", part_no: r.part_no ?? "", part_name: r.part_name ?? "", mould_no: r.mould_no ?? "", source: "local" }));
      // Linked to Product & Engineering: its approved parts are added (read-only) after the local ones.
      const product = await productParts();
      return { parts: mergeParts(local, product.parts), product: product.state };
    }

    case "patterns.cavities": {
      // Cavities per mould for each part, from Pattern & Tooling's approved layouts (for estimated pieces).
      const { state, layouts } = await patternLayouts();
      return { pattern: state, cavities: cavitiesByPart(layouts) };
    }

    case "parts.save": {
      need("admin.settings");
      const customer = String(body.customer ?? "").trim().slice(0, 80);
      const part_no = String(body.part_no ?? "").trim().slice(0, 60);
      const part_name = String(body.part_name ?? "").trim().slice(0, 100);
      const mould_no = String(body.mould_no ?? "").trim().slice(0, 40);
      if (!customer) throw fail(400, "Enter the customer.");
      if (!part_no) throw fail(400, "Enter the part number.");
      if (!part_name) throw fail(400, "Enter the part name.");
      const id = String(body.id ?? "");
      if (id.startsWith("product:")) throw fail(400, "This part comes from Product & Engineering. Change it there.");
      const all = (await db("GET", "parts", "?limit=2000")) as Row[];
      const same = (r: Row) => r.id !== id && r.customer === customer && r.part_no === part_no && r.part_name === part_name;
      if (all.some(same)) throw fail(400, "This part already exists for this customer.");
      if (id) await db("PATCH", "parts", `?id=eq.${id}`, { customer, part_no, part_name, mould_no });
      else await db("POST", "parts", "", { customer, part_no, part_name, mould_no });
      return { ok: true };
    }

    case "pairs.list": {
      // Everyone who can see entries or part totals sees the pairing (it decides how an hour's moulds are counted).
      const { pairing, pattern } = await loadPairing(db);
      return { ...pairing, pattern };
    }

    case "pairs.save": {
      // Managers and admins keep the cavities and the pairing for parts that are on no approved layout in Pattern & Tooling.
      if (!perms.includes("entry.edit") && !perms.includes("admin.settings")) throw fail(403, "Your role doesn't have permission for this.");
      const part_no = String(body.part_no ?? "").trim().slice(0, 60);
      if (!part_no) throw fail(400, "Choose the part.");
      const cavity = cleanCavity(body.cavity ?? 1);
      if (cavity === null) throw fail(400, "Cavities must be a whole number from 1 to 16.");
      const pair_code = cleanPairCode(body.pair_code);
      const { pairing, known } = await loadPairing(db);
      if (!known.has(partKey(part_no))) throw fail(400, "This part isn't in the parts list. Add it first.");
      const part = pairing.parts.find((p) => partKey(p.part_no) === partKey(part_no));
      if (part?.source === "pattern") throw fail(400, `This part's cavities and pair come from Pattern & Tooling (${part.patterns.join(", ")}). Change the layout there.`);
      const rows = (await db("GET", "part_pairs", "?limit=2000")) as Row[];
      const problem = pairProblem(rows.map(toLocalPair), part_no, pair_code);
      if (problem) throw fail(400, problem);
      const mine = rows.filter((r) => partKey(r.part_no) === partKey(part_no));
      const row = { part_no: part?.part_no || part_no, cavity, pair_code, updated_by: me.name, updated_at: new Date().toISOString() };
      if (mine.length) {
        await db("PATCH", "part_pairs", `?id=eq.${mine[0].id}`, row);
        for (const extra of mine.slice(1)) await db("DELETE", "part_pairs", `?id=eq.${extra.id}`);
      } else await db("POST", "part_pairs", "", row);
      await rebuildPartMoulds(db, pairMap((await loadPairing(db)).pairing));
      return { ok: true };
    }

    case "pairs.delete": {
      // Back to "not paired, cavities unknown". The part itself stays in the parts list.
      if (!perms.includes("entry.edit") && !perms.includes("admin.settings")) throw fail(403, "Your role doesn't have permission for this.");
      const part_no = String(body.part_no ?? "").trim();
      if (!part_no) throw fail(400, "Choose the part.");
      const rows = (await db("GET", "part_pairs", "?limit=2000")) as Row[];
      for (const r of rows.filter((x) => partKey(x.part_no) === partKey(part_no))) await db("DELETE", "part_pairs", `?id=eq.${r.id}`);
      await rebuildPartMoulds(db, pairMap((await loadPairing(db)).pairing));
      return { ok: true };
    }

    case "parts.delete": {
      need("admin.settings");
      const id = String(body.id ?? "");
      if (!id) throw fail(400, "Missing part.");
      if (id.startsWith("product:")) throw fail(400, "This part comes from Product & Engineering. Retire it there.");
      await db("DELETE", "parts", `?id=eq.${id}`);
      return { ok: true };
    }

    case "notify.test": {
      need("admin.settings");
      const to = String(settings.admin_email ?? "").trim();
      const wa = String(settings.whatsapp_to ?? "").trim();
      const results: string[] = [];
      const text = "Test message from the mould production app: escalation messages will arrive here when an hourly entry is missed.";
      if (to) results.push(await sendEmail(auth, to, "Test: missed-hour escalation", text));
      else results.push("No escalation email saved yet");
      if (wa) results.push(await sendWhatsApp(wa, text));
      else results.push("No WhatsApp number saved yet");
      return { results };
    }

    case "entry.save": {
      need("entry.create");
      const date = String(body.date ?? "");
      const slot = Number(body.slot);
      const moulds = Number(body.moulds);
      const stop = Number(body.stop_min ?? 0);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isInteger(slot) || slot < 0 || slot > 23) throw fail(400, "Bad date or hour.");
      const maxM = num(settings, "max_moulds");
      if (!Number.isInteger(moulds) || moulds < 0 || moulds > maxM) throw fail(400, `Moulds must be a whole number from 0 to ${maxM}. A day total in one hour is probably a typo.`);
      if (!Number.isInteger(stop) || stop < 0 || stop > 60) throw fail(400, "Stoppage can't be more than 60 minutes in one hour.");
      // One or more causes, joined with "; ".
      const causeList = [...new Set(String(body.cause ?? "").split(";").map((c) => c.trim().slice(0, 60)).filter(Boolean))].slice(0, 8);
      const cause = causeList.join("; ");
      const reason = String(body.reason ?? "").trim().slice(0, 300);
      const target = num(settings, "target");
      if (stop > 0 && !cause) throw fail(400, "Choose a cause for the stoppage.");
      if (!reason) throw fail(400, "Enter the remark. It is required for every hour.");
      let bdCat = "";
      let bdSub = "";
      if (causeList.includes("Breakdown")) {
        bdCat = String(body.breakdown_cat ?? "").trim();
        bdSub = String(body.breakdown_sub ?? "").trim();
        const subs = breakdownSubs(bdCat);
        if (!subs) throw fail(400, "Choose the breakdown category.");
        if (subs.length && !subs.includes(bdSub)) throw fail(400, "Choose the breakdown sub-category.");
        if (!subs.length) bdSub = "";
      }
      const part_no = String(body.part_no ?? "").trim().slice(0, 600);
      const part_name = String(body.part_name ?? "").trim().slice(0, 1000);
      const mould_no = "";
      if (!part_no && !part_name) throw fail(400, "Choose the part number or part name.");
      let pc = "";
      let patternText = "";
      if (causeList.includes("Pattern change")) {
        const c = (body.pc ?? {}) as Row;
        const new_part_no = String(c.new_part_no ?? "").trim().slice(0, 600);
        const new_part_name = String(c.new_part_name ?? "").trim().slice(0, 1000);
        if (!new_part_no && !new_part_name) throw fail(400, "Pattern change: choose the new part number(s).");
        pc = JSON.stringify({ new_part_no, new_part_name });
        patternText = `${part_no || part_name} → ${new_part_no || new_part_name}`.slice(0, 300);
      }
      const off = num(settings, "tz");
      const now = Date.now();
      // A lunch hour can be entered as soon as it has started (people may work through it); other hours after they close.
      const lunchStarted = lunchOf(settings, date).includes(slot) && slotStartMs(date, slot, off) <= now;
      if (slotEndMs(date, slot, off) > now && !lunchStarted) throw fail(400, "That hour hasn't closed yet.");
      const canEdit = perms.includes("entry.edit");
      if (!canEdit) {
        // An operator can only enter the hours of the shift a manager assigned them to.
        const mine = parseShiftAssign(settings.shift_assign)[me.uid];
        if (!mine) throw fail(403, "You haven't been assigned to a shift yet. Ask your manager to assign you to Shift A or B.");
        const owner = shiftOfSlot(slot, clampSplit(num(settings, "shift_split")));
        if (mine !== owner) throw fail(403, `This hour belongs to Shift ${owner}. You are on Shift ${mine}.`);
      }
      if (!canEdit && slotEndMs(date, slot, off) + 30 * 60000 <= now) throw fail(403, "This hour is locked (more than 30 minutes after it ended). Ask a manager.");
      if (!canEdit && date !== productionDate(now, off)) throw fail(403, "You can only enter the current production day. Ask a manager to back-fill.");
      // Several parts in the hour: moulds per part are required and must add up to the hour's moulds,
      // except for the parts of one pair, which were all in every mould (each gets the full count).
      const partCount = (part_no || part_name).split(" | ").map((x) => x.trim()).filter(Boolean).length;
      const pairOf = pairMap((await loadPairing(db)).pairing);
      const paired = !!hourPair(part_no.split(" | "), pairOf) && part_no.split(" | ").filter((x) => x.trim()).length === partCount;
      let part_split = "";
      if (partCount > 1 && !paired) {
        const sp = parseSplit(body.part_split, partCount, moulds);
        if (!sp) throw fail(400, `Enter moulds for each of the ${partCount} parts. They must add up to ${moulds}.`);
        part_split = JSON.stringify(sp);
      }
      const rows = (await db("GET", "hourly_entries", "?limit=2000")) as Row[];
      const ex = rows.find((r) => r.date === date && Number(r.slot) === slot);
      const row = {
        part_split,
        date,
        slot,
        moulds,
        stop_min: stop,
        cause,
        reason,
        pattern: patternText,
        part_no,
        part_name,
        mould_no,
        pc,
        breakdown_cat: bdCat,
        breakdown_sub: bdSub,
        entered_by: me.name,
        entered_at: new Date(now).toISOString(),
      };
      if (ex) {
        // An operator may correct an entry inside the 30-minute window (checked above).
        await db("PATCH", "hourly_entries", `?id=eq.${ex.id}`, row);
      } else {
        await db("POST", "hourly_entries", "", row);
      }
      await rebuildPartMoulds(db, pairOf);
      // Below target: no message goes to the admin. Managers see these hours on the Hourly entry page.
      const shortfall = moulds < target ? { short: target - moulds } : null;
      return { ok: true, shortfall };
    }

    case "weekoff.set": {
      // A week-off production day (07:00 to 07:00) never raises missed-hour alerts.
      need("admin.settings");
      const date = String(body.date ?? "");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw fail(400, "Bad date.");
      const on = body.off !== false;
      const rows = ((await db("GET", "week_offs", "?limit=500")) as Row[]).filter((r) => r.date === date);
      if (on && !rows.length) await db("POST", "week_offs", "", { date, note: String(body.note ?? "Week-off").slice(0, 80), created_by: me.name });
      if (!on) for (const r of rows) await db("DELETE", "week_offs", `?id=eq.${r.id}`);
      if (on) {
        // Clear alerts already raised for that day.
        const old = ((await db("GET", "alerts", "?limit=3000")) as Row[]).filter((a) => a.date === date);
        for (const a of old) await db("DELETE", "alerts", `?id=eq.${a.id}`).catch(() => {});
      }
      return { ok: true };
    }

    case "escalate":
      return runEscalation(db, auth, settings);
  }
  throw fail(400, "Unknown action.");
}

// Constant-time string comparison for the API key.
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// Read-only export of part_moulds for other projects, protected by the PART_MOULDS_API_KEY secret (sent as x-api-key).
async function partMouldsApi(req: Request, secret: string) {
  const key = process.env.PART_MOULDS_API_KEY ?? "";
  const given = req.headers.get("x-api-key") ?? "";
  if (!key || key.length < 16) throw fail(500, "PART_MOULDS_API_KEY is not set.");
  if (!given || !safeEqual(given, key)) {
    await wait(300);
    throw fail(401, "Invalid or missing x-api-key.");
  }
  const { db } = await systemDb(secret);
  const rows = (await db("GET", "part_moulds", "?limit=5000")) as Row[];
  const { pairing } = await loadPairing(db);
  const pairInfo = new Map(pairing.parts.map((p) => [partKey(p.part_no), p]));
  // Customer comes from the master parts list (the same one shown next to the part number in the Entry form).
  const master = ((await db("GET", "parts", "?limit=2000").catch(() => [])) as Row[]);
  const byNoName = new Map<string, string>();
  const byNo = new Map<string, string>();
  for (const m of master) {
    const no = String(m.part_no ?? "").trim();
    const cust = String(m.customer ?? "").trim();
    if (!no || !cust) continue;
    const k = `${no}|${String(m.part_name ?? "").trim()}`;
    if (!byNoName.has(k)) byNoName.set(k, cust);
    if (!byNo.has(no)) byNo.set(no, cust);
  }
  const parts = rows
    .filter((r) => Number(r.total_moulds) > 0)
    .map((r) => {
      const no = String(r.part_no ?? "").trim();
      const name = String(r.part_name ?? "").trim();
      return {
        part_no: r.part_no,
        part_name: r.part_name ?? "",
        customer: byNoName.get(`${no}|${name}`) ?? byNo.get(no) ?? "",
        total_moulds: Number(r.total_moulds),
        hours_run: Number(r.hours_run),
        first_date: r.first_date,
        last_date: r.last_date,
        updated_at: r.updated_at ?? null,
      };
    })
    .sort((a, b) => String(a.part_no).localeCompare(String(b.part_no)));
  // Full master list (every row of the parts table, not filtered by moulds), with the moulds total looked up by part_no.
  const totalByNo = new Map<string, number>();
  for (const r of rows) {
    const no = String(r.part_no ?? "").trim();
    totalByNo.set(no, (totalByNo.get(no) ?? 0) + (Number(r.total_moulds) || 0));
  }
  const masterList = master
    .map((m) => {
      const no = String(m.part_no ?? "").trim();
      return {
        part_no: no,
        part_name: String(m.part_name ?? "").trim(),
        customer: String(m.customer ?? "").trim(),
        mould_no: String(m.mould_no ?? "").trim(),
        total_moulds: totalByNo.get(no) ?? 0,
        moulds_ready: totalByNo.get(no) ?? 0,
        // Pieces per mould and pair (Pattern & Tooling's layout, else this app's pairing list); null / "" when unknown.
        cavity: pairInfo.get(partKey(no))?.cavity ?? null,
        pair_code: pairInfo.get(partKey(no))?.pair ?? "",
        pair_source: pairInfo.get(partKey(no))?.source ?? null,
      };
    })
    .sort((a, b) => a.part_no.localeCompare(b.part_no) || a.part_name.localeCompare(b.part_name));
  return { count: parts.length, parts, master_count: masterList.length, master: masterList };
}

// ---- machine reads for other Foundry modules (READ_API_KEY) and the owner dashboard (EC2_API_KEY) ----
// Each is off until its secret is set (503). A wrong key gets 401 after a short delay. Keys are never logged or returned.
async function checkKey(req: Request, envName: "READ_API_KEY" | "EC2_API_KEY") {
  const key = process.env[envName] ?? "";
  if (!key) throw fail(503, `This endpoint is not switched on (${envName} is not set).`);
  const given = req.headers.get("x-api-key") ?? "";
  if (!given || !safeEqual(given, key)) {
    await wait(300);
    throw fail(401, "Invalid or missing x-api-key.");
  }
}

/** Hourly entries for some production dates, a few dates at a time (the REST filter is eq only). */
async function entriesFor(db: Db, dates: string[]): Promise<Row[]> {
  const out: Row[] = [];
  for (let i = 0; i < dates.length; i += 8) {
    const parts = await Promise.all(dates.slice(i, i + 8).map((d) => db("GET", "hourly_entries", `?date=eq.${encodeURIComponent(d)}&limit=1000`) as Promise<Row[]>));
    for (const p of parts) out.push(...(Array.isArray(p) ? p : []));
  }
  return out;
}

async function readApi(url: URL, secret: string) {
  const v = url.searchParams.get("v") ?? "1";
  if (v !== "1") throw fail(400, `Read API version ${v} isn't supported. Use v=1.`);
  const name = url.searchParams.get("name") ?? "";
  if (name === "moulds_by_day_part") {
    const from = url.searchParams.get("from");
    const to = url.searchParams.get("to");
    const bad = checkRange(from, to);
    if (bad) throw fail(400, bad);
    const { db } = await systemDb(secret);
    const [rows, { pairing }] = await Promise.all([entriesFor(db, datesInRange(from!, to!)), loadPairing(db)]);
    return { v: 1, name, data: mouldsByDayPart(rows, pairing) };
  }
  if (name === "moulds_by_day_pair") {
    const from = url.searchParams.get("from");
    const to = url.searchParams.get("to");
    const bad = checkRange(from, to);
    if (bad) throw fail(400, bad);
    const { db } = await systemDb(secret);
    const [rows, { pairing }] = await Promise.all([entriesFor(db, datesInRange(from!, to!)), loadPairing(db)]);
    return { v: 1, name, data: mouldsByDayPair(rows, pairing) };
  }
  if (name === "pairs") {
    const { db } = await systemDb(secret);
    const { pairing } = await loadPairing(db);
    return { v: 1, name, data: pairing.groups };
  }
  if (name === "moulds_by_hour") {
    const date = url.searchParams.get("date");
    if (!isDate(date)) throw fail(400, "date must be written as YYYY-MM-DD.");
    const { db } = await systemDb(secret);
    return { v: 1, name, data: mouldsByHour(await entriesFor(db, [date])) };
  }
  throw fail(404, `Nothing called ${name} can be read here. Use moulds_by_day_part, moulds_by_day_pair, moulds_by_hour or pairs.`);
}

async function ec2Api(secret: string) {
  const { db } = await systemDb(secret);
  const w = await loadWorld(db, secret);
  const settings = { ...DEFAULT_SETTINGS, ...w.settings };
  const now = Date.now();
  const tz = num(settings, "tz");
  const date = productionDate(now, tz);
  const [rows, offs, pair] = await Promise.all([
    entriesFor(db, [date]),
    db("GET", "week_offs", `?date=eq.${encodeURIComponent(date)}`).catch(() => []) as Promise<Row[]>,
    loadPairing(db).catch(() => null),
  ]);
  return buildMouldEc2({
    nowMs: now,
    tz,
    target: num(settings, "target"),
    lunch: lunchOf(settings, date),
    goLiveMs: Number(settings.go_live) || 0,
    weekOff: Array.isArray(offs) && offs.length > 0,
    rows,
    pairing: pair?.pairing,
  });
}

export default async function (req: Request, ctx: { user: { id: string; email: string } | null }) {
  try {
    captureCaller(req);
    // Read API v1 and EC2 come first; every other GET keeps the old part_moulds behaviour below.
    if (req.method === "GET") {
      const url = new URL(req.url);
      const act = url.searchParams.get("action");
      if (act === "read" || act === "ec2") {
        await checkKey(req, act === "read" ? "READ_API_KEY" : "EC2_API_KEY");
        const sk = process.env.ROLE_SIGNING_KEY;
        if (!sk) throw fail(500, "ROLE_SIGNING_KEY is not set yet. Add it under Cloud → Secrets.");
        return json(act === "read" ? await readApi(url, sk) : await ec2Api(sk));
      }
    }
    const secret = process.env.ROLE_SIGNING_KEY;
    if (!secret) throw fail(500, "ROLE_SIGNING_KEY is not set yet. Add it under Cloud → Secrets.");
    // Other projects: GET with the x-api-key header (or ?action=part_moulds) returns the part totals.
    if (req.method === "GET" && (req.headers.get("x-api-key") || new URL(req.url).searchParams.get("action") === "part_moulds")) {
      return json(await partMouldsApi(req, secret));
    }
    const body: Row = req.method === "GET" ? { action: "bootstrap" } : await req.json().catch(() => ({}));
    const action = String(body.action ?? "bootstrap");
    if (action === "auth.login") return json(await login(secret, body));
    if (action === "auth.sso") return json(await sso(secret, body));
    if (action === "cron") {
      // Scheduled run (every few minutes): checks for missed hours even when nobody has the app open.
      // It only creates alert rows that are due (each exists once) and sends the messages, so calling it is harmless.
      const sys = await systemDb(secret);
      const w = await loadWorld(sys.db, secret);
      if (!w.settings.go_live) return json({ skipped: "not set up yet" });
      return json(await runEscalation(sys.db, sys.auth, { ...DEFAULT_SETTINGS, ...w.settings }));
    }
    if (!ctx.user) throw fail(401, "Sign in first.");
    const auth = req.headers.get("authorization") ?? "";
    return json(await handle(action, body, ctx.user, secret, makeDb(auth), auth));
  } catch (e: any) {
    return json({ error: e?.message ?? "Something went wrong." }, e?.status ?? 400);
  }
}

void SETTING_KEYS;
