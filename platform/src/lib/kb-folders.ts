import { db } from "./db";
import { canPublish, KbError, sees, type Viewer } from "./kb";

/**
 * Folders in the Knowledge library. Everyone who reads the knowledge base sees the folders;
 * people who can publish make, rename, move and delete them, and move articles in and out.
 * A folder holds articles and other folders. Deleting a folder never deletes articles: what it
 * held moves up to its parent.
 */

const MAX_FOLDERS = 500;
const MAX_DEPTH = 12;

function cleanName(name: unknown) {
  const n = String(name ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
  if (!n) throw new KbError("Give the folder a name.");
  return n;
}

function editor(v: Viewer) {
  if (!canPublish(v)) throw new KbError("Your role can't organise the knowledge base.", 403);
}

async function folder(v: Viewer, id: string) {
  const f = await db.kbFolder.findFirst({ where: { id, workspaceId: v.workspaceId } });
  if (!f) throw new KbError("That folder doesn't exist.", 404);
  return f;
}

/** The folder and its ancestors' ids, nearest first. */
async function ancestry(v: Viewer, id: string | null) {
  const out: string[] = [];
  let at = id;
  for (let i = 0; at && i < MAX_DEPTH + 2; i++) {
    out.push(at);
    at = (await db.kbFolder.findFirst({ where: { id: at, workspaceId: v.workspaceId }, select: { parentId: true } }))?.parentId ?? null;
  }
  return out;
}

export async function listFolders(v: Viewer) {
  return db.kbFolder.findMany({ where: { workspaceId: v.workspaceId }, select: { id: true, name: true, parentId: true }, orderBy: { name: "asc" } });
}

export async function createFolder(v: Viewer, name: unknown, parentId: string | null) {
  editor(v);
  if (parentId) await folder(v, parentId);
  if ((await ancestry(v, parentId)).length >= MAX_DEPTH) throw new KbError(`Folders can go ${MAX_DEPTH} levels deep.`);
  if ((await db.kbFolder.count({ where: { workspaceId: v.workspaceId } })) >= MAX_FOLDERS) throw new KbError(`Up to ${MAX_FOLDERS} folders.`);
  return db.kbFolder.create({ data: { workspaceId: v.workspaceId, name: cleanName(name), parentId }, select: { id: true, name: true, parentId: true } });
}

export async function renameFolder(v: Viewer, id: string, name: unknown) {
  editor(v);
  await folder(v, id);
  return db.kbFolder.update({ where: { id }, data: { name: cleanName(name) }, select: { id: true, name: true, parentId: true } });
}

export async function moveFolder(v: Viewer, id: string, parentId: string | null) {
  editor(v);
  await folder(v, id);
  if (parentId) {
    await folder(v, parentId);
    if ((await ancestry(v, parentId)).includes(id)) throw new KbError("A folder can't go inside itself.");
  }
  return db.kbFolder.update({ where: { id }, data: { parentId }, select: { id: true, name: true, parentId: true } });
}

/** Delete a folder; its articles and folders move up to its parent. */
export async function deleteFolder(v: Viewer, id: string) {
  editor(v);
  const f = await folder(v, id);
  await db.$transaction([
    db.kbDoc.updateMany({ where: { workspaceId: v.workspaceId, folderId: id }, data: { folderId: f.parentId } }),
    db.kbFolder.updateMany({ where: { workspaceId: v.workspaceId, parentId: id }, data: { parentId: f.parentId } }),
    db.kbFolder.delete({ where: { id } }),
  ]);
  return { ok: true };
}

/** Put articles in a folder (null = take them out of any folder). */
export async function moveDocs(v: Viewer, ids: string[], folderId: string | null) {
  editor(v);
  if (folderId) await folder(v, folderId);
  const docs = await db.kbDoc.findMany({ where: { id: { in: ids.slice(0, 200) }, workspaceId: v.workspaceId }, select: { id: true, audience: true, roleIds: true, ownerId: true, status: true } });
  const mine = docs.filter((d) => sees(v, d)).map((d) => d.id);
  if (!mine.length) throw new KbError("That article doesn't exist.", 404);
  // A plain update: moving an article isn't an edit, so it keeps its version and review date.
  await db.kbDoc.updateMany({ where: { id: { in: mine } }, data: { folderId } });
  return { moved: mine.length };
}
