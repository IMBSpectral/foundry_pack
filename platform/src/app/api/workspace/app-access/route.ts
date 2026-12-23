import { db } from "@/lib/db";
import { getCloud, updateCloud, type AppAccess } from "@/lib/cloud";
import { workspaceGroups } from "@/lib/members-extra";
import { siteUrl } from "@/lib/publish";
import { route } from "@/lib/route";
import { forgetAppMembers, suiteLoginOnly } from "@/lib/suite-access";
import { audit } from "@/lib/workspace-security";
import { currentWorkspace, requireRole, requireUser } from "@/lib/workspace";

/** Settings → Company apps: the workspace's Builder apps with a backend, and who may use each. */
async function GET_() {
  const user = await requireUser();
  const ws = await currentWorkspace(user.id);
  await requireRole(user.id, ws.id, ["OWNER", "ADMIN"]);
  const projects = await db.project.findMany({
    where: { workspaceId: ws.id, deletedAt: null },
    select: { id: true, name: true, subdomain: true, customDomain: true, publishedAt: true },
    orderBy: { name: "asc" },
  });
  const apps = [];
  for (const p of projects) {
    const cfg = await getCloud(p.id).catch(() => null);
    if (!cfg?.enabled) continue;
    apps.push({
      id: p.id,
      name: p.name,
      url: p.publishedAt ? (p.customDomain ? `https://${p.customDomain}` : siteUrl(p.subdomain)) : null,
      access: cfg.access ?? { mode: "everyone", users: [], groups: [], roles: [] },
    });
  }
  const members = await db.membership.findMany({
    where: { workspaceId: ws.id },
    select: { role: true, user: { select: { id: true, name: true, email: true } } },
    orderBy: { createdAt: "asc" },
  });
  const groups = (await workspaceGroups(ws.id).catch(() => [])).map((g) => ({ id: g.id, name: g.name }));
  return Response.json({
    suiteLoginOnly: suiteLoginOnly(),
    apps,
    members: members.map((m) => ({ id: m.user.id, name: m.user.name, email: m.user.email, role: m.role })),
    groups,
  });
}

async function POST_(req: Request) {
  const user = await requireUser();
  const ws = await currentWorkspace(user.id);
  await requireRole(user.id, ws.id, ["OWNER", "ADMIN"]);
  const b = ((await req.json().catch(() => null)) ?? {}) as { projectId?: string; access?: Partial<AppAccess> };
  const project = b.projectId ? await db.project.findFirst({ where: { id: b.projectId, workspaceId: ws.id, deletedAt: null }, select: { id: true, name: true } }) : null;
  if (!project) return Response.json({ error: "That app isn't in this workspace." }, { status: 404 });
  const a = b.access ?? {};
  const memberIds = new Set((await db.membership.findMany({ where: { workspaceId: ws.id }, select: { userId: true } })).map((m) => m.userId));
  const groupIds = new Set((await workspaceGroups(ws.id).catch(() => [])).map((g) => g.id));
  const next: AppAccess = {
    mode: a.mode === "chosen" ? "chosen" : "everyone",
    users: [...new Set((a.users ?? []).filter((u) => memberIds.has(String(u))))].slice(0, 2000),
    groups: [...new Set((a.groups ?? []).filter((g) => groupIds.has(String(g))))].slice(0, 200),
    roles: [...new Set((a.roles ?? []).filter((r) => r === "MEMBER" || r === "VIEWER"))],
  };
  await updateCloud(project.id, (c) => {
    c.access = next;
  });
  forgetAppMembers();
  await audit(
    ws.id,
    user.id,
    "permissions.changed",
    next.mode === "everyone"
      ? `${project.name}: everyone in the workspace can use it`
      : `${project.name}: chosen people only (${next.users.length} people, ${next.groups.length} groups${next.roles.length ? `, every ${next.roles.map((r) => r.toLowerCase()).join(" and ")}` : ""})`,
  );
  return Response.json({ ok: true, access: next });
}

export const GET = route(GET_);
export const POST = route(POST_);
