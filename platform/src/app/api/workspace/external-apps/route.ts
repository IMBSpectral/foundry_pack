import { db } from "@/lib/db";
import { analytics, createApp, deleteApp, ExtError, issuer, publicView, reachable, rotate, updateApp, type ExtInput } from "@/lib/external-apps";
import { workspaceGroups } from "@/lib/members-extra";
import { route } from "@/lib/route";
import { audit } from "@/lib/workspace-security";
import { currentWorkspace, requireRole, requireUser } from "@/lib/workspace";

/**
 * Settings → Outside apps (owners and admins).
 *   GET                         -> { apps, members, groups, issuer }
 *   GET ?id=&view=analytics&days=30 -> numbers for one app (+ whether it's up)
 *   POST { action: create | update | rotate | delete, ... }
 */
async function admin() {
  const user = await requireUser();
  const ws = await currentWorkspace(user.id);
  await requireRole(user.id, ws.id, ["OWNER", "ADMIN"]);
  return { user, ws };
}

async function GET_(req: Request) {
  const { ws } = await admin();
  const q = new URL(req.url).searchParams;
  if (q.get("view") === "analytics") {
    const app = await db.externalApp.findFirst({ where: { id: q.get("id") ?? "", workspaceId: ws.id } });
    if (!app) return Response.json({ error: "Not found" }, { status: 404 });
    const days = Math.max(1, Math.min(365, Number(q.get("days")) || 30));
    const [numbers, status] = await Promise.all([analytics(app.id, days), reachable(app.url)]);
    return Response.json({ ...numbers, status });
  }
  const [apps, members, groups] = await Promise.all([
    db.externalApp.findMany({ where: { workspaceId: ws.id }, orderBy: { name: "asc" } }),
    db.membership.findMany({ where: { workspaceId: ws.id }, select: { role: true, user: { select: { id: true, name: true, email: true } } } }),
    workspaceGroups(ws.id).catch(() => []),
  ]);
  return Response.json({
    apps: apps.map(publicView),
    members: members.map((m) => ({ id: m.user.id, name: m.user.name, email: m.user.email, role: m.role })),
    groups: groups.map((g) => ({ id: g.id, name: g.name })),
    issuer: issuer(),
  });
}

async function POST_(req: Request) {
  const { user, ws } = await admin();
  const b = ((await req.json().catch(() => null)) ?? {}) as { action?: string; id?: string; app?: ExtInput; which?: "secret" | "key" };
  try {
    switch (b.action) {
      case "create": {
        const r = await createApp(ws.id, user.id, b.app ?? {});
        await audit(ws.id, user.id, "workspace.settings", `Connected the outside app ${r.app.name} (${r.app.url})`);
        return Response.json({ app: publicView(r.app), clientSecret: r.clientSecret, inboundKey: r.inboundKey, webhookSecret: r.webhookSecret }, { status: 201 });
      }
      case "update": {
        const r = await updateApp(ws.id, String(b.id), b.app ?? {});
        await audit(ws.id, user.id, "permissions.changed", `Changed the outside app ${r.app.name}`);
        return Response.json({ app: publicView(r.app), webhookSecret: r.webhookSecret });
      }
      case "rotate":
        return Response.json(await rotate(ws.id, String(b.id), b.which === "key" ? "key" : "secret"));
      case "delete":
        await deleteApp(ws.id, String(b.id));
        await audit(ws.id, user.id, "workspace.settings", `Disconnected an outside app`);
        return Response.json({ ok: true });
      default:
        return Response.json({ error: "Unknown action" }, { status: 400 });
    }
  } catch (e) {
    if (e instanceof ExtError) return Response.json({ error: e.message }, { status: e.status });
    throw e;
  }
}

export const GET = route(GET_);
export const POST = route(POST_);
