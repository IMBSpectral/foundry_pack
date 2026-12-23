import { createFolder, deleteFolder, listFolders, moveDocs, moveFolder, renameFolder } from "@/lib/kb-folders";
import { KbError } from "@/lib/kb";
import { kbRoute, kbViewer } from "@/lib/kb-http";

/**
 * Knowledge folders.
 * GET -> { folders: [{ id, name, parentId }] }
 * POST { action: "create", name, parentId? } | { action: "rename", id, name } | { action: "move", id, parentId }
 *      { action: "delete", id } (its articles and folders move up a level)
 *      { action: "moveDocs", ids: string[], folderId } (folderId null = out of any folder)
 */
async function GET_() {
  const v = await kbViewer();
  return Response.json({ folders: await listFolders(v) });
}

async function POST_(req: Request) {
  const v = await kbViewer();
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const id = typeof b.id === "string" ? b.id : "";
  const parent = (x: unknown) => (typeof x === "string" && x ? x : null);
  switch (b.action) {
    case "create":
      return Response.json({ folder: await createFolder(v, b.name, parent(b.parentId)) }, { status: 201 });
    case "rename":
      return Response.json({ folder: await renameFolder(v, id, b.name) });
    case "move":
      return Response.json({ folder: await moveFolder(v, id, parent(b.parentId)) });
    case "delete":
      return Response.json(await deleteFolder(v, id));
    case "moveDocs":
      return Response.json(await moveDocs(v, Array.isArray(b.ids) ? b.ids.filter((x): x is string => typeof x === "string") : [], parent(b.folderId)));
    default:
      throw new KbError("Unknown action.");
  }
}

export const GET = kbRoute(GET_);
export const POST = kbRoute(POST_);
