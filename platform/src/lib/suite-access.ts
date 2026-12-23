import { db } from "./db";
import { licenceSeats } from "./licence";

/**
 * One list of people per server, capped by seats.
 *
 * Seats: everyone who belongs to a workspace on this server (pending invites
 * included, since an invite already creates the membership) takes one seat,
 * however many workspaces they are in. The cap comes from the server's licence
 * (IOTX_SEATS until licences arrive); no cap set means no limit.
 *
 * Suite sign-in only (IOTX_SUITE_LOGIN_ONLY=1): apps made in the Builder sign
 * people in only with their suite account ("Continue with IOTx"), and only
 * people who belong to the app's workspace (or were added to the project) get
 * in. Apps can't keep their own passwords, emailed codes, Google sign-in or
 * sign-up forms, so they can't become a way around the seat cap. Pages that
 * need no login stay open to anyone.
 */

export class SeatError extends Error {
  readonly status = 403;
}

export const suiteLoginOnly = () => process.env.IOTX_SUITE_LOGIN_ONLY === "1";

/** The server's seat cap, or null for no limit: the licence's seats, else IOTX_SEATS. */
export async function seatCap(): Promise<number | null> {
  const fromLicence = await licenceSeats();
  if (fromLicence) return fromLicence;
  const n = Number(process.env.IOTX_SEATS ?? "");
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** People holding a seat on this server. */
export async function seatsUsed() {
  const rows = await db.membership.groupBy({ by: ["userId"] });
  return rows.length;
}

export async function seatSummary() {
  return { cap: await seatCap(), used: await seatsUsed() };
}

/**
 * Refuse a person who would take a new seat when the server is full. Someone
 * already in any workspace here holds a seat and can always be added to more.
 */
export async function assertServerSeat(userId?: string | null) {
  const cap = await seatCap();
  if (cap === null) return;
  if (userId && (await db.membership.findFirst({ where: { userId }, select: { id: true } }))) return;
  if ((await seatsUsed()) >= cap) {
    throw new SeatError(`All ${cap} seats on your plan are in use. Remove someone, or upgrade your plan for more seats.`);
  }
}

/** Whether a new account may be created for this email: only while a seat is free. */
export async function seatFreeForNewAccount() {
  const cap = await seatCap();
  return cap === null || (await seatsUsed()) < cap;
}

// ── Builder apps: who may sign in ─────────────────────────────────────────

const memberCache = new Map<string, { ok: boolean; at: number }>();
const MEMBER_TTL = 60_000;

/** Forget cached answers (after an admin changes who may use an app, or removes someone). */
export const forgetAppMembers = () => memberCache.clear();

/**
 * Whether this email belongs to a suite user allowed into the project's app:
 * a member of its workspace (and, when the app's access is "chosen", one of
 * the people, groups or roles picked; owners and admins always), or someone
 * the project was shared with.
 */
export async function isAppMember(projectId: string, email: string) {
  const key = `${projectId}|${email.toLowerCase()}`;
  const hit = memberCache.get(key);
  if (hit && Date.now() - hit.at < MEMBER_TTL) return hit.ok;
  const base = projectId.split("@")[0];
  const [project, user] = await Promise.all([
    db.project.findUnique({ where: { id: base }, select: { workspaceId: true } }),
    db.user.findUnique({ where: { email: email.toLowerCase() }, select: { id: true } }),
  ]);
  let ok = false;
  if (project && user) {
    const [m, shared] = await Promise.all([
      db.membership.findUnique({ where: { userId_workspaceId: { userId: user.id, workspaceId: project.workspaceId } }, select: { role: true } }),
      db.collaborator.findUnique({ where: { projectId_userId: { projectId: base, userId: user.id } }, select: { id: true } }),
    ]);
    if (shared) ok = true;
    else if (m) {
      const { getCloud } = await import("./cloud");
      ok = await accessAllows((await getCloud(base))?.access, project.workspaceId, user.id, m.role);
    }
  }
  memberCache.set(key, { ok, at: Date.now() });
  if (memberCache.size > 20_000) memberCache.clear();
  return ok;
}

export type Access = { mode: "everyone" | "chosen"; users: string[]; groups: string[]; roles: string[] };

/** Whether a member (with this workspace role) passes an app's access rule. Owners and admins always do. */
export async function accessAllows(access: Access | null | undefined, workspaceId: string, userId: string, role: string) {
  if (!access || access.mode !== "chosen" || role === "OWNER" || role === "ADMIN") return true;
  if (access.users.includes(userId) || access.roles.includes(role)) return true;
  if (!access.groups.length) return false;
  const { workspaceGroups } = await import("./members-extra");
  const groups = await workspaceGroups(workspaceId).catch(() => []);
  return groups.some((g) => access.groups.includes(g.id) && g.members.includes(userId));
}

export const NOT_A_MEMBER = "Your suite account doesn't have access to this app. Ask an admin to give you access (Settings → Company apps).";
