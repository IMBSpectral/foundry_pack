"use client";

import { useEffect, useState } from "react";

type State = { held: boolean; email?: string; others?: { device: string; lastSeenAt: string | null }[] };

function ago(iso: string | null) {
  if (!iso) return "earlier";
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (m < 2) return "just now";
  if (m < 60) return `${m} minutes ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} hour${h === 1 ? "" : "s"} ago` : `${Math.round(h / 24)} days ago`;
}

/** The two ways on: sign out on the other device and continue, or prove it's you with an emailed code. */
export default function SignedInElsewhere({ next }: { next: string }) {
  const [st, setSt] = useState<State | null>(null);
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/session-hold")
      .then((r) => r.json())
      .then((d: State) => {
        if (d.held) setSt(d);
        else window.location.href = next;
      })
      .catch(() => undefined);
  }, [next]);

  async function act(action: string, extra: Record<string, string> = {}) {
    setBusy(true);
    setError(null);
    const r = await fetch("/api/session-hold", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, ...extra }) });
    const d = (await r.json().catch(() => ({}))) as { error?: string };
    setBusy(false);
    if (!r.ok) {
      setError(d.error ?? "That didn't work. Try again.");
      return false;
    }
    return true;
  }

  if (!st) return <p className="si-muted">Checking…</p>;
  return (
    <div className="si-sso">
      <ul style={{ margin: "6px 0 14px", paddingLeft: 18, fontSize: 14 }}>
        {(st.others ?? []).map((o, i) => (
          <li key={i}>
            <strong>{o.device}</strong>, last active {ago(o.lastSeenAt)}
          </li>
        ))}
      </ul>
      <p style={{ fontSize: 14, margin: "0 0 8px" }}>Sign out on that device, then continue here:</p>
      <button
        className="si-btn si-btn-main"
        disabled={busy}
        onClick={async () => {
          if (await act("continue")) window.location.href = next;
        }}
      >
        I&rsquo;ve signed out there, continue
      </button>
      <p style={{ fontSize: 14, margin: "18px 0 8px" }}>Not near it? We&rsquo;ll email a code to {st.email}. Using it signs out the other device.</p>
      {!sent ? (
        <button className="si-btn" disabled={busy} onClick={async () => setSent(await act("send"))}>
          Email me a code
        </button>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (await act("verify", { code })) window.location.href = next;
          }}
        >
          <label htmlFor="hold-code">Code from the email</label>
          <div>
            <input
              id="hold-code"
              autoFocus
              autoComplete="one-time-code"
              inputMode="numeric"
              placeholder="123456"
              maxLength={7}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              style={{ letterSpacing: "0.3em", fontSize: 18 }}
            />
            <button className="si-btn si-btn-main" style={{ width: "auto" }} disabled={busy || !code.trim()}>
              {busy ? "Checking…" : "Verify"}
            </button>
          </div>
          <button
            type="button"
            onClick={() => void act("send")}
            disabled={busy}
            style={{ marginTop: 10, background: "none", border: 0, padding: 0, color: "#6d5dfc", cursor: "pointer", fontSize: 13.5 }}
          >
            Send a new code
          </button>
        </form>
      )}
      {error && (
        <p className="si-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
