// Managed logins: name, email and password live in app_users; each person also has an internal platform
// account (<id>@app.local) whose password is derived from the secret ROLE_SIGNING_KEY, so it never changes.
// Resetting a password or email therefore only changes app_users.
// This project's own Cloud address and anon key, supplied by the platform at run time.
const BASE = process.env.FORGE_CLOUD_URL ?? "";
const ANON = process.env.FORGE_ANON_KEY ?? "";
const DOMAIN = "app.local"; // internal accounts only, never a real mailbox

// On a PC test setup the address is localhost, which inside the function container is the container itself:
// use the PC's IP instead (as summary.ts and the kit do). Server addresses are left alone.
let basePromise: Promise<string> | null = null;
function base(): Promise<string> {
  basePromise ??= (async () => {
    if (!/^https?:\/\/(localhost|127\.0\.0\.1)(?=[:/])/.test(BASE)) return BASE;
    try {
      const dns = await import("node:dns");
      const { address } = await dns.promises.lookup("host.docker.internal", { family: 4 });
      return BASE.replace(/^(https?:\/\/)(localhost|127\.0\.0\.1)/, `$1${address}`);
    } catch {
      return BASE;
    }
  })();
  return basePromise;
}

const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { "content-type": "application/json" } });
class Fail extends Error {
  status: number;
  constructor(m: string, status = 400) { super(m); this.status = status; }
}

async function mac(key: string, msg: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function api(origin: string) {
  const call = async (path: string, init: RequestInit & { token?: string } = {}) => {
    const { token, ...rest } = init;
    const res = await fetch((await base()) + path, {
      ...rest,
      headers: { apikey: ANON, "content-type": "application/json", ...(origin ? { origin } : {}), ...(token ? { authorization: "Bearer " + token } : {}) },
    });
    const body: any = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, body };
  };
  return call;
}

export default async function (req: Request, ctx: { user: { id: string; email: string } | null }) {
  if (!BASE) return json({ error: "FORGE_CLOUD_URL is not set." }, 500);
  const secret = process.env.ROLE_SIGNING_KEY;
  if (!secret) return json({ error: "ROLE_SIGNING_KEY is not set." }, 500);
  const origin = req.headers.get("origin") ?? "";
  const call = api(origin);
  try {
    const b: any = await req.json().catch(() => ({}));
    const action = String(b.action ?? "");
    const derive = (uid: string) => mac(secret, "plat:" + uid);
    const pwMac = (pw: string) => mac(secret, "pw:" + pw);
    const enc = encodeURIComponent;

    // Internal service identity that reads and writes app_users.
    const svcEmail = "service@" + DOMAIN;
    const svcPw = await mac(secret, "svc");
    let sl = await call("/auth/login", { method: "POST", body: JSON.stringify({ email: svcEmail, password: svcPw }) });
    if (!sl.ok) sl = await call("/auth/signup", { method: "POST", body: JSON.stringify({ email: svcEmail, password: svcPw }) });
    if (!sl.ok) throw new Fail("Sign-in service unavailable", 502);
    const svc: string = sl.body.token;
    const rest = (path: string, method = "GET", body?: unknown) => call("/rest/" + path, { method, token: svc, ...(body ? { body: JSON.stringify(body) } : {}) });
    const byEmail = async (e: string) => ((await rest("app_users?email=eq." + enc(e))).body as any[])?.[0];

    const makePlatform = async (uid: string) => {
      const plat = uid + "@" + DOMAIN;
      const r = await call("/auth/signup", { method: "POST", body: JSON.stringify({ email: plat, password: await derive(uid) }) });
      if (!r.ok) throw new Fail(r.body?.error ?? "Could not create the account", 502);
      return plat;
    };
    const validEmail = (e: string) => /^\S+@\S+\.\S+$/.test(e) && !e.endsWith("@" + DOMAIN);

    // A new install starts with no permissions, so nobody could use any screen. Fill the defaults once, only
    // when the table is completely empty (an install that has its own rows is never touched). Same page ids
    // as PAGES in src/lib/auth.tsx; Admins can change them on Users & access.
    const ensureDefaults = async () => {
      const have = (await rest("role_permissions?limit=1")).body as any[];
      if (Array.isArray(have) && have.length) {
        // Installs from before the Tonnage page: give each role the same Tonnage access it has to Overview.
        const ton = (await rest("role_permissions?page=eq.tonnage&limit=1")).body as any[];
        if (Array.isArray(ton) && !ton.length) {
          const over = (await rest("role_permissions?page=eq.overview")).body as any[];
          for (const o of Array.isArray(over) ? over : [])
            await rest("role_permissions", "POST", { id: crypto.randomUUID(), role: o.role, page: "tonnage", can_create: o.can_create, can_read: o.can_read, can_update: o.can_update, can_delete: o.can_delete });
        }
        return;
      }
      const pages = ["entry", "furnaces", "log", "overview", "fa", "hourly", "losses", "parts", "tonnage", "shifts", "users"];
      const reports = new Set(["overview", "fa", "hourly", "losses", "parts", "tonnage"]);
      const row = (role: string, page: string, c: number, r: number, u: number, d: number) => ({ id: crypto.randomUUID(), role, page, can_create: c, can_read: r, can_update: u, can_delete: d });
      const rows: Record<string, unknown>[] = [];
      for (const pg of pages) {
        rows.push(row("admin", pg, 1, 1, 1, 1));
        if (pg === "users") rows.push(row("manager", pg, 0, 1, 0, 0));
        else rows.push(row("manager", pg, reports.has(pg) ? 0 : 1, 1, reports.has(pg) ? 0 : 1, pg === "log" ? 1 : 0));
        if (pg === "entry") rows.push(row("supervisor", pg, 1, 1, 1, 0));
        else if (pg === "furnaces") rows.push(row("supervisor", pg, 0, 1, 1, 0));
        else if (pg === "users" || pg === "shifts") rows.push(row("supervisor", pg, 0, 0, 0, 0));
        else rows.push(row("supervisor", pg, 0, 1, 0, 0));
      }
      for (const r of rows) await rest("role_permissions", "POST", r);
    };

    if (action === "login") {
      const email = String(b.email ?? "").trim().toLowerCase();
      const password = String(b.password ?? "");
      if (!email || !password) throw new Fail("Enter your email and password");
      const row = await byEmail(email);
      if (row) {
        if ((await pwMac(password)) !== row.pw_mac) throw new Fail("Wrong email or password", 401);
        await ensureDefaults(); // adds permission rows for pages added since this install
        const s = await call("/auth/login", { method: "POST", body: JSON.stringify({ email: row.plat_email, password: await derive(row.id) }) });
        if (!s.ok) throw new Fail("Could not sign in", 502);
        return json({ token: s.body.token, user: { id: s.body.user.id, email: row.email } });
      }
      // First start: the Admin login comes from the ADMIN_EMAIL and ADMIN_INITIAL_PASSWORD secrets.
      const initEmail = String(process.env.ADMIN_EMAIL ?? "").trim().toLowerCase();
      const initPw = process.env.ADMIN_INITIAL_PASSWORD ?? "";
      if (initEmail && initPw && email === initEmail && password === initPw) {
        await ensureDefaults();
        const id = crypto.randomUUID();
        const plat = await makePlatform(id);
        await rest("app_users", "POST", { id, email, name: "Admin", pw_mac: await pwMac(password), plat_email: plat });
        if (!((await rest("user_roles?email=eq." + enc(email))).body as any[])?.[0]) await rest("user_roles", "POST", { id: crypto.randomUUID(), email, role: "admin" });
        const s = await call("/auth/login", { method: "POST", body: JSON.stringify({ email: plat, password: await derive(id) }) });
        if (!s.ok) throw new Fail("Could not sign in", 502);
        return json({ token: s.body.token, user: { id: s.body.user.id, email } });
      }
      // First sign-in of an account made before managed logins: check the old password, then adopt it.
      if (!validEmail(email)) throw new Fail("Wrong email or password", 401);
      const old = await call("/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
      if (!old.ok) throw new Fail("Wrong email or password", 401);
      const id = crypto.randomUUID();
      const plat = await makePlatform(id);
      await rest("app_users", "POST", { id, email, name: "", pw_mac: await pwMac(password), plat_email: plat });
      const s = await call("/auth/login", { method: "POST", body: JSON.stringify({ email: plat, password: await derive(id) }) });
      if (!s.ok) throw new Fail("Could not sign in", 502);
      return json({ token: s.body.token, user: { id: s.body.user.id, email } });
    }

    // Admin pass-through from the suite: #sso=<token> = base64url(JSON {email, name, aud, exp}) + "." + hex
    // HMAC-SHA256 with SUITE_SSO_KEY (same format as the kit's auth.sso). Only the suite's admins get a token,
    // so someone without a login here is added as an Admin on first use.
    if (action === "sso") {
      const key = process.env.SUITE_SSO_KEY;
      if (!key) throw new Fail("Sign-in from the suite isn't set up for this app.", 403);
      const [payload, sig] = String(b.token ?? "").split(".");
      if (!payload || !sig || sig !== (await mac(key, payload))) throw new Fail("The suite sign-in link isn't valid.", 401);
      let p: any;
      try {
        p = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/")));
      } catch {
        throw new Fail("The suite sign-in link isn't valid.", 401);
      }
      if (p.aud !== "heat-production") throw new Fail("This suite sign-in link is for another app.", 401);
      const now = Date.now();
      if (typeof p.exp !== "number" || p.exp < now || p.exp > now + 5 * 60_000) throw new Fail("The suite sign-in link has expired. Open the app again from the suite.", 401);
      const email = String(p.email ?? "").trim().toLowerCase();
      if (!validEmail(email)) throw new Fail("The suite sign-in link isn't valid.", 401);
      const assignedRole = String(p.role || "admin");
      if (!["admin","manager","supervisor"].includes(assignedRole)) throw new Fail("Invalid assigned role",403);
      await ensureDefaults();
      let row = await byEmail(email);
      if (!row) {
        const id = crypto.randomUUID();
        const plat = await makePlatform(id);
        await rest("app_users", "POST", { id, email, name: String(p.name ?? "").trim().slice(0, 60), pw_mac: await pwMac(crypto.randomUUID() + crypto.randomUUID()), plat_email: plat });
        row = { id, email, plat_email: plat };
      }
      const hasRole = ((await rest("user_roles?email=eq." + enc(email))).body as any[])?.[0];
      if (!hasRole) await rest("user_roles", "POST", { id: crypto.randomUUID(), email, role: assignedRole });
      else if (hasRole.role !== assignedRole) await rest("user_roles?email=eq." + enc(email), "PATCH", {role: assignedRole});
      const s = await call("/auth/login", { method: "POST", body: JSON.stringify({ email: row.plat_email, password: await derive(row.id) }) });
      if (!s.ok) throw new Fail("Could not sign in", 502);
      return json({ token: s.body.token, user: { id: s.body.user.id, email: row.email } });
    }

    // Everything below needs a signed-in caller with the right permission on the Users page.
    if (!ctx.user) throw new Fail("Sign in first", 401);
    const callerEmail = String(ctx.user.email).toLowerCase();
    // Normal case: the session belongs to the internal platform account. Older sessions (signed in
    // before managed logins) still carry the person's real email, so fall back to that.
    const me = ((await rest("app_users?plat_email=eq." + enc(ctx.user.email))).body as any[])?.[0]
      ?? (await byEmail(callerEmail));
    const callerLogin = me?.email ?? callerEmail;
    if (!me && callerEmail.endsWith("@" + DOMAIN)) throw new Fail("Your session is out of date. Sign out and sign in again.", 403);
    const role = ((await rest("user_roles?email=eq." + enc(callerLogin))).body as any[])?.[0]?.role;
    if (!role) throw new Fail("Your account has no role. Sign out and sign in again, or ask an Admin.", 403);
    const perm = ((await rest("role_permissions?role=eq." + enc(role) + "&page=eq.users")).body as any[])?.[0];
    const need = action === "create" ? "can_create" : "can_update";
    if (!perm || perm[need] !== 1) throw new Fail("You don't have permission to do that", 403);

    if (action === "create") {
      const email = String(b.email ?? "").trim().toLowerCase();
      const password = String(b.password ?? "");
      const name = String(b.name ?? "").trim();
      const r = String(b.role ?? "supervisor");
      if (!validEmail(email)) throw new Fail("Enter a valid email");
      if (password.length < 8) throw new Fail("Password must be at least 8 characters");
      if (!["admin", "manager", "supervisor"].includes(r)) throw new Fail("Unknown role");
      if (await byEmail(email)) throw new Fail("That email already has a login");
      const id = crypto.randomUUID();
      const plat = await makePlatform(id);
      await rest("app_users", "POST", { id, email, name, pw_mac: await pwMac(password), plat_email: plat });
      const have = ((await rest("user_roles?email=eq." + enc(email))).body as any[])?.[0];
      if (!have) await rest("user_roles", "POST", { id: crypto.randomUUID(), email, role: r });
      return json({ ok: true });
    }

    if (action === "update") {
      const current = String(b.email ?? "").trim().toLowerCase();
      const next = b.newEmail === undefined || b.newEmail === "" ? current : String(b.newEmail).trim().toLowerCase();
      const name = b.name === undefined ? undefined : String(b.name).trim();
      const password = b.password ? String(b.password) : "";
      if (!validEmail(next)) throw new Fail("Enter a valid email");
      if (password && password.length < 8) throw new Fail("Password must be at least 8 characters");
      const row = await byEmail(current);
      if (!row && !password) throw new Fail("Set a password to create this person's managed login");
      if (next !== current && (await byEmail(next))) throw new Fail("That email is already used by another login");
      if (!row) {
        const id = crypto.randomUUID();
        const plat = await makePlatform(id);
        await rest("app_users", "POST", { id, email: current, name: name ?? "", pw_mac: await pwMac(password), plat_email: plat });
        if (next !== current) await rest("app_users?id=eq." + enc(id), "PATCH", { email: next });
      } else {
        const patch: Record<string, string> = {};
        if (name !== undefined) patch.name = name;
        if (password) patch.pw_mac = await pwMac(password);
        if (next !== current) patch.email = next;
        if (Object.keys(patch).length) await rest("app_users?id=eq." + enc(row.id), "PATCH", patch);
      }
      if (next !== current) {
        await rest("user_roles?email=eq." + enc(current), "PATCH", { email: next });
        await rest("user_shifts?email=eq." + enc(current), "PATCH", { email: next });
      }
      return json({ ok: true });
    }
    throw new Fail("Unknown action");
  } catch (e: any) {
    if (e instanceof Fail) return json({ error: e.message }, e.status);
    return json({ error: e?.message ?? "Failed" }, 500);
  }
}
