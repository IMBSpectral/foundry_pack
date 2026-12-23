import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { SignJWT, exportJWK, importJWK, jwtVerify, generateKeyPair, type JWK } from "jose";
import type { ExternalApp, Prisma } from "@prisma/client";
import { db } from "./db";
import { PROJECTS_ROOT } from "./paths";
import { accessAllows, type Access } from "./suite-access";
import { addDestination, removeEndpoint, emitEvent } from "./event-destinations";

/**
 * Outside apps: any web app or website a company already uses, connected to
 * the suite so the suite can replace the other sign-ins and dashboards.
 *
 * - Sign-in: the suite is an OpenID Connect provider. The app sends people to
 *   /oauth2/authorize; only members of the workspace who pass the app's access
 *   rule get in, so every user is a suite user on a licensed seat.
 * - Sidebar: it opens from the suite (in a tab when the site allows framing).
 * - Events in: the app POSTs to /api/ext/<id>/events with its key; they're
 *   kept, shown, and passed to Settings → Events destinations and workflows.
 * - Events out: a webhook address becomes an event destination (signed).
 * - Analytics: one <script> on its pages reports visits, events, errors and
 *   page speed to the suite, shown on the app's page.
 */

export class ExtError extends Error {
  constructor(message: string, public readonly status = 400) {
    super(message);
  }
}

const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
const rand = (n: number) => crypto.randomBytes(n).toString("base64url");
export const issuer = () => (process.env.AUTH_URL ?? "http://localhost:3000").replace(/\/$/, "");

function checkUrl(raw: unknown, what: string) {
  try {
    const u = new URL(String(raw ?? "").trim());
    const local = u.hostname === "localhost" || u.hostname === "127.0.0.1";
    if (u.protocol !== "https:" && !(local && u.protocol === "http:")) throw new Error();
    return u.toString();
  } catch {
    throw new ExtError(`${what} must be a full https:// address.`);
  }
}

// ── Registering ────────────────────────────────────────────────────────────

export type ExtInput = { name?: string; url?: string; description?: string; embed?: boolean; showInSidebar?: boolean; redirectUris?: string[]; access?: Access; webhookUrl?: string | null };

export async function createApp(workspaceId: string, actorId: string, input: ExtInput) {
  const name = String(input.name ?? "").trim().slice(0, 80);
  if (!name) throw new ExtError("Give the app a name.");
  const url = checkUrl(input.url, "The app's address");
  const clientSecret = `iotxs_${rand(32)}`;
  const inboundKey = `iotxk_${rand(32)}`;
  const app = await db.externalApp.create({
    data: {
      workspaceId,
      name,
      url,
      description: input.description?.slice(0, 500) || null,
      embed: !!input.embed,
      showInSidebar: input.showInSidebar !== false,
      clientId: `iotx_${rand(12)}`,
      clientSecretHash: sha(clientSecret),
      redirectUris: (input.redirectUris ?? []).filter(Boolean).map((u) => checkUrl(u, "Each sign-in return address")).slice(0, 10),
      inboundKeyHash: sha(inboundKey),
      siteKey: `iotxp_${rand(12)}`,
      createdById: actorId,
    },
  });
  const webhookSecret = input.webhookUrl ? await setWebhook(app, input.webhookUrl) : null;
  return { app: await db.externalApp.findUniqueOrThrow({ where: { id: app.id } }), clientSecret, inboundKey, webhookSecret };
}

export async function updateApp(workspaceId: string, id: string, input: ExtInput) {
  const app = await own(workspaceId, id);
  const data: Prisma.ExternalAppUpdateInput = {};
  if (input.name !== undefined) data.name = String(input.name).trim().slice(0, 80) || app.name;
  if (input.url !== undefined) data.url = checkUrl(input.url, "The app's address");
  if (input.description !== undefined) data.description = input.description?.slice(0, 500) || null;
  if (input.embed !== undefined) data.embed = !!input.embed;
  if (input.showInSidebar !== undefined) data.showInSidebar = !!input.showInSidebar;
  if (input.redirectUris !== undefined) data.redirectUris = input.redirectUris.filter(Boolean).map((u) => checkUrl(u, "Each sign-in return address")).slice(0, 10);
  if (input.access !== undefined) {
    const a = input.access;
    data.access = { mode: a.mode === "chosen" ? "chosen" : "everyone", users: (a.users ?? []).slice(0, 2000), groups: (a.groups ?? []).slice(0, 200), roles: (a.roles ?? []).filter((r) => r === "MEMBER" || r === "VIEWER") };
  }
  const next = await db.externalApp.update({ where: { id }, data });
  const webhookSecret = input.webhookUrl !== undefined ? await setWebhook(next, input.webhookUrl || null) : null;
  return { app: await db.externalApp.findUniqueOrThrow({ where: { id } }), webhookSecret };
}

/** The app's webhook is an ordinary event destination (signed, logged, retried once). */
async function setWebhook(app: ExternalApp, url: string | null): Promise<string | null> {
  if (app.destinationId) await removeEndpoint(app.workspaceId, app.destinationId).catch(() => undefined);
  let destinationId: string | null = null;
  let secret: string | null = null;
  if (url) {
    try {
      const d = await addDestination(app.workspaceId, { url, events: ["*"] });
      destinationId = d.id;
      secret = d.secret;
    } catch (e) {
      throw new ExtError(e instanceof Error ? e.message : "Couldn't add the webhook.");
    }
  }
  await db.externalApp.update({ where: { id: app.id }, data: { destinationId } });
  return secret;
}

export async function rotate(workspaceId: string, id: string, which: "secret" | "key") {
  await own(workspaceId, id);
  if (which === "secret") {
    const clientSecret = `iotxs_${rand(32)}`;
    await db.externalApp.update({ where: { id }, data: { clientSecretHash: sha(clientSecret) } });
    return { clientSecret };
  }
  const inboundKey = `iotxk_${rand(32)}`;
  await db.externalApp.update({ where: { id }, data: { inboundKeyHash: sha(inboundKey) } });
  return { inboundKey };
}

export async function deleteApp(workspaceId: string, id: string) {
  const app = await own(workspaceId, id);
  if (app.destinationId) await removeEndpoint(workspaceId, app.destinationId).catch(() => undefined);
  await db.$transaction([db.externalEvent.deleteMany({ where: { appId: id } }), db.externalHit.deleteMany({ where: { appId: id } }), db.externalApp.delete({ where: { id } })]);
}

async function own(workspaceId: string, id: string) {
  const app = await db.externalApp.findFirst({ where: { id, workspaceId } });
  if (!app) throw new ExtError("That app isn't in this workspace.", 404);
  return app;
}

/** What an admin sees (never the secrets). */
export const publicView = (a: ExternalApp) => ({
  id: a.id,
  name: a.name,
  url: a.url,
  description: a.description,
  embed: a.embed,
  showInSidebar: a.showInSidebar,
  clientId: a.clientId,
  redirectUris: a.redirectUris,
  access: a.access as Access,
  siteKey: a.siteKey,
  hasWebhook: !!a.destinationId,
  createdAt: a.createdAt,
});

/** Whether this person may use the app (a member of its workspace who passes its access rule). */
export async function mayUse(app: ExternalApp, userId: string) {
  const m = await db.membership.findUnique({ where: { userId_workspaceId: { userId, workspaceId: app.workspaceId } }, select: { role: true } });
  return !!m && accessAllows(app.access as Access, app.workspaceId, userId, m.role);
}

/** The outside apps this person may open, for the sidebar. */
export async function appsFor(userId: string, workspaceId: string) {
  const apps = await db.externalApp.findMany({ where: { workspaceId, showInSidebar: true }, orderBy: { name: "asc" } });
  const out = [];
  for (const a of apps) if (await mayUse(a, userId)) out.push({ id: a.id, name: a.name, url: a.url, embed: a.embed });
  return out;
}

// ── OpenID Connect ─────────────────────────────────────────────────────────

const keyFile = () => path.join(PROJECTS_ROOT, "_forge", "oidc-key.json");
type Keys = { privateJwk: JWK; publicJwk: JWK; kid: string };
const gk = globalThis as { __iotxOidc?: Promise<Keys> };

/** The signing key for ID tokens (RS256), made on first use and kept on disk. */
export function oidcKeys(): Promise<Keys> {
  gk.__iotxOidc ??= (async () => {
    const raw = await fs.readFile(keyFile(), "utf8").catch(() => null);
    if (raw) return JSON.parse(raw) as Keys;
    const { privateKey, publicKey } = await generateKeyPair("RS256", { extractable: true });
    const kid = rand(8);
    const keys: Keys = { privateJwk: { ...(await exportJWK(privateKey)), kid, alg: "RS256", use: "sig" }, publicJwk: { ...(await exportJWK(publicKey)), kid, alg: "RS256", use: "sig" }, kid };
    await fs.mkdir(path.dirname(keyFile()), { recursive: true });
    await fs.writeFile(keyFile(), JSON.stringify(keys), { mode: 0o600 });
    return keys;
  })();
  return gk.__iotxOidc;
}

export async function discovery() {
  const iss = issuer();
  return {
    issuer: iss,
    authorization_endpoint: `${iss}/oauth2/authorize`,
    token_endpoint: `${iss}/oauth2/token`,
    userinfo_endpoint: `${iss}/oauth2/userinfo`,
    jwks_uri: `${iss}/oauth2/jwks`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code"],
    subject_types_supported: ["public"],
    id_token_signing_alg_values_supported: ["RS256"],
    scopes_supported: ["openid", "email", "profile"],
    token_endpoint_auth_methods_supported: ["client_secret_basic", "client_secret_post"],
    code_challenge_methods_supported: ["S256", "plain"],
    claims_supported: ["sub", "email", "email_verified", "name", "picture", "iotx_role", "iotx_workspace"],
  };
}

type Code = { appId: string; userId: string; redirectUri: string; nonce?: string; scope: string; challenge?: string; method?: string; expires: number };
const codes = new Map<string, Code>();

/** Checks an authorize request; returns the app, or why it can't go on (shown to the person). */
export async function checkAuthorize(q: URLSearchParams) {
  const app = await db.externalApp.findUnique({ where: { clientId: q.get("client_id") ?? "" } });
  if (!app) return { error: "This app isn't connected to the suite (unknown client_id)." } as const;
  const redirectUri = q.get("redirect_uri") ?? "";
  if (!app.redirectUris.includes(redirectUri)) return { error: "This app asked to return to an address that isn't registered for it. An admin can add it in Settings → Outside apps." } as const;
  if (q.get("response_type") !== "code") return { error: "Only response_type=code is supported.", app, redirectUri } as const;
  return { app, redirectUri } as const;
}

/** The signed-in person approved: a one-time code (five minutes) for the app's server to exchange. */
export async function issueCode(app: ExternalApp, userId: string, q: URLSearchParams) {
  const code = rand(24);
  codes.set(code, {
    appId: app.id,
    userId,
    redirectUri: q.get("redirect_uri") ?? "",
    nonce: q.get("nonce") ?? undefined,
    scope: q.get("scope") ?? "openid",
    challenge: q.get("code_challenge") ?? undefined,
    method: q.get("code_challenge_method") ?? undefined,
    expires: Date.now() + 5 * 60_000,
  });
  for (const [k, v] of codes) if (v.expires < Date.now()) codes.delete(k);
  return code;
}

async function userClaims(userId: string, app: ExternalApp) {
  const [u, m] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true, name: true, image: true, emailVerified: true } }),
    db.membership.findUnique({ where: { userId_workspaceId: { userId, workspaceId: app.workspaceId } }, select: { role: true } }),
  ]);
  return { sub: userId, email: u.email, email_verified: true, name: u.name ?? u.email.split("@")[0], picture: u.image ?? undefined, iotx_role: m?.role.toLowerCase(), iotx_workspace: app.workspaceId };
}

/** POST /oauth2/token: code -> id_token + access_token. */
export async function exchange(form: URLSearchParams, authorization: string | null) {
  let clientId = form.get("client_id") ?? "";
  let secret = form.get("client_secret") ?? "";
  const basic = authorization?.match(/^Basic (.+)$/i)?.[1];
  if (basic) {
    const [id, s] = Buffer.from(basic, "base64").toString("utf8").split(":");
    clientId = decodeURIComponent(id ?? "");
    secret = decodeURIComponent(s ?? "");
  }
  if (form.get("grant_type") !== "authorization_code") throw new ExtError("unsupported_grant_type");
  const app = await db.externalApp.findUnique({ where: { clientId } });
  const c = codes.get(form.get("code") ?? "");
  codes.delete(form.get("code") ?? "");
  if (!app || !secret || sha(secret).length !== app.clientSecretHash.length || !crypto.timingSafeEqual(Buffer.from(sha(secret)), Buffer.from(app.clientSecretHash))) throw new ExtError("invalid_client", 401);
  if (!c || c.appId !== app.id || c.expires < Date.now() || c.redirectUri !== (form.get("redirect_uri") ?? "")) throw new ExtError("invalid_grant");
  if (c.challenge) {
    const v = form.get("code_verifier") ?? "";
    const got = c.method === "S256" ? crypto.createHash("sha256").update(v).digest("base64url") : v;
    if (got !== c.challenge) throw new ExtError("invalid_grant");
  }
  // Access can change between the click and the exchange.
  if (!(await mayUse(app, c.userId))) throw new ExtError("access_denied", 403);
  const keys = await oidcKeys();
  const key = await importJWK(keys.privateJwk, "RS256");
  const claims = await userClaims(c.userId, app);
  const now = Math.floor(Date.now() / 1000);
  const idToken = await new SignJWT({ ...claims, ...(c.nonce ? { nonce: c.nonce } : {}) })
    .setProtectedHeader({ alg: "RS256", kid: keys.kid, typ: "JWT" })
    .setIssuer(issuer())
    .setAudience(app.clientId)
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(key);
  const accessToken = await new SignJWT({ scope: c.scope, client_id: app.clientId })
    .setProtectedHeader({ alg: "RS256", kid: keys.kid, typ: "at+jwt" })
    .setIssuer(issuer())
    .setAudience(`${issuer()}/oauth2/userinfo`)
    .setSubject(c.userId)
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(key);
  return { access_token: accessToken, id_token: idToken, token_type: "Bearer", expires_in: 3600, scope: c.scope };
}

/** GET /oauth2/userinfo with the access token. */
export async function userinfo(authorization: string | null) {
  const token = authorization?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) throw new ExtError("invalid_token", 401);
  const keys = await oidcKeys();
  try {
    const { payload } = await jwtVerify(token, await importJWK(keys.publicJwk, "RS256"), { issuer: issuer(), audience: `${issuer()}/oauth2/userinfo` });
    const app = await db.externalApp.findUnique({ where: { clientId: String(payload.client_id ?? "") } });
    if (!app || !payload.sub || !(await mayUse(app, payload.sub))) throw new Error();
    return userClaims(payload.sub, app);
  } catch {
    throw new ExtError("invalid_token", 401);
  }
}

// ── Events in ──────────────────────────────────────────────────────────────

export async function receiveEvent(appId: string, key: string | null, body: unknown) {
  const app = await db.externalApp.findUnique({ where: { id: appId } });
  if (!app || !key || sha(key) !== app.inboundKeyHash) throw new ExtError("Not allowed.", 401);
  const b = (body ?? {}) as { type?: unknown; title?: unknown; data?: unknown };
  const type = String(b.type ?? "").trim().slice(0, 60).replace(/[^\w.:-]/g, "_");
  if (!type) throw new ExtError("Give the event a type, e.g. {\"type\": \"order.created\"}.");
  const raw = JSON.stringify(b.data ?? null);
  if (raw.length > 64_000) throw new ExtError("Keep an event's data under 64 KB.");
  const ev = await db.externalEvent.create({
    data: { appId, type, title: b.title ? String(b.title).slice(0, 300) : null, data: (b.data ?? undefined) as Prisma.InputJsonValue | undefined },
  });
  void emitEvent(app.workspaceId, { kind: `external.${type}`, detail: `${app.name}: ${ev.title ?? type}`, actorId: null, projectId: null });
  return { id: ev.id };
}

// ── Analytics ──────────────────────────────────────────────────────────────

const KINDS = new Set(["pageview", "event", "error", "perf"]);
const s = (v: unknown, n: number) => (v === undefined || v === null || v === "" ? null : String(v).slice(0, n));

/** POST /api/ext/collect from an app's pages (public, by site key). */
export async function collect(body: unknown, ua: string | null, country: string | null) {
  const b = (body ?? {}) as Record<string, unknown>;
  const app = await db.externalApp.findUnique({ where: { siteKey: String(b.k ?? "") }, select: { id: true } });
  if (!app) return;
  const hits = (Array.isArray(b.h) ? b.h : [b]).slice(0, 20) as Record<string, unknown>[];
  const device = !ua ? null : /Mobi|Android|iPhone/i.test(ua) ? "mobile" : /iPad|Tablet/i.test(ua) ? "tablet" : "desktop";
  const rows = hits
    .filter((h) => KINDS.has(String(h.t)))
    .map((h) => ({
      appId: app.id,
      kind: String(h.t),
      path: s(h.p, 300),
      name: s(h.n, 200),
      referrer: s(h.r, 300),
      visitor: s(b.v, 40),
      session: s(b.s, 40),
      ms: Number.isFinite(Number(h.ms)) ? Math.max(0, Math.min(600_000, Math.round(Number(h.ms)))) : null,
      device,
      country: s(country, 4),
      props: h.d && JSON.stringify(h.d).length < 4000 ? (h.d as Prisma.InputJsonValue) : undefined,
    }));
  if (rows.length) await db.externalHit.createMany({ data: rows });
}

/** The app's numbers over the last `days` days. */
export async function analytics(appId: string, days: number) {
  const since = new Date(Date.now() - days * 86_400_000);
  const where = { appId, createdAt: { gte: since } };
  const [views, visitors, byDay, pages, refs, errors, events, perf, devices, recentEvents] = await Promise.all([
    db.externalHit.count({ where: { ...where, kind: "pageview" } }),
    db.externalHit.groupBy({ by: ["visitor"], where: { ...where, kind: "pageview" } }).then((r) => r.length),
    db.$queryRaw<{ day: Date; views: bigint; errors: bigint }[]>`
      SELECT date_trunc('day', "createdAt") AS day,
             COUNT(*) FILTER (WHERE kind = 'pageview')::bigint AS views,
             COUNT(*) FILTER (WHERE kind = 'error')::bigint AS errors
      FROM external_hits WHERE "appId" = ${appId} AND "createdAt" >= ${since} GROUP BY 1 ORDER BY 1`,
    db.externalHit.groupBy({ by: ["path"], where: { ...where, kind: "pageview" }, _count: true, orderBy: { _count: { path: "desc" } }, take: 10 }),
    db.externalHit.groupBy({ by: ["referrer"], where: { ...where, kind: "pageview", referrer: { not: null } }, _count: true, orderBy: { _count: { referrer: "desc" } }, take: 8 }),
    db.externalHit.groupBy({ by: ["name"], where: { ...where, kind: "error" }, _count: true, orderBy: { _count: { name: "desc" } }, take: 10 }),
    db.externalHit.groupBy({ by: ["name"], where: { ...where, kind: "event" }, _count: true, orderBy: { _count: { name: "desc" } }, take: 10 }),
    db.externalHit.aggregate({ where: { ...where, kind: "perf" }, _avg: { ms: true }, _count: true }),
    db.externalHit.groupBy({ by: ["device"], where: { ...where, kind: "pageview" }, _count: true }),
    db.externalEvent.findMany({ where: { appId, createdAt: { gte: since } }, orderBy: { createdAt: "desc" }, take: 20, select: { type: true, title: true, createdAt: true } }),
  ]);
  return {
    days,
    views,
    visitors,
    byDay: byDay.map((d) => ({ day: new Date(d.day).toISOString().slice(0, 10), views: Number(d.views), errors: Number(d.errors) })),
    pages: pages.map((p) => ({ path: p.path ?? "/", views: p._count })),
    referrers: refs.map((r) => ({ referrer: r.referrer ?? "", views: r._count })),
    errors: errors.map((e) => ({ message: e.name ?? "(no message)", count: e._count })),
    events: events.map((e) => ({ name: e.name ?? "(unnamed)", count: e._count })),
    loadMs: perf._avg.ms ? Math.round(perf._avg.ms) : null,
    loads: perf._count,
    devices: devices.map((d) => ({ device: d.device ?? "unknown", views: d._count })),
    recentEvents,
  };
}

/** Is the app answering right now? (for its page) */
export async function reachable(url: string) {
  const t = Date.now();
  try {
    const r = await fetch(url, { method: "GET", redirect: "follow", signal: AbortSignal.timeout(8000), headers: { "user-agent": "Foundry-Suite-Check/1.0" } });
    const frame = r.headers.get("x-frame-options") ?? "";
    const csp = r.headers.get("content-security-policy") ?? "";
    const framable = !/deny|sameorigin/i.test(frame) && !/frame-ancestors\s+('none'|'self')/i.test(csp);
    return { up: r.status < 500, status: r.status, ms: Date.now() - t, framable };
  } catch {
    return { up: false, status: null, ms: Date.now() - t, framable: false };
  }
}
