/**
 * Server side of industry packs (see packs.ts). Everything here is per server, from env:
 *
 *   SUITE_PACK=foundry | fabrication     the pack this server runs; unset = the full suite
 *   SUITE_SUPER_ADMINS=a@x.com,b@y.com   who sees the Builder on a pack server
 *                                        (none by default: set it on every server)
 *   PACK_MODULE_<ID>_URL                 a module's published address, e.g.
 *                                        PACK_MODULE_MOULD_PRODUCTION_URL=https://mould.acme.example
 *   PACK_MODULE_<ID>_EC2_URL             the module's EC2 summary function (optional)
 *   PACK_MODULE_<ID>_EC2_KEY             the key that function expects (x-api-key)
 *   PACK_MODULE_<ID>_ANON_KEY            the module project's anon key (apikey header)
 *   PACK_MODULE_<ID>_SSO_KEY             shared with the module (its SUITE_SSO_KEY): the suite's admins
 *                                        open the module already signed in (admin pass-through)
 */
import crypto from "node:crypto";
import { isPackId, PACKS, type Pack, type PackInfo, type PackModule } from "./packs";

const DEFAULT_SUPER_ADMINS = "";

/** This copy of the platform is the Foundry Suite: always the foundry pack. */
export function activePack(): Pack | null {
  return PACKS.foundry;
}

export function superAdmins(): Set<string> {
  return new Set(
    (process.env.SUITE_SUPER_ADMINS ?? DEFAULT_SUPER_ADMINS)
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
}

export const isSuperAdmin = (email?: string | null) => !!email && superAdmins().has(email.trim().toLowerCase());

const envKey = (m: PackModule, part: string) => `PACK_MODULE_${m.id.toUpperCase().replace(/[^A-Z0-9]/g, "_")}_${part}`;

/** A module's published address, or null when this server hasn't been connected to it. */
export function moduleUrl(m: PackModule): string | null {
  const v = process.env[envKey(m, "URL")]?.trim();
  return v && /^https?:\/\//.test(v) ? v.replace(/\/+$/, "") : null;
}

/** Where EC2 reads a module's summary, or null when not set up. */
export function moduleEc2(m: PackModule): { url: string; key: string; anon: string } | null {
  const url = process.env[envKey(m, "EC2_URL")]?.trim();
  const key = process.env[envKey(m, "EC2_KEY")]?.trim();
  if (!url || !key || !/^https?:\/\//.test(url)) return null;
  return { url, key, anon: process.env[envKey(m, "ANON_KEY")]?.trim() ?? "" };
}

export function packInfo(): PackInfo | null {
  const p = activePack();
  if (!p) return null;
  return { id: p.id, name: p.name, sidebar: p.sidebar, tagline: p.look.tagline, modules: p.modules.map((m) => ({ ...m, connected: !!moduleUrl(m) })) };
}

export function packModule(id: string): PackModule | null {
  return activePack()?.modules.find((m) => m.id === id) ?? null;
}

/**
 * Admin pass-through: a short-lived token the module checks with the same key (kit core.ts, auth.sso).
 * Only for the suite's admins; everyone else signs in to the module with their own login.
 * Format: base64url(JSON {email, name, aud, exp}) + "." + hex HMAC-SHA256 of that text.
 */
export function moduleSsoToken(m: PackModule, who: { email: string; name?: string | null }, ttlMs = 120_000): string | null {
  const key = process.env[envKey(m, "SSO_KEY")]?.trim();
  if (!key || !who.email) return null;
  const payload = Buffer.from(JSON.stringify({ email: who.email.toLowerCase(), name: who.name ?? "", aud: m.id, exp: Date.now() + ttlMs })).toString("base64url");
  return `${payload}.${crypto.createHmac("sha256", key).update(payload).digest("hex")}`;
}
