import crypto from "node:crypto";
import { headers } from "next/headers";
import { db } from "./db";
import { getBrand } from "./brand";
import { sendPlatformEmail } from "./platform-email";

/**
 * One sign-in at a time per person (IOTX_SINGLE_SESSION=1).
 *
 * A new sign-in while the person has another live session is held: it opens
 * as signed out and lands on /login/elsewhere, which shows where the other
 * session is. Either they sign out there and press Continue, or they ask for a
 * code by email; the code ends every other session and lets this one in.
 * A session idle longer than IOTX_SESSION_IDLE_HOURS (default 12) no longer
 * counts and is removed, so a laptop closed without signing out doesn't lock
 * anyone out for long.
 */

export const singleSession = () => process.env.IOTX_SINGLE_SESSION === "1";
const idleMs = () => (Number(process.env.IOTX_SESSION_IDLE_HOURS) > 0 ? Number(process.env.IOTX_SESSION_IDLE_HOURS) : 12) * 3_600_000;

export class SessionHoldError extends Error {}

/** "Chrome on Windows" from a user agent. */
export function deviceName(ua: string | null | undefined) {
  const u = ua ?? "";
  if (!u) return "Unknown device";
  if (/IOTxDesktop|Electron/i.test(u)) return `Desktop app on ${os(u)}`;
  const browser = /Edg\//.test(u) ? "Edge" : /OPR\//.test(u) ? "Opera" : /Firefox\//.test(u) ? "Firefox" : /Chrome\//.test(u) ? "Chrome" : /Safari\//.test(u) ? "Safari" : "A browser";
  return `${browser} on ${os(u)}`;
}
function os(u: string) {
  return /Windows/.test(u) ? "Windows" : /Android/.test(u) ? "Android" : /iPhone|iPad/.test(u) ? "iOS" : /Mac OS X/.test(u) ? "Mac" : /Linux/.test(u) ? "Linux" : "another system";
}

/** Device and address of the current request (empty outside one). */
export async function requestDevice() {
  try {
    const h = await headers();
    return {
      device: deviceName(h.get("user-agent")).slice(0, 80),
      ip: (h.get("x-forwarded-for") ?? h.get("x-real-ip") ?? "").split(",")[0].trim().slice(0, 64) || null,
    };
  } catch {
    return { device: null, ip: null };
  }
}

/** The person's other sessions that still count (not held, not expired, used recently). Removes idle ones. */
export async function liveOtherSessions(userId: string, exceptToken?: string | null) {
  const now = Date.now();
  const rows = await db.session.findMany({
    where: { userId, heldAt: null, expires: { gt: new Date(now) }, ...(exceptToken ? { sessionToken: { not: exceptToken } } : {}) },
    select: { id: true, device: true, ip: true, lastSeenAt: true, expires: true },
  });
  const idle = rows.filter((r) => r.lastSeenAt && now - r.lastSeenAt.getTime() > idleMs());
  if (idle.length) await db.session.deleteMany({ where: { id: { in: idle.map((r) => r.id) } } });
  return rows.filter((r) => !idle.includes(r));
}

/** Fields for a session being created: held when another one is live. */
export async function newSessionFields(userId: string) {
  const d = await requestDevice();
  const busy = singleSession() && (await liveOtherSessions(userId)).length > 0;
  return { ...d, lastSeenAt: new Date(), heldAt: busy ? new Date() : null };
}

const seen = new Map<string, number>();
/** Notes that a session was used (at most every 5 minutes per session). */
export function touchSession(token: string) {
  const last = seen.get(token) ?? 0;
  if (Date.now() - last < 5 * 60_000) return;
  seen.set(token, Date.now());
  if (seen.size > 50_000) seen.clear();
  void db.session.update({ where: { sessionToken: token }, data: { lastSeenAt: new Date() } }).catch(() => undefined);
}

/** A held session's view: who it belongs to, and the sessions in its way. */
export async function heldState(token: string) {
  const s = await db.session.findUnique({ where: { sessionToken: token }, select: { userId: true, heldAt: true, user: { select: { email: true } } } });
  if (!s?.heldAt) return null;
  const others = await liveOtherSessions(s.userId, token);
  return {
    userId: s.userId,
    email: s.user.email,
    others: others.map((o) => ({ device: o.device ?? "Another device", lastSeenAt: o.lastSeenAt?.toISOString() ?? null })),
  };
}

/** "I've signed out there": let the held session in if nothing else is live now. */
export async function releaseIfFree(token: string) {
  const st = await heldState(token);
  if (!st) return true;
  if (st.others.length) return false;
  await db.session.update({ where: { sessionToken: token }, data: { heldAt: null } });
  return true;
}

// ── Emailed code: take over from the other session ──────────────────────────

const codes = new Map<string, { hash: string; expires: number; tries: number; sentAt: number }>();
const h = (c: string) => crypto.createHash("sha256").update(c).digest("hex");

export async function sendTakeoverCode(token: string) {
  const st = await heldState(token);
  if (!st) throw new SessionHoldError("This sign-in isn't waiting for anything. Reload the page.");
  const prev = codes.get(token);
  if (prev && Date.now() - prev.sentAt < 30_000) throw new SessionHoldError("A code was just sent. Wait 30 seconds before asking again.");
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  codes.set(token, { hash: h(code), expires: Date.now() + 10 * 60_000, tries: 0, sentAt: Date.now() });
  const brand = getBrand().name;
  const { device } = await requestDevice();
  await sendPlatformEmail({
    to: st.email,
    subject: `${code} is your ${brand} sign-in code`,
    text:
      `Someone (hopefully you) is signing in to ${brand} on ${device ?? "a new device"} while you're signed in elsewhere.\n\n` +
      `Your code: ${code}\n\nIt works once, for 10 minutes. Using it signs out your other session.\n` +
      `If this wasn't you, ignore this email and change your password.`,
  });
}

export async function takeOver(token: string, code: string) {
  const st = await heldState(token);
  if (!st) return;
  const c = codes.get(token);
  if (!c || c.expires < Date.now()) throw new SessionHoldError("That code has expired. Ask for a new one.");
  if (++c.tries > 5) {
    codes.delete(token);
    throw new SessionHoldError("Too many wrong codes. Ask for a new one.");
  }
  if (c.hash !== h(code.trim())) throw new SessionHoldError("That code isn't right. Check the email and try again.");
  codes.delete(token);
  await db.$transaction([
    db.session.deleteMany({ where: { userId: st.userId, sessionToken: { not: token } } }),
    db.session.update({ where: { sessionToken: token }, data: { heldAt: null } }),
  ]);
}
