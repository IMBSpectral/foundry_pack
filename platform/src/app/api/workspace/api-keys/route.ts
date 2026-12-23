import { requirePerm } from "@/lib/iotx/permissions";
import { requireUser, currentWorkspace, requireRole } from "@/lib/workspace";
import { db } from "@/lib/db";
import { route } from "@/lib/route";
import { audit } from "@/lib/workspace-security";
import { ApiKeyError, createApiKey, listApiKeys, revokeApiKey, SCOPES, setKeyLimit } from "@/lib/api-keys";

const ORIGIN = process.env.EDITOR_ORIGIN ?? "http://localhost:3000";

/** Workspace API keys and the MCP server address (owners and admins). */
async function GET_() {
  const user = await requireUser();
  const ws = await currentWorkspace(user.id);
  await requireRole(user.id, ws.id, ["OWNER", "ADMIN"]);
  await requirePerm(user.id, ws.id, "builder.api_keys");
  // Members are listed so a key can be made to act as one of them: a bot gets
  // its own member account, and the key is capped by that account's role.
  const members = await db.membership.findMany({ where: { workspaceId: ws.id }, select: { userId: true, role: true, user: { select: { name: true, email: true } } } });
  return Response.json({
    keys: await listApiKeys(ws.id),
    scopes: SCOPES,
    mcpUrl: `${ORIGIN}/api/mcp`,
    me: user.id,
    members: members
      .map((m) => ({ userId: m.userId, name: m.user.name, email: m.user.email, role: m.role }))
      .sort((a, b) => (a.email ?? "").localeCompare(b.email ?? "")),
  });
}

/** create {name, scopes, monthlyLimit?} → token shown once · revoke {id} · limit {id, monthlyLimit} */
async function POST_(req: Request) {
  const user = await requireUser();
  const ws = await currentWorkspace(user.id);
  await requireRole(user.id, ws.id, ["OWNER", "ADMIN"]);
  await requirePerm(user.id, ws.id, "builder.api_keys");
  const b = (await req.json().catch(() => ({}))) as { action?: string; id?: string; name?: string; scopes?: string[]; monthlyLimit?: number | null; forUserId?: string };
  try {
    switch (b.action) {
      case "create": {
        // Minting stays with owners and admins. What an owner may choose is who
        // the key acts as: every tool call is then capped by that member's own
        // role, so a bot needs no sign-in of its own and no admin rights.
        let actsAs = user.id;
        let note = "";
        if (b.forUserId && b.forUserId !== user.id) {
          const m = await db.membership.findUnique({ where: { userId_workspaceId: { userId: b.forUserId, workspaceId: ws.id } }, select: { userId: true, user: { select: { email: true } } } });
          if (!m) throw new ApiKeyError("That person isn't in this workspace.", 404);
          actsAs = m.userId;
          note = `, acting as ${m.user.email ?? m.userId}`;
        }
        const k = await createApiKey(ws.id, actsAs, b);
        await audit(ws.id, user.id, "workspace.secret", `Created API key ${b.name} (${(b.scopes ?? []).join(", ")})${note}`);
        return Response.json(k, { status: 201 });
      }
      case "revoke":
        await revokeApiKey(ws.id, b.id ?? "");
        await audit(ws.id, user.id, "workspace.secret", `Revoked an API key`);
        return Response.json({ ok: true });
      case "limit":
        await setKeyLimit(ws.id, b.id ?? "", b.monthlyLimit ?? null);
        return Response.json({ ok: true });
      default:
        return Response.json({ error: "Unknown action" }, { status: 400 });
    }
  } catch (e) {
    if (e instanceof ApiKeyError) return Response.json({ error: e.message }, { status: e.status });
    throw e;
  }
}

export const GET = route(GET_);
export const POST = route(POST_);
