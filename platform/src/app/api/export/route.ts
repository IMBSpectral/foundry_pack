import { db } from "@/lib/db";
import { buildExport, EXPORT_PARTS, type ExportPart } from "@/lib/export";
import { route } from "@/lib/route";
import { audit } from "@/lib/workspace-security";
import { currentWorkspace, requireRole, requireUser } from "@/lib/workspace";

/**
 * Settings → Export (owners and admins; works while the subscription is locked).
 *   GET                                              -> { parts, apps }
 *   GET ?download=1&parts=people,apps&format=csv&apps=all|id,id  -> the ZIP
 */
async function GET_(req: Request) {
  const user = await requireUser();
  const ws = await currentWorkspace(user.id);
  await requireRole(user.id, ws.id, ["OWNER", "ADMIN"]);
  const q = new URL(req.url).searchParams;
  if (!q.get("download")) {
    const apps = await db.project.findMany({ where: { workspaceId: ws.id, deletedAt: null }, select: { id: true, name: true }, orderBy: { name: "asc" } });
    return Response.json({ parts: EXPORT_PARTS, apps, workspace: ws.name });
  }
  const known = new Set(EXPORT_PARTS.map((p) => p.id));
  const parts = (q.get("parts") ?? "").split(",").filter((p): p is ExportPart => known.has(p as ExportPart));
  if (!parts.length) return Response.json({ error: "Choose at least one thing to export." }, { status: 400 });
  const appsParam = q.get("apps") ?? "all";
  const { stream, name } = await buildExport(ws.id, {
    parts,
    format: q.get("format") === "json" ? "json" : "csv",
    apps: appsParam === "all" ? "all" : appsParam.split(",").filter(Boolean),
  });
  await audit(ws.id, user.id, "workspace.settings", `Exported data: ${parts.join(", ")}`);
  return new Response(stream, {
    headers: {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${name.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "cache-control": "no-store",
    },
  });
}

export const GET = route(GET_);
