import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import JSZip from "jszip";
import { db } from "./db";
import { getCloud, openDatabase } from "./cloud";
import { hasLive, liveId } from "./cloud-envs";
import { FILES_ROOT } from "./files";
import { repoDir } from "./paths";

/**
 * Settings → Export: a company's data as one ZIP, any time (also while the
 * subscription is locked). Admins choose what goes in and the format of
 * table data. Streams, so large file stores don't have to fit in memory.
 */

export type ExportPart = "people" | "hr" | "apps" | "code" | "knowledge" | "files" | "audit";
export type ExportOptions = { parts: ExportPart[]; format: "csv" | "json"; apps: string[] | "all" };

export const EXPORT_PARTS: { id: ExportPart; label: string; hint: string }[] = [
  { id: "people", label: "People", hint: "Members, their roles, departments and groups (CSV)" },
  { id: "hr", label: "HR records", hint: "Employee profiles and leave requests" },
  { id: "apps", label: "App data", hint: "Every table of the apps built in the Builder (the live data once an app is published)" },
  { id: "code", label: "App source code", hint: "Each app's code, as files" },
  { id: "knowledge", label: "Knowledge base", hint: "Every document, as Markdown" },
  { id: "files", label: "Files", hint: "Everything uploaded to Files, in its folders" },
  { id: "audit", label: "Audit log", hint: "Security-relevant changes (CSV)" },
];

const cell = (v: unknown) => {
  if (v === null || v === undefined) return "";
  const s = v instanceof Date ? v.toISOString() : typeof v === "object" ? JSON.stringify(v) : typeof v === "bigint" ? v.toString() : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function toCsv(rows: Record<string, unknown>[], cols?: string[]) {
  const head = cols ?? [...new Set(rows.flatMap((r) => Object.keys(r)))];
  return [head.join(","), ...rows.map((r) => head.map((c) => cell(r[c])).join(","))].join("\r\n") + "\r\n";
}
const json = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x), 2);
const safe = (s: string) => s.replace(/[\\/:*?"<>|\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "untitled";
const SKIP_CODE = /(^|[\\/])(node_modules|\.git|\.builds|\.next|dist|\.snapshots|\.cache)([\\/]|$)|(^|[\\/])\.env(\.[\w.-]+)?$/;

async function addTree(zip: JSZip, dir: string, into: string) {
  const walk = async (d: string, rel: string): Promise<void> => {
    const entries = await fsp.readdir(d, { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (SKIP_CODE.test(r)) continue;
      const full = path.join(d, e.name);
      if (e.isDirectory()) await walk(full, r);
      else if (e.isFile()) zip.file(`${into}/${r}`, fs.createReadStream(full));
    }
  };
  await walk(dir, "");
}

/** The ZIP, as a stream, and a summary written into it (README.txt). */
export async function buildExport(workspaceId: string, opts: ExportOptions) {
  const zip = new JSZip();
  const ws = await db.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { name: true } });
  const notes: string[] = [`Export of "${ws.name}", made ${new Date().toISOString()}.`, ""];
  const table = (name: string, rows: Record<string, unknown>[]) =>
    opts.format === "csv" ? zip.file(`${name}.csv`, toCsv(rows)) : zip.file(`${name}.json`, json(rows));

  if (opts.parts.includes("people")) {
    const members = await db.membership.findMany({
      where: { workspaceId },
      select: { role: true, createdAt: true, user: { select: { name: true, email: true, handle: true } } },
      orderBy: { createdAt: "asc" },
    });
    table("people/members", members.map((m) => ({ name: m.user.name, email: m.user.email, role: m.role, joined: m.createdAt })));
    const depts = await db.department.findMany({ where: { workspaceId } }).catch(() => []);
    if (depts.length) table("people/departments", depts as unknown as Record<string, unknown>[]);
    notes.push(`People: ${members.length} members.`);
  }

  if (opts.parts.includes("hr")) {
    const [profiles, leave] = await Promise.all([
      db.employeeProfile.findMany({ where: { workspaceId } }).catch(() => []),
      db.leaveRequest.findMany({ where: { workspaceId } }).catch(() => []),
    ]);
    table("hr/employee-profiles", profiles as unknown as Record<string, unknown>[]);
    table("hr/leave-requests", leave as unknown as Record<string, unknown>[]);
    notes.push(`HR: ${profiles.length} profiles, ${leave.length} leave requests.`);
  }

  if (opts.parts.includes("apps") || opts.parts.includes("code")) {
    const projects = await db.project.findMany({ where: { workspaceId, deletedAt: null }, select: { id: true, name: true }, orderBy: { name: "asc" } });
    const chosen = opts.apps === "all" ? projects : projects.filter((p) => opts.apps.includes(p.id));
    for (const p of chosen) {
      const folder = `apps/${safe(p.name)} (${p.id.slice(0, 8)})`;
      if (opts.parts.includes("apps") && (await getCloud(p.id).catch(() => null))?.enabled) {
        const live = await hasLive(p.id).catch(() => false);
        const d = openDatabase(live ? liveId(p.id) : p.id);
        const tables = (await d.tables().catch(() => [] as string[])).filter((t) => !/^(_forge_|sqlite_|auth_users$)/i.test(t));
        let rows = 0;
        for (const t of tables) {
          const data = await d.all(`SELECT * FROM "${t.replace(/"/g, '""')}"`).catch(() => []);
          rows += data.length;
          table(`${folder}/data/${safe(t)}`, data as Record<string, unknown>[]);
        }
        // The app's users, without password hashes.
        const users = await d.all("SELECT id, email, created_at FROM auth_users").catch(() => []);
        if (users.length) table(`${folder}/data/_app_users`, users as Record<string, unknown>[]);
        notes.push(`App "${p.name}": ${tables.length} tables, ${rows} rows (${live ? "live" : "test"} data).`);
      }
      if (opts.parts.includes("code")) await addTree(zip, repoDir(p.id), `${folder}/code`);
    }
  }

  if (opts.parts.includes("knowledge")) {
    const docs = await db.kbDoc.findMany({ where: { workspaceId }, select: { title: true, kind: true, body: true, tags: true, updatedAt: true } }).catch(() => []);
    for (const d of docs) zip.file(`knowledge/${safe(d.kind)}/${safe(d.title)}.md`, `# ${d.title}\n\n${d.body}\n`);
    notes.push(`Knowledge base: ${docs.length} documents.`);
  }

  if (opts.parts.includes("files")) {
    const items = await db.fileItem.findMany({ where: { workspaceId, trashedAt: null }, select: { id: true, parentId: true, kind: true, name: true, storageKey: true, ownerId: true } });
    const byId = new Map(items.map((i) => [i.id, i]));
    const owners = new Map((await db.user.findMany({ where: { id: { in: [...new Set(items.map((i) => i.ownerId))] } }, select: { id: true, email: true } })).map((u) => [u.id, u.email]));
    const pathOf = (i: (typeof items)[0]): string => {
      const parts = [safe(i.name)];
      let p = i.parentId ? byId.get(i.parentId) : undefined;
      for (let n = 0; p && n < 50; n++, p = p.parentId ? byId.get(p.parentId) : undefined) parts.unshift(safe(p.name));
      return parts.join("/");
    };
    let count = 0;
    for (const i of items) {
      if (i.kind !== "file" || !i.storageKey) continue;
      const full = path.join(FILES_ROOT, i.storageKey);
      if (!full.startsWith(FILES_ROOT) || !fs.existsSync(full)) continue;
      zip.file(`files/${safe(owners.get(i.ownerId) ?? "unknown")}/${pathOf(i)}`, fs.createReadStream(full));
      count++;
    }
    notes.push(`Files: ${count} files, in a folder per owner.`);
  }

  if (opts.parts.includes("audit")) {
    const events = await db.auditEvent.findMany({ where: { workspaceId }, orderBy: { createdAt: "asc" }, select: { createdAt: true, kind: true, detail: true, actorId: true, projectId: true } });
    table("audit-log", events as unknown as Record<string, unknown>[]);
    notes.push(`Audit log: ${events.length} events.`);
  }

  zip.file("README.txt", notes.join("\r\n") + "\r\n");
  const stream = zip.generateNodeStream({ type: "nodebuffer", streamFiles: true, compression: "DEFLATE", compressionOptions: { level: 6 } });
  return { stream: Readable.toWeb(stream as Readable) as ReadableStream, name: `${safe(ws.name)} export ${new Date().toISOString().slice(0, 10)}.zip` };
}
