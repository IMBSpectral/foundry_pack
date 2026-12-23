"use client";

import { useEffect, useState } from "react";

type Status = { hasPassword: boolean; setAt: string | null; minLength: number };

/** Settings → Preferences: set a password, or change the one you have. */
export default function PasswordPanel() {
  const [status, setStatus] = useState<Status | null>(null);
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const load = () => fetch("/api/account/password").then((r) => r.json()).then(setStatus).catch(() => undefined);
  useEffect(() => {
    void load();
  }, []);

  function reset() {
    setCurrent("");
    setNext("");
    setConfirm("");
    setError(null);
  }

  async function save() {
    setError(null);
    if (next !== confirm) {
      setError("The two new passwords don't match.");
      return;
    }
    setBusy(true);
    const res = await fetch("/api/account/password", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ current, next }),
    });
    const d = (await res.json().catch(() => ({}))) as { error?: string; signedOutElsewhere?: number };
    setBusy(false);
    if (!res.ok) {
      setError(d.error ?? "Something went wrong.");
      return;
    }
    const n = d.signedOutElsewhere ?? 0;
    setDone(n > 0 ? `Saved. ${n} other ${n === 1 ? "session was" : "sessions were"} signed out.` : "Saved.");
    setOpen(false);
    reset();
    void load();
  }

  if (!status) return null;

  const input = "w-full max-w-sm rounded-lg border bg-transparent px-3 py-2 text-sm";
  const btn = "rounded-lg border px-3 py-2 text-sm font-medium disabled:opacity-50";
  const primary = "rounded-lg px-3 py-2 text-sm font-semibold text-white disabled:opacity-50";

  return (
    <section className="rounded-xl border p-5" style={{ background: "var(--panel)" }}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Password</h2>
          <p className="mt-1 max-w-xl text-sm" style={{ color: "var(--muted)" }}>
            {status.hasPassword
              ? "Sign in with your email and password, as well as by emailed link."
              : "You sign in by emailed link. Set a password if you would rather type one."}
          </p>
        </div>
        <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${status.hasPassword ? "bg-emerald-100 text-emerald-800" : "bg-zinc-100 text-zinc-700"}`}>
          {status.hasPassword ? "Set" : "Not set"}
        </span>
      </div>

      {done && !open && (
        <p className="mt-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{done}</p>
      )}

      {!open ? (
        <button
          type="button"
          className={`${btn} mt-4`}
          onClick={() => {
            setDone(null);
            setOpen(true);
          }}
        >
          {status.hasPassword ? "Change password" : "Set a password"}
        </button>
      ) : (
        <div className="mt-4 space-y-3">
          {status.hasPassword && (
            <div>
              <label className="block text-sm" htmlFor="pw-current">Current password</label>
              <input
                id="pw-current"
                type="password"
                autoComplete="current-password"
                className={`${input} mt-1`}
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
              />
            </div>
          )}
          <div>
            <label className="block text-sm" htmlFor="pw-next">New password</label>
            <input
              id="pw-next"
              type="password"
              autoComplete="new-password"
              className={`${input} mt-1`}
              value={next}
              onChange={(e) => setNext(e.target.value)}
            />
            <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>
              At least {status.minLength} characters. Changing it signs out your other devices.
            </p>
          </div>
          <div>
            <label className="block text-sm" htmlFor="pw-confirm">New password again</label>
            <input
              id="pw-confirm"
              type="password"
              autoComplete="new-password"
              className={`${input} mt-1`}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </div>
          {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
          <div className="flex gap-2">
            <button type="button" className={primary} style={{ background: "var(--accent, #111)" }} disabled={busy || !next} onClick={() => void save()}>
              {busy ? "Saving…" : "Save password"}
            </button>
            <button
              type="button"
              className={btn}
              disabled={busy}
              onClick={() => {
                setOpen(false);
                reset();
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
