"use client";

import { useEffect, useState } from "react";

type Access = { mode: "everyone" | "chosen"; users: string[]; groups: string[]; roles: ("MEMBER" | "VIEWER")[] };
type App = { id: string; name: string; url: string | null; access: Access };
type Member = { id: string; name: string | null; email: string; role: string };
type Data = { suiteLoginOnly: boolean; apps: App[]; members: Member[]; groups: { id: string; name: string }[] };

/** Settings → Company apps: who in the company may use each app built in the Builder. */
export default function CompanyApps() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [draft, setDraft] = useState<Access | null>(null);
  const [saved, setSaved] = useState("");
  const muted = { color: "var(--muted)" };

  const load = () =>
    fetch("/api/workspace/app-access")
      .then(async (r) => (r.ok ? setData(await r.json()) : setError((await r.json().catch(() => ({}))).error ?? "Couldn't load the apps.")))
      .catch(() => setError("Couldn't load the apps."));
  useEffect(() => {
    void load();
  }, []);

  async function save(app: App) {
    if (!draft) return;
    setError("");
    const r = await fetch("/api/workspace/app-access", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ projectId: app.id, access: draft }),
    });
    if (!r.ok) return setError((await r.json().catch(() => ({}))).error ?? "Couldn't save.");
    setSaved(`Saved: ${app.name}.`);
    setOpen(null);
    void load();
  }

  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const summary = (a: Access) =>
    a.mode === "everyone"
      ? "Everyone in the workspace"
      : [
          "Owners and admins",
          ...a.roles.map((r) => (r === "MEMBER" ? "all members" : "all viewers")),
          a.groups.length ? `${a.groups.length} group${a.groups.length === 1 ? "" : "s"}` : "",
          a.users.length ? `${a.users.length} ${a.users.length === 1 ? "person" : "people"}` : "",
        ]
          .filter(Boolean)
          .join(", ");

  if (error && !data) return <p className="text-sm" role="alert">{error}</p>;
  if (!data) return <p className="text-sm" style={muted}>Loading…</p>;

  return (
    <div className="space-y-4">
      <p className="text-xs" style={muted}>
        {data.suiteLoginOnly
          ? "Apps built here sign people in with their suite account only. Each person uses one of your plan's seats, whichever apps they open. Pages that need no sign-in stay open to anyone."
          : "Choose who may sign in to each app with their suite account."}
      </p>
      {saved && <p className="text-xs" role="status">{saved}</p>}
      {error && <p className="text-xs" role="alert" style={{ color: "var(--danger, #dc2626)" }}>{error}</p>}
      {!data.apps.length && <p className="text-sm" style={muted}>No apps with a backend yet. Apps you build with sign-in or data appear here.</p>}
      <ul className="divide-y rounded-xl border">
        {data.apps.map((app) => (
          <li key={app.id} className="p-3 text-sm">
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{app.name}</p>
                <p className="truncate text-xs" style={muted}>
                  {summary(app.access)}
                  {app.url ? (
                    <>
                      {" · "}
                      <a href={app.url} target="_blank" rel="noreferrer" className="underline">
                        Open
                      </a>
                    </>
                  ) : (
                    " · not published"
                  )}
                </p>
              </div>
              <button
                className="rounded-lg border px-2.5 py-1 text-xs"
                onClick={() => {
                  setSaved("");
                  setOpen(open === app.id ? null : app.id);
                  setDraft({ ...app.access });
                }}
                aria-expanded={open === app.id}
              >
                {open === app.id ? "Close" : "Access"}
              </button>
            </div>
            {open === app.id && draft && (
              <div className="mt-3 space-y-3 text-xs">
                <fieldset className="flex flex-wrap gap-4">
                  <legend className="sr-only">Who may use {app.name}</legend>
                  <label className="flex items-center gap-1.5">
                    <input type="radio" checked={draft.mode === "everyone"} onChange={() => setDraft({ ...draft, mode: "everyone" })} />
                    Everyone in the workspace
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input type="radio" checked={draft.mode === "chosen"} onChange={() => setDraft({ ...draft, mode: "chosen" })} />
                    Only the people I choose
                  </label>
                </fieldset>
                {draft.mode === "chosen" && (
                  <>
                    <p style={muted}>Owners and admins always have access.</p>
                    <div className="flex flex-wrap gap-4">
                      {(["MEMBER", "VIEWER"] as const).map((r) => (
                        <label key={r} className="flex items-center gap-1.5">
                          <input type="checkbox" checked={draft.roles.includes(r)} onChange={() => setDraft({ ...draft, roles: toggle(draft.roles, r) as Access["roles"] })} />
                          Every {r === "MEMBER" ? "member" : "viewer"}
                        </label>
                      ))}
                    </div>
                    {data.groups.length > 0 && (
                      <div>
                        <p className="mb-1 font-medium">Groups</p>
                        <div className="flex flex-wrap gap-x-4 gap-y-1">
                          {data.groups.map((g) => (
                            <label key={g.id} className="flex items-center gap-1.5">
                              <input type="checkbox" checked={draft.groups.includes(g.id)} onChange={() => setDraft({ ...draft, groups: toggle(draft.groups, g.id) })} />
                              {g.name}
                            </label>
                          ))}
                        </div>
                      </div>
                    )}
                    <div>
                      <p className="mb-1 font-medium">People</p>
                      <div className="grid max-h-56 gap-1 overflow-y-auto sm:grid-cols-2">
                        {data.members
                          .filter((m) => m.role !== "OWNER" && m.role !== "ADMIN")
                          .map((m) => (
                            <label key={m.id} className="flex min-w-0 items-center gap-1.5">
                              <input type="checkbox" checked={draft.users.includes(m.id)} onChange={() => setDraft({ ...draft, users: toggle(draft.users, m.id) })} />
                              <span className="truncate">{m.name ? `${m.name} (${m.email})` : m.email}</span>
                            </label>
                          ))}
                      </div>
                    </div>
                  </>
                )}
                <button onClick={() => void save(app)} className="btn-primary rounded-lg px-3 py-1.5">
                  Save access
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
