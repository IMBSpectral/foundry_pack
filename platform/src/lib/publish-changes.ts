import fs from "node:fs";
import git from "isomorphic-git";
import { db } from "./db";
import { repoDir } from "./paths";
import { diffCommits } from "./branch-diff";
import { dataExists, openDatabase } from "./cloud";
import { liveId, removesData } from "./cloud-envs";
import { splitStatements } from "./cloud-live-changes";

/**
 * What publishing would change right now, from the record rather than memory: the versions
 * accepted since the live site was published (with their titles and times), the files they change
 * with line counts and diffs, whether anything is still unaccepted, and the database changes the
 * live app hasn't had yet (with the ones publishing holds back because they remove data).
 */
export async function changesSincePublish(projectId: string, opts: { file?: string; patchBudget?: number } = {}) {
  const dir = repoDir(projectId);
  const p = await db.project.findUnique({ where: { id: projectId }, select: { publishedSha: true, publishedAt: true } });
  const main = await git.resolveRef({ fs, dir, ref: "main" }).catch(() => null);
  const head = await git.resolveRef({ fs, dir, ref: "HEAD" }).catch(() => null);
  if (!main) return { published: false, note: "The project has no saved version yet." };

  // Versions on main after the published one, newest first.
  const versions: { sha: string; title: string; at: string }[] = [];
  let found = !p?.publishedSha;
  if (p?.publishedSha) {
    for (const c of await git.log({ fs, dir, ref: "main", depth: 300 })) {
      if (c.oid === p.publishedSha) {
        found = true;
        break;
      }
      versions.push({ sha: c.oid.slice(0, 7), title: c.commit.message.split("\n")[0].slice(0, 160), at: new Date(c.commit.committer.timestamp * 1000).toISOString() });
    }
  }

  // Not in the history: the walk listed everything, which says nothing; the file diff still compares the two.
  if (!found) versions.length = 0;
  const base = p?.publishedSha ?? null;
  const diff = base && base !== main ? await diffCommits(projectId, base, main).catch(() => null) : null;
  const budget = opts.patchBudget ?? 24_000;
  let used = 0;
  const files = (diff?.files ?? []).map((f) => {
    const wanted = opts.file ? f.path === opts.file || f.path.endsWith(`/${opts.file}`) : true;
    let patch: string | null = null;
    if (wanted && f.patch && used < budget) {
      patch = f.patch.slice(0, Math.min(f.patch.length, budget - used));
      used += patch.length;
      if (patch.length < f.patch.length) patch += "\n… (diff cut here; ask for this file alone to see the rest)";
    }
    return { path: f.path, status: f.status, additions: f.additions, deletions: f.deletions, ...(patch ? { patch } : {}) };
  });

  // Database: changes made in the preview that the live app hasn't had.
  let database: { description: string; heldBack: boolean }[] | string = "This app has no backend, or it hasn't been published yet.";
  if (await dataExists(liveId(projectId)).catch(() => false)) {
    type M = { id: string; description: string; sql: string; status: string };
    const all = (d: string) => openDatabase(d).all<M>(`SELECT id, description, sql, status FROM _forge_migrations`).catch(() => [] as M[]);
    const [test, live] = await Promise.all([all(projectId), all(liveId(projectId))]);
    const onLive = new Set(live.filter((m) => m.status === "applied").map((m) => m.id));
    database = test
      .filter((m) => m.status === "applied" && !onLive.has(m.id))
      .map((m) => ({ description: m.description, heldBack: splitStatements(m.sql).some((s) => removesData(s, m.sql)) }));
  }

  return {
    published: !!p?.publishedSha,
    publishedAt: p?.publishedAt?.toISOString() ?? null,
    upToDate: !!p?.publishedSha && p.publishedSha === main,
    ...(p?.publishedSha && !found ? { note: "The published version isn't in the current history (the project was restored to an older version since); the file list compares the two directly." } : {}),
    versionsSincePublish: versions,
    unacceptedChanges: head && head !== main ? "There are changes in an open draft that aren't accepted yet; publishing doesn't include them until they are." : null,
    files,
    database,
  };
}
