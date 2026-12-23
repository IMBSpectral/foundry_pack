"use client";

import { useCallback, useEffect, useState } from "react";

type Row = { id: string; userId: string; name: string | null; email: string; device: string; ip: string | null; lastSeenAt: string | null; waiting: boolean; me: boolean };

function ago(iso: string | null) {
  if (!iso) return "before tracking began";
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (m < 2) return "active now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}

/** Members → Signed in now: where people are signed in; admins can sign anyone out. */
export default function SignedInNow() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [note, setNote] = useState("");
  const muted = { color: "var(--muted)" };

  const load = useCallback(() => {
    fetch("/api/workspace/sessions")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setRows(d?.sessions ?? null))
      .catch(() => undefined);
  }, []);
  useEffect(load, [load]);

  async function signOut(body: { userId?: string; sessionId?: string }, who: string) {
    if (!confirm(`Sign ${who} out?`)) return;
    const r = await fetch("/api/workspace/sessions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    setNote(r.ok ? `Signed ${who} out.` : (d.error ?? "Couldn't sign them out."));
    load();
  }

  if (!rows) return null;
  return (
    <section className="mt-8 space-y-2">
      <h2 className="text-sm font-medium">Signed in now</h2>
      <p className="text-xs" style={muted}>
        Each account can be signed in on one device at a time. A sign-in idle for 12 hours ends on its own.
      </p>
      {note && (
        <p className="text-xs" role="status">
          {note}
        </p>
      )}
      {!rows.length ? (
        <p className="text-xs" style={muted}>
          Nobody is signed in.
        </p>
      ) : (
        <ul className="divide-y rounded-xl border text-xs">
          {rows.map((s) => (
            <li key={s.id} className="flex items-center gap-3 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">
                  {s.name ?? s.email}
                  {s.me && <span style={muted}> (you)</span>}
                </p>
                <p className="truncate" style={muted}>
                  {s.device}
                  {s.ip ? ` · ${s.ip}` : ""} · {s.waiting ? "waiting to sign in (signed in elsewhere)" : ago(s.lastSeenAt)}
                </p>
              </div>
              {!s.me && (
                <button className="rounded-lg border px-2 py-1" onClick={() => void signOut({ sessionId: s.id }, `${s.name ?? s.email} (${s.device})`)}>
                  Sign out
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
