import { db } from "@/lib/db";
import { route } from "@/lib/route";
import { audit } from "@/lib/workspace-security";
import { currentWorkspace, requireRole, requireUser } from "@/lib/workspace";

/**
 * Settings → Members → Signed in now: where each member is signed in, and
 * signing someone out everywhere (admins and owners only).
 */
async function GET_() {
  const user = await requireUser();
  const ws = await currentWorkspace(user.id);
  await requireRole(user.id, ws.id, ["OWNER", "ADMIN"]);
  const members = await db.membership.findMany({ where: { workspaceId: ws.id }, select: { userId: true, user: { select: { name: true, email: true } } } });
  const sessions = await db.session.findMany({
    where: { userId: { in: members.map((m) => m.userId) }, expires: { gt: new Date() } },
    select: { id: true, userId: true, device: true, ip: true, lastSeenAt: true, heldAt: true },
    orderBy: { lastSeenAt: "desc" },
  });
  const byUser = new Map(members.map((m) => [m.userId, m.user]));
  return Response.json({
    sessions: sessions.map((s) => ({
      id: s.id,
      userId: s.userId,
      name: byUser.get(s.userId)?.name ?? null,
      email: byUser.get(s.userId)?.email ?? "",
      device: s.device ?? "Unknown device",
      ip: s.ip,
      lastSeenAt: s.lastSeenAt?.toISOString() ?? null,
      waiting: !!s.heldAt,
      me: s.userId === user.id,
    })),
  });
}

/** { userId } signs that person out everywhere; { sessionId } ends one session. */
async function POST_(req: Request) {
  const user = await requireUser();
  const ws = await currentWorkspace(user.id);
  await requireRole(user.id, ws.id, ["OWNER", "ADMIN"]);
  const b = ((await req.json().catch(() => null)) ?? {}) as { userId?: string; sessionId?: string };
  const target = b.sessionId ? await db.session.findUnique({ where: { id: b.sessionId }, select: { userId: true } }) : b.userId ? { userId: b.userId } : null;
  if (!target) return Response.json({ error: "Nothing to sign out." }, { status: 400 });
  const m = await db.membership.findUnique({ where: { userId_workspaceId: { userId: target.userId, workspaceId: ws.id } }, include: { user: { select: { email: true } } } });
  if (!m) return Response.json({ error: "That person isn't in this workspace." }, { status: 404 });
  const me = await db.membership.findUnique({ where: { userId_workspaceId: { userId: user.id, workspaceId: ws.id } }, select: { role: true } });
  if (m.role === "OWNER" && me?.role !== "OWNER") return Response.json({ error: "Only the owner can sign the owner out." }, { status: 403 });
  const { count } = b.sessionId
    ? await db.session.deleteMany({ where: { id: b.sessionId } })
    : await db.session.deleteMany({ where: { userId: target.userId } });
  await audit(ws.id, user.id, "people.changed", `Signed ${m.user.email} out (${count} session${count === 1 ? "" : "s"})`);
  return Response.json({ ok: true, count });
}

export const GET = route(GET_);
export const POST = route(POST_);
