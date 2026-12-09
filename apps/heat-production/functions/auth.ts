// Managed logins: name, email and password live in app_users; each person also has an internal platform
// account (<id>@app.local) whose password is derived from the secret ROLE_SIGNING_KEY, so it never changes.
// Resetting a password or email therefore only changes app_users.
// This project's own Cloud address and anon key, supplied by the platform at run time.
const BASE = process.env.FORGE_CLOUD_URL ?? "";
const ANON = process.env.FORGE_ANON_KEY ?? "";
const DOMAIN = "app.local"; // internal accounts only, never a real mailbox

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
    const res = await fetch(BASE + path, {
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

    if (action === "login") {
      const email = String(b.email ?? "").trim().toLowerCase();
      const password = String(b.password ?? "");
      if (!email || !password) throw new Fail("Enter your email and password");
      const row = await byEmail(email);
      if (row) {
        if ((await pwMac(password)) !== row.pw_mac) throw new Fail("Wrong email or password", 401);
        const s = await call("/auth/login", { method: "POST", body: JSON.stringify({ email: row.plat_email, password: await derive(row.id) }) });
        if (!s.ok) throw new Fail("Could not sign in", 502);
        return json({ token: s.body.token, user: { id: s.body.user.id, email: row.email } });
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
