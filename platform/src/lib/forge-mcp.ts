import { effective, keyForMode } from "./iotx/permissions";
import { keyLabel } from "./iotx/manifests";
import { getBrand } from "./brand";
import { db } from "./db";
import { PROTOCOL_VERSION } from "./mcp";
import { projectAccess } from "./workspace";
import { visibleTo } from "./projects";
import { enqueueTurn } from "./turns";
import { assertCredits, InsufficientCredits, SpendLimitReached } from "./credits";
import { getCloud, readOnlyQuery } from "./cloud";
import { PublishBlocked, publishProject, siteUrl } from "./publish";
import { ApiKeyError, assertKeyBudget, authenticate, requireScope } from "./api-keys";
import { createDoc as kbCreate, getDoc as kbGet, KINDS as KB_KINDS, search as kbSearch, updateDoc as kbUpdate, viewer as kbViewer } from "./kb";
import { fileBytes, listFiles, uploadFile } from "./files";
import { runCheckHooks } from "./event-destinations";

/**
 * Forge as an MCP server: Claude Desktop/Code, Cursor and other MCP clients
 * work with a workspace's projects using a workspace API key. Tool calls can
 * edit projects, deploy apps, query databases and use credits, each within
 * the key's scopes and the key owner's own access.
 */

type Key = NonNullable<Awaited<ReturnType<typeof authenticate>>>;
type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: { name?: string; arguments?: Record<string, unknown> } };

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, required });
/** Tools that only read. MCP clients may run these without asking the user first. */
const RO = { annotations: { readOnlyHint: true } };
const TOOLS = [
  { name: "list_projects", description: "List the workspace's projects you can see, newest first.", inputSchema: obj({ query: { type: "string", description: "Filter by name" } }), ...RO },
  {
    name: "get_project",
    description: "A project's details: description, published URL, Cloud status and its latest builds.",
    inputSchema: obj({ projectId: { type: "string" } }, ["projectId"]),
    ...RO,
  },
  {
    name: "send_message",
    description:
      "Send an instruction to a project's agent, as if typed in its chat. Build mode changes the app and uses credits; ask mode only answers. Returns a buildId to follow with get_build.",
    inputSchema: obj(
      { projectId: { type: "string" }, message: { type: "string" }, mode: { type: "string", enum: ["build", "ask", "plan"], default: "build" } },
      ["projectId", "message"],
    ),
  },
  { name: "get_build", description: "A build's status, the agent's reply and the credits it used.", inputSchema: obj({ buildId: { type: "string" } }, ["buildId"]), ...RO },
  {
    name: "query_database",
    description: "Run a read-only SQL SELECT on a project's {brand} Cloud database (SQLite, or PostgreSQL for projects that use it). At most 100 rows.",
    inputSchema: obj({ projectId: { type: "string" }, sql: { type: "string" } }, ["projectId", "sql"]),
    ...RO,
  },
  { name: "publish_project", description: "Publish the project's current version to its live URL (runs the pre-publish checks).", inputSchema: obj({ projectId: { type: "string" } }, ["projectId"]) },
  {
    name: "list_unfinished",
    description:
      "Work left half-done in this workspace, to answer \"what did I leave unfinished?\": roadmaps with tasks still open, " +
      "builds that failed, drafts built but never merged or reverted, paused queues with work waiting, and projects changed " +
      "since they were last published. Every item says what would finish it. The newest 25 of each kind.",
    inputSchema: obj({
      projectId: { type: "string", description: "Only this project" },
      limit: { type: "number", description: "How many projects to look at, most recently updated first (default 25, max 50)" },
    }),
    ...RO,
  },
  {
    name: "kb_search",
    description:
      "Search the workspace's knowledge base \u2014 SOPs, policies, processes, product notes, FAQs. Returns the matching " +
      "passages with the id of the article each came from. Use it before acting, to find how something is meant to be done here.",
    inputSchema: obj({ query: { type: "string" }, limit: { type: "number", description: "Passages to return (default 8, max 20)" } }, ["query"]),
    ...RO,
  },
  { name: "kb_read", description: "One knowledge base article in full, by id.", inputSchema: obj({ docId: { type: "string" } }, ["docId"]), ...RO },
  {
    name: "kb_write",
    description:
      "Add a knowledge base article, or change one that exists (pass docId). Needs the owner's role to allow writing articles.",
    inputSchema: obj({
      docId: { type: "string", description: "Change this article; leave it out to add a new one" },
      title: { type: "string" },
      body: { type: "string", description: "Markdown" },
      kind: { type: "string", enum: [...KB_KINDS] },
      tags: { type: "array", items: { type: "string" } },
    }),
  },
  {
    name: "files_list",
    description: "List or search the workspace's files and folders. With no arguments, the top of the owner's files.",
    inputSchema: obj({ search: { type: "string", description: "Find by name" }, folderId: { type: "string", description: "Open this folder" } }),
    ...RO,
  },
  {
    name: "files_read",
    description: "Read a text file's contents by id: text, Markdown, CSV, JSON, YAML, code and similar. Not for PDFs, images or Office files.",
    inputSchema: obj({ fileId: { type: "string" } }, ["fileId"]),
    ...RO,
  },
  {
    name: "files_write",
    description: "Save text as a new file in the workspace's files. Needs the owner's role to allow uploading.",
    inputSchema: obj({ name: { type: "string", description: "File name, with its extension" }, content: { type: "string" }, folderId: { type: "string", description: "Put it in this folder" } }, ["name", "content"]),
  },
  {
    name: "retry_build",
    description:
      "Run a failed or cancelled build's instruction again, in the same project and chat, in the mode it used. " +
      "A build-mode retry uses credits. Returns a new buildId to follow with get_build.",
    inputSchema: obj({ buildId: { type: "string" } }, ["buildId"]),
  },
];

const text = (t: string, isError = false) => ({ content: [{ type: "text", text: t }], ...(isError ? { isError: true } : {}) });
const json = (v: unknown) => text(JSON.stringify(v, null, 2));

// Which files come back as text. Bytes of a PDF or an image would be noise to a
// model, so those are refused with their type named rather than mangled.
const TEXT_NAME = /\.(txt|md|markdown|csv|tsv|json|ya?ml|xml|html?|css|js|mjs|cjs|ts|tsx|jsx|py|rb|go|rs|java|c|h|cpp|sh|bash|sql|log|ini|cfg|conf|toml|env)$/i;
const textLike = (type: string, name: string) =>
  type.startsWith("text/") || /json|xml|yaml|csv|javascript|typescript|markdown/i.test(type) || TEXT_NAME.test(name);
const mimeFor = (name: string) =>
  /\.md$/i.test(name) ? "text/markdown"
  : /\.csv$/i.test(name) ? "text/csv"
  : /\.json$/i.test(name) ? "application/json"
  : /\.html?$/i.test(name) ? "text/html"
  : "text/plain";

/** A project's roadmap (Project.tasks): [{ title, status: todo | in_progress | blocked | done }]. */
function roadmap(v: unknown): { title: string; status: string }[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((t) => {
    const o = t as { title?: unknown; status?: unknown };
    return typeof o?.title === "string" && typeof o?.status === "string" ? [{ title: o.title, status: o.status }] : [];
  });
}

async function project(key: Key, id: unknown, need: "view" | "edit" = "view") {
  const p = typeof id === "string" ? await db.project.findFirst({ where: { id, workspaceId: key.workspaceId, deletedAt: null } }) : null;
  const access = p ? await projectAccess(key.createdById, p) : null;
  if (!p || !access) throw new ApiKeyError("Project not found in this workspace.", 404);
  if (need === "edit" && access === "view") throw new ApiKeyError("The key's owner can only view this project.", 403);
  return p;
}

/** IOTx Suite: an API key acts with its creator's permissions (and needs "API keys and MCP"). */
async function perm(key: Key, ...keys: string[]) {
  const e = await effective(key.createdById, key.workspaceId);
  for (const k of ["builder.api_keys", ...keys]) {
    if (!e?.keys.includes(k)) throw new ApiKeyError(`The key owner's role doesn't include "${keyLabel(k).replace(/\bIOTx\b/g, getBrand().shortName)}". Ask an admin to turn it on.`, 403);
  }
}

async function callTool(key: Key, name: string, a: Record<string, unknown>) {
  await perm(key);
  switch (name) {
    case "list_projects": {
      requireScope(key, "read");
      const q = typeof a.query === "string" ? a.query.trim() : "";
      const rows = await db.project.findMany({
        where: {
          workspaceId: key.workspaceId,
          deletedAt: null,
          ...(q ? { name: { contains: q, mode: "insensitive" as const } } : {}),
          ...(await visibleTo(key.createdById, key.workspaceId)),
        },
        orderBy: { updatedAt: "desc" },
        take: 50,
        select: { id: true, name: true, description: true, updatedAt: true, publishedSha: true, subdomain: true },
      });
      return json(rows.map((p) => ({ id: p.id, name: p.name, description: p.description, updatedAt: p.updatedAt, url: p.publishedSha ? siteUrl(p.subdomain) : null })));
    }
    case "get_project": {
      requireScope(key, "read");
      const p = await project(key, a.projectId);
      const builds = await db.build.findMany({ where: { projectId: p.id }, orderBy: { createdAt: "desc" }, take: 5, select: { id: true, status: true, mode: true, creditsUsed: true, createdAt: true } });
      const cloud = await getCloud(p.id);
      return json({ id: p.id, name: p.name, description: p.description, url: p.publishedSha ? siteUrl(p.subdomain) : null, cloud: !!cloud?.enabled, builds });
    }
    case "send_message": {
      const mode = a.mode === "ask" || a.mode === "plan" ? a.mode : "build";
      requireScope(key, mode === "build" ? "build" : "read");
      await perm(key, keyForMode(mode));
      const p = await project(key, a.projectId, "edit");
      const message = typeof a.message === "string" ? a.message.trim() : "";
      if (!message) throw new ApiKeyError("Send a message.");
      if (mode === "build") await assertKeyBudget(key);
      try {
        await assertCredits(p.workspaceId, { userId: key.createdById, projectId: p.id });
      } catch (e) {
        if (e instanceof InsufficientCredits || e instanceof SpendLimitReached) throw new ApiKeyError(e.message, 402);
        throw e;
      }
      const turn = await enqueueTurn({ projectId: p.id, userId: key.createdById, content: message.slice(0, 20_000), mode, messageMode: "api" });
      await db.build.update({ where: { id: turn.buildId }, data: { apiKeyId: key.id } });
      return json({ buildId: turn.buildId, status: "QUEUED", note: "Follow it with get_build." });
    }
    case "get_build": {
      requireScope(key, "read");
      const b = typeof a.buildId === "string" ? await db.build.findUnique({ where: { id: a.buildId } }) : null;
      if (!b) throw new ApiKeyError("Build not found.", 404);
      await project(key, b.projectId);
      const reply = b.messageId ? await db.message.findUnique({ where: { id: b.messageId }, select: { content: true } }) : null;
      return json({ id: b.id, status: b.status, mode: b.mode, creditsUsed: b.creditsUsed, error: b.error, reply: reply?.content.slice(0, 8000) ?? "" });
    }
    case "query_database": {
      requireScope(key, "database");
      await perm(key, "builder.cloud.rows");
      const p = await project(key, a.projectId);
      if (!(await getCloud(p.id))?.enabled) throw new ApiKeyError(`This project has no ${getBrand().shortName} Cloud database.`);
      const sql = typeof a.sql === "string" ? a.sql.trim().replace(/;\s*$/, "") : "";
      if (!/^(select|with)\b/i.test(sql) || sql.includes(";")) throw new ApiKeyError("Only a single SELECT statement is allowed.");
      // The connection is read-only as well, so a sneaky write still fails.
      const rows = await readOnlyQuery(p.id, `SELECT * FROM (${sql}) AS q LIMIT 100`);
      return json(rows);
    }
    case "publish_project": {
      requireScope(key, "deploy");
      await perm(key, "builder.publish");
      const p = await project(key, a.projectId, "edit");
      const ws = await db.workspace.findUniqueOrThrow({ where: { id: p.workspaceId }, select: { publishRequiresApproval: true } });
      const m = await db.membership.findUnique({ where: { userId_workspaceId: { userId: key.createdById, workspaceId: p.workspaceId } }, select: { role: true } });
      if (ws.publishRequiresApproval && m?.role !== "OWNER" && m?.role !== "ADMIN") {
        throw new ApiKeyError(`Publishing in this workspace needs an admin's approval. Request it in ${getBrand().name}.`, 403);
      }
      if (await db.build.count({ where: { projectId: p.id, status: { in: ["QUEUED", "RUNNING"] } } })) {
        throw new ApiKeyError("Wait for the agent to finish before publishing.", 409);
      }
      const verdict = await runCheckHooks(p.workspaceId, "publish", { projectId: p.id, projectName: p.name, by: "api-key:" + key.name });
      if (!verdict.allow) throw new ApiKeyError(verdict.reason ?? "A workspace check stopped this publish.", 403);
      try {
        const r = await publishProject(p.id);
        return json({ url: r.url, sha: r.sha });
      } catch (e) {
        if (e instanceof PublishBlocked) return text(`Publishing was blocked by checks: ${JSON.stringify(e.result).slice(0, 2000)}`, true);
        throw e;
      }
    }
    case "list_unfinished": {
      requireScope(key, "read");
      const only = typeof a.projectId === "string" ? a.projectId : null;
      if (only) await project(key, only);
      const limit = Math.min(Math.max(Math.trunc(Number(a.limit) || 25), 1), 50);
      const projects = await db.project.findMany({
        where: {
          workspaceId: key.workspaceId,
          deletedAt: null,
          ...(only ? { id: only } : {}),
          ...(await visibleTo(key.createdById, key.workspaceId)),
        },
        orderBy: { updatedAt: "desc" },
        take: only ? 1 : limit,
        select: { id: true, name: true, tasks: true, queuePaused: true, publishedSha: true, publishedAt: true },
      });
      const ids = projects.map((p) => p.id);
      const named = new Map(projects.map((p) => [p.id, p.name] as const));
      const empty = { roadmaps: [], failedBuilds: [], draftsWaiting: [], pausedQueues: [], unpublished: [] };
      if (!ids.length) return json({ summary: "No projects to look at.", ...empty });

      const paused = projects.filter((p) => p.queuePaused).map((p) => p.id);
      const [failed, drafts, waiting, shipped] = await Promise.all([
        db.build.findMany({
          where: { projectId: { in: ids }, status: "FAILED", undone: false },
          orderBy: { createdAt: "desc" },
          take: 25,
          select: { id: true, projectId: true, mode: true, error: true, createdAt: true },
        }),
        db.draft.findMany({
          where: { projectId: { in: ids }, status: "READY", mergedAt: null, revertedAt: null },
          orderBy: { createdAt: "desc" },
          take: 25,
          select: { id: true, projectId: true, name: true, branch: true, createdAt: true, seenBy: true },
        }),
        db.build.groupBy({ by: ["projectId"], where: { projectId: { in: paused }, status: "QUEUED" }, _count: { _all: true } }),
        // Bounded, then reduced to the newest per project: an unbounded distinct
        // would pull every successful build these projects ever had.
        db.build.findMany({
          where: { projectId: { in: ids }, status: "SUCCEEDED", sha: { not: null } },
          orderBy: { createdAt: "desc" },
          take: 200,
          select: { projectId: true, sha: true, createdAt: true },
        }),
      ]);

      const roadmaps = projects.flatMap((p) => {
        const list = roadmap(p.tasks);
        const left = list.filter((t) => t.status !== "done");
        if (!left.length) return [];
        const titles = (status: string) =>
          left
            .filter((t) => t.status === status)
            .map((t) => t.title)
            .slice(0, 10);
        return [
          {
            projectId: p.id,
            project: p.name,
            done: list.length - left.length,
            total: list.length,
            inProgress: titles("in_progress"),
            blocked: titles("blocked"),
            todo: titles("todo"),
            nextStep: 'send_message in build mode: "Continue the roadmap \u2014 take the next unfinished task."',
          },
        ];
      });

      const newest = new Map<string, { sha: string | null; createdAt: Date }>();
      for (const b of shipped) if (!newest.has(b.projectId)) newest.set(b.projectId, { sha: b.sha, createdAt: b.createdAt });
      const unpublished = projects.flatMap((p) => {
        const n = newest.get(p.id);
        // Only projects that were published once and have changed since: a project
        // never published yet is not half-done work, it just has not shipped.
        if (!p.publishedSha || !n || n.sha === p.publishedSha) return [];
        return [{ projectId: p.id, project: p.name, builtAt: n.createdAt, publishedAt: p.publishedAt, nextStep: "publish_project" }];
      });

      const out = {
        roadmaps,
        failedBuilds: failed.map((b) => ({
          buildId: b.id,
          projectId: b.projectId,
          project: named.get(b.projectId) ?? "",
          mode: b.mode,
          failedAt: b.createdAt,
          error: b.error?.slice(0, 500) ?? null,
          nextStep: "retry_build",
        })),
        draftsWaiting: drafts.map((d) => ({
          draftId: d.id,
          projectId: d.projectId,
          project: named.get(d.projectId) ?? "",
          name: d.name,
          branch: d.branch,
          builtAt: d.createdAt,
          seen: d.seenBy.length > 0,
          nextStep: `Open the project in ${getBrand().name} to merge or revert this draft.`,
        })),
        pausedQueues: waiting
          .filter((g) => g._count._all > 0)
          .map((g) => ({
            projectId: g.projectId,
            project: named.get(g.projectId) ?? "",
            queued: g._count._all,
            nextStep: `Unpause the project's queue in ${getBrand().name}.`,
          })),
        unpublished,
      };
      const parts = [
        out.roadmaps.length ? `${out.roadmaps.length} roadmap(s) with tasks open` : "",
        out.failedBuilds.length ? `${out.failedBuilds.length} failed build(s)` : "",
        out.draftsWaiting.length ? `${out.draftsWaiting.length} draft(s) waiting` : "",
        out.pausedQueues.length ? `${out.pausedQueues.length} paused queue(s)` : "",
        out.unpublished.length ? `${out.unpublished.length} project(s) changed since publishing` : "",
      ].filter(Boolean);
      return json({ summary: parts.length ? parts.join(", ") : "Nothing left half-done.", ...out });
    }
    case "kb_search": {
      requireScope(key, "kb");
      await perm(key, "read.view");
      const q = typeof a.query === "string" ? a.query.trim() : "";
      if (!q) throw new ApiKeyError("Give something to search for.");
      const limit = Math.min(Math.max(Math.trunc(Number(a.limit) || 8), 1), 20);
      // logGap would record this as a question the knowledge base failed to
      // answer. An agent casting about is not the same as a person stuck.
      const hits = await kbSearch(await kbViewer(key.createdById, key.workspaceId), q, { limit, logGap: false });
      return json(hits.map((h) => ({ docId: h.docId, title: h.title, kind: h.kind, heading: h.heading, updatedAt: h.updatedAt, text: h.text.slice(0, 2000) })));
    }
    case "kb_read": {
      requireScope(key, "kb");
      await perm(key, "read.view");
      const d = await kbGet(await kbViewer(key.createdById, key.workspaceId), String(a.docId ?? ""));
      return json({ id: d.id, title: d.title, kind: d.kind, tags: d.tags, status: d.status, audience: d.audience, version: d.version, stale: d.stale, updatedAt: d.updatedAt, body: d.body });
    }
    case "kb_write": {
      requireScope(key, "kb");
      await perm(key, "read.publish");
      const v = await kbViewer(key.createdById, key.workspaceId);
      const title = typeof a.title === "string" ? a.title.trim() : "";
      const body = typeof a.body === "string" ? a.body : "";
      const kind = typeof a.kind === "string" ? a.kind : undefined;
      const tags = Array.isArray(a.tags) ? a.tags.filter((t): t is string => typeof t === "string").slice(0, 20) : undefined;
      const docId = typeof a.docId === "string" ? a.docId.trim() : "";
      if (docId) {
        const d = await kbUpdate(v, docId, { ...(title ? { title } : {}), ...(body ? { body } : {}), ...(kind ? { kind } : {}), ...(tags ? { tags } : {}) });
        return json({ docId: d.id, title: d.title, version: d.version, updated: true });
      }
      if (!title || !body) throw new ApiKeyError("A new article needs a title and a body.");
      const d = await kbCreate(v, { title, body, ...(kind ? { kind } : {}), ...(tags ? { tags } : {}) });
      return json({ docId: d.id, title: d.title, created: true });
    }
    case "files_list": {
      requireScope(key, "files");
      const search = typeof a.search === "string" ? a.search.trim() : "";
      const folder = typeof a.folderId === "string" && a.folderId ? a.folderId : null;
      const r = await listFiles(key.createdById, key.workspaceId, { ...(search ? { search } : {}), ...(folder ? { folder } : {}) });
      return json({
        folder: r.folder,
        path: r.crumbs.map((c) => c.name).join("/"),
        items: r.items.map((i) => ({ id: i.id, kind: i.kind, name: i.name, size: i.size, mime: i.mime, updatedAt: i.updatedAt, readableAsText: i.kind === "file" && textLike(i.mime ?? "", i.name) })),
      });
    }
    case "files_read": {
      requireScope(key, "files");
      const f = await fileBytes(key.createdById, key.workspaceId, String(a.fileId ?? ""));
      if (!textLike(f.type, f.name)) throw new ApiKeyError(`${f.name} is ${f.type}, which cannot be read as text. Ask for it to be shared another way.`, 415);
      const body = f.data.toString("utf8");
      const MAX = 100_000;
      return json({ name: f.name, type: f.type, bytes: f.data.length, truncated: body.length > MAX, content: body.slice(0, MAX) });
    }
    case "files_write": {
      requireScope(key, "files");
      const name = typeof a.name === "string" ? a.name.trim() : "";
      const content = typeof a.content === "string" ? a.content : "";
      if (!name) throw new ApiKeyError("Name the file.");
      if (!content) throw new ApiKeyError("The file would be empty.");
      if (content.length > 5_000_000) throw new ApiKeyError("Write up to 5 MB of text here.", 413);
      const out = await uploadFile(key.createdById, key.workspaceId, new File([content], name, { type: mimeFor(name) }), typeof a.folderId === "string" && a.folderId ? a.folderId : null);
      return json({ fileId: out.id, name: out.name, size: out.size });
    }
    case "retry_build": {
      const b = typeof a.buildId === "string" ? await db.build.findUnique({ where: { id: a.buildId }, select: { id: true, projectId: true, status: true, mode: true, messageId: true } }) : null;
      if (!b) throw new ApiKeyError("Build not found.", 404);
      const p = await project(key, b.projectId, "edit");
      if (b.status !== "FAILED" && b.status !== "CANCELLED") {
        throw new ApiKeyError(`That build is ${b.status}; only a failed or cancelled build can be run again.`, 409);
      }
      const mode = b.mode === "ask" || b.mode === "plan" || b.mode === "design" ? b.mode : "build";
      requireScope(key, mode === "ask" || mode === "plan" ? "read" : "build");
      await perm(key, keyForMode(mode));
      // build.messageId is the agent's reply; the instruction is the user's
      // message just before it, in the same chat.
      const reply = b.messageId ? await db.message.findUnique({ where: { id: b.messageId }, select: { createdAt: true, chatId: true } }) : null;
      const asked = reply
        ? await db.message.findFirst({
            where: { projectId: b.projectId, role: "USER", chatId: reply.chatId, createdAt: { lte: reply.createdAt } },
            orderBy: { createdAt: "desc" },
            select: { content: true },
          })
        : null;
      const instruction = asked?.content.trim() ?? "";
      if (!instruction) throw new ApiKeyError("The instruction behind that build is gone. Use send_message instead.", 409);
      if (mode !== "ask" && mode !== "plan") await assertKeyBudget(key);
      try {
        await assertCredits(p.workspaceId, { userId: key.createdById, projectId: p.id });
      } catch (e) {
        if (e instanceof InsufficientCredits || e instanceof SpendLimitReached) throw new ApiKeyError(e.message, 402);
        throw e;
      }
      const turn = await enqueueTurn({ projectId: p.id, userId: key.createdById, content: instruction.slice(0, 20_000), mode, messageMode: "api" });
      await db.build.update({ where: { id: turn.buildId }, data: { apiKeyId: key.id } });
      return json({
        buildId: turn.buildId,
        status: "QUEUED",
        retryOf: b.id,
        mode,
        instruction: instruction.slice(0, 500),
        note: p.queuePaused ? "The project's queue is paused, so this waits until it is unpaused." : "Follow it with get_build.",
      });
    }
    default:
      throw new ApiKeyError(`Unknown tool ${name}`);
  }
}

const HEADERS = { "content-type": "application/json", "access-control-allow-origin": "*" };

export async function handleForgeMcp(req: Request): Promise<Response> {
  const key = await authenticate(req.headers.get("authorization"));
  if (!key) {
    return new Response(JSON.stringify({ error: `A ${getBrand().name} API key is required (Settings → API & MCP).` }), {
      status: 401,
      headers: { ...HEADERS, "www-authenticate": 'Bearer realm="forge-mcp"' },
    });
  }
  if (req.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
  const msg = (await req.json().catch(() => null)) as Rpc | null;
  if (!msg?.method) return new Response(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }), { status: 400, headers: HEADERS });
  if (msg.id === undefined || msg.id === null) return new Response(null, { status: 202 });
  const reply = (result: unknown) => new Response(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result }), { headers: HEADERS });

  switch (msg.method) {
    case "initialize": {
      const ws = await db.workspace.findUnique({ where: { id: key.workspaceId }, select: { name: true } });
      return reply({
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: `${getBrand().shortName} (${ws?.name ?? "workspace"})`, version: "1.0" },
        instructions: `Work with this ${getBrand().name} workspace's projects. list_unfinished finds work left half-done and says what would finish each item. kb_search is the place to look up how this company does something before you act. send_message in build mode changes apps and uses credits; follow builds with get_build.`,
      });
    }
    case "ping":
      return reply({});
    case "tools/list":
      return reply({ tools: TOOLS.filter((t) => toolAllowed(key, t.name)).map((t) => ({ ...t, description: t.description.replace("{brand}", getBrand().shortName) })) });
    case "tools/call":
      try {
        return reply(await callTool(key, String(msg.params?.name ?? ""), (msg.params?.arguments ?? {}) as Record<string, unknown>));
      } catch (e) {
        return reply(text(e instanceof Error ? e.message : "The tool failed.", true));
      }
    default:
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: `Method not found: ${msg.method}` } }), { headers: HEADERS });
  }
}

/** Only tools the key's scopes allow are listed. */
function toolAllowed(key: Key, tool: string) {
  const need: Record<string, string> = {
    list_projects: "read",
    get_project: "read",
    get_build: "read",
    list_unfinished: "read",
    // Both of these check the real scope per call, from the mode they run in.
    send_message: "read",
    retry_build: "read",
    query_database: "database",
    publish_project: "deploy",
    kb_search: "kb",
    kb_read: "kb",
    kb_write: "kb",
    files_list: "files",
    files_read: "files",
    files_write: "files",
  };
  return key.scopes.includes(need[tool] ?? "read");
}
