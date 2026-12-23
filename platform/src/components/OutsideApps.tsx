"use client";

import { useCallback, useEffect, useState } from "react";

type Access = { mode: "everyone" | "chosen"; users: string[]; groups: string[]; roles: string[] };
type App = { id: string; name: string; url: string; description: string | null; embed: boolean; showInSidebar: boolean; clientId: string; redirectUris: string[]; access: Access; siteKey: string; hasWebhook: boolean };
type Data = { apps: App[]; members: { id: string; name: string | null; email: string; role: string }[]; groups: { id: string; name: string }[]; issuer: string };
type Stats = {
  days: number;
  views: number;
  visitors: number;
  byDay: { day: string; views: number; errors: number }[];
  pages: { path: string; views: number }[];
  referrers: { referrer: string; views: number }[];
  errors: { message: string; count: number }[];
  events: { name: string; count: number }[];
  loadMs: number | null;
  devices: { device: string; views: number }[];
  recentEvents: { type: string; title: string | null; createdAt: string }[];
  status: { up: boolean; status: number | null; ms: number; framable: boolean };
};
type Secrets = { clientSecret?: string; inboundKey?: string; webhookSecret?: string | null };

const muted = { color: "var(--muted)" };
const input = "w-full rounded-lg border bg-transparent px-2 py-1.5 text-sm";

function Code({ children }: { children: string }) {
  return (
    <div className="relative">
      <pre className="overflow-x-auto rounded-lg border p-2 text-[11.5px] leading-relaxed" style={{ background: "var(--panel)" }}>
        {children}
      </pre>
      <button className="absolute right-1.5 top-1.5 rounded border px-1.5 text-[11px]" style={{ background: "var(--panel)" }} onClick={() => void navigator.clipboard?.writeText(children)}>
        Copy
      </button>
    </div>
  );
}

/** Settings → Outside apps: connect web apps and websites to the suite. */
export default function OutsideApps() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: "", url: "", redirect: "", webhook: "", embed: false });
  const [secrets, setSecrets] = useState<(Secrets & { name: string }) | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(() => {
    fetch("/api/workspace/external-apps", { cache: "no-store" })
      .then(async (r) => (r.ok ? setData(await r.json()) : setError((await r.json().catch(() => ({}))).error ?? "Only owners and admins can manage outside apps.")))
      .catch(() => setError("Couldn't load outside apps."));
  }, []);
  useEffect(load, [load]);

  async function post(body: Record<string, unknown>) {
    setError("");
    const r = await fetch("/api/workspace/external-apps", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      setError(d.error ?? "That didn't work.");
      return null;
    }
    load();
    return d;
  }

  if (error && !data) return <p className="text-sm" role="alert">{error}</p>;
  if (!data) return <p className="text-sm" style={muted}>Loading…</p>;

  return (
    <div className="space-y-4 text-sm">
      <p className="text-xs" style={muted}>
        Bring the company&apos;s other web apps and websites into the suite: people sign in to them with their suite account (so each uses one licensed seat), open
        them from the sidebar, and see their visits, errors and events here. They can also send the suite events and receive the suite&apos;s.
      </p>
      {error && <p className="text-xs" role="alert" style={{ color: "#b91c1c" }}>{error}</p>}

      {secrets && (
        <section className="space-y-2 rounded-xl border p-3" style={{ borderColor: "#f59e0b" }}>
          <p className="font-medium">Copy these now for {secrets.name}. They won&apos;t be shown again.</p>
          {secrets.clientSecret && (
            <>
              <p className="text-xs">Sign-in client secret</p>
              <Code>{secrets.clientSecret}</Code>
            </>
          )}
          {secrets.inboundKey && (
            <>
              <p className="text-xs">Key for sending events to the suite</p>
              <Code>{secrets.inboundKey}</Code>
            </>
          )}
          {secrets.webhookSecret && (
            <>
              <p className="text-xs">Webhook signing secret (check the x-forge-signature header with it)</p>
              <Code>{secrets.webhookSecret}</Code>
            </>
          )}
          <button className="rounded-lg border px-2.5 py-1 text-xs" onClick={() => setSecrets(null)}>
            I&apos;ve saved them
          </button>
        </section>
      )}

      {!adding ? (
        <button className="btn-primary rounded-lg px-3 py-1.5" onClick={() => setAdding(true)}>
          Connect an app
        </button>
      ) : (
        <section className="space-y-3 rounded-xl border p-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs">Name<input className={input} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="HRM, Website, Shop…" /></label>
            <label className="text-xs">Address<input className={input} value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://hrm.company.com" /></label>
            <label className="text-xs sm:col-span-2">
              Sign-in return address (optional: only if the app will sign people in with the suite)
              <input className={input} value={form.redirect} onChange={(e) => setForm({ ...form, redirect: e.target.value })} placeholder="https://hrm.company.com/auth/callback" />
            </label>
            <label className="text-xs sm:col-span-2">
              Webhook (optional: the suite sends its events here, signed)
              <input className={input} value={form.webhook} onChange={(e) => setForm({ ...form, webhook: e.target.value })} placeholder="https://hrm.company.com/api/iotx-events" />
            </label>
            <label className="flex items-center gap-2 text-xs sm:col-span-2">
              <input type="checkbox" checked={form.embed} onChange={(e) => setForm({ ...form, embed: e.target.checked })} /> Open inside a suite tab (if the site allows it; otherwise it opens in a new window)
            </label>
          </div>
          <div className="flex gap-2">
            <button
              className="btn-primary rounded-lg px-3 py-1.5"
              onClick={async () => {
                const d = await post({ action: "create", app: { name: form.name, url: form.url, redirectUris: form.redirect ? [form.redirect] : [], webhookUrl: form.webhook || null, embed: form.embed } });
                if (d) {
                  setSecrets({ name: d.app.name, clientSecret: d.clientSecret, inboundKey: d.inboundKey, webhookSecret: d.webhookSecret });
                  setAdding(false);
                  setForm({ name: "", url: "", redirect: "", webhook: "", embed: false });
                  setOpen(d.app.id);
                }
              }}
            >
              Connect
            </button>
            <button className="rounded-lg border px-3 py-1.5" onClick={() => setAdding(false)}>
              Cancel
            </button>
          </div>
        </section>
      )}

      {!data.apps.length && !adding && <p className="text-xs" style={muted}>No outside apps yet.</p>}
      <ul className="space-y-2">
        {data.apps.map((a) => (
          <li key={a.id} className="rounded-xl border">
            <button className="flex w-full items-center gap-3 p-3 text-left" onClick={() => setOpen(open === a.id ? null : a.id)} aria-expanded={open === a.id}>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{a.name}</span>
                <span className="block truncate text-xs" style={muted}>
                  {a.url} · {a.access.mode === "everyone" ? "everyone" : "chosen people"}
                  {a.redirectUris.length ? " · suite sign-in" : ""}
                  {a.hasWebhook ? " · webhook" : ""}
                </span>
              </span>
              <span className="text-xs">{open === a.id ? "Close" : "Open"}</span>
            </button>
            {open === a.id && <AppPanel app={a} data={data} post={post} onSecrets={(s) => setSecrets({ ...s, name: a.name })} />}
          </li>
        ))}
      </ul>
    </div>
  );
}

function AppPanel({ app, data, post, onSecrets }: { app: App; data: Data; post: (b: Record<string, unknown>) => Promise<Record<string, unknown> | null>; onSecrets: (s: Secrets) => void }) {
  const [tab, setTab] = useState<"stats" | "connect" | "access" | "settings">("stats");
  const [stats, setStats] = useState<Stats | null>(null);
  const [days, setDays] = useState(30);
  const [access, setAccess] = useState<Access>(app.access);
  const [edit, setEdit] = useState({ name: app.name, url: app.url, redirect: app.redirectUris.join("\n"), embed: app.embed, showInSidebar: app.showInSidebar, webhook: "" });
  const [note, setNote] = useState("");
  const origin = data.issuer;

  useEffect(() => {
    if (tab !== "stats") return;
    setStats(null);
    fetch(`/api/workspace/external-apps?view=analytics&id=${app.id}&days=${days}`, { cache: "no-store" })
      .then((r) => r.json())
      .then(setStats)
      .catch(() => undefined);
  }, [tab, days, app.id]);

  const toggle = (l: string[], v: string) => (l.includes(v) ? l.filter((x) => x !== v) : [...l, v]);
  const max = Math.max(1, ...(stats?.byDay.map((d) => d.views) ?? [1]));

  return (
    <div className="space-y-3 border-t p-3">
      <div className="flex flex-wrap gap-1 text-xs">
        {(["stats", "connect", "access", "settings"] as const).map((t) => (
          <button key={t} className={`rounded-lg border px-2.5 py-1 ${tab === t ? "font-semibold" : ""}`} style={tab === t ? { background: "var(--panel)" } : undefined} onClick={() => setTab(t)}>
            {t === "stats" ? "Analytics" : t === "connect" ? "How to connect" : t === "access" ? "Who can use it" : "Settings"}
          </button>
        ))}
      </div>
      {note && <p className="text-xs" role="status">{note}</p>}

      {tab === "stats" &&
        (!stats ? (
          <p className="text-xs" style={muted}>Loading…</p>
        ) : (
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <span style={{ color: stats.status.up ? "#15803d" : "#b91c1c" }}>
                ● {stats.status.up ? `Up (${stats.status.ms} ms)` : "Not answering"}
              </span>
              <select className="rounded border bg-transparent px-1.5 py-0.5" value={days} onChange={(e) => setDays(Number(e.target.value))}>
                {[1, 7, 30, 90].map((d) => (
                  <option key={d} value={d}>
                    Last {d === 1 ? "24 hours" : `${d} days`}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                ["Page views", stats.views],
                ["Visitors", stats.visitors],
                ["Errors", stats.errors.reduce((s, e) => s + e.count, 0)],
                ["Avg. load", stats.loadMs ? `${(stats.loadMs / 1000).toFixed(2)} s` : "—"],
              ].map(([k, v]) => (
                <div key={k} className="rounded-lg border p-2">
                  <div style={muted}>{k}</div>
                  <div className="text-lg font-semibold">{v}</div>
                </div>
              ))}
            </div>
            {stats.byDay.length > 0 && (
              <div className="flex h-24 items-end gap-0.5" aria-label="Page views by day">
                {stats.byDay.map((d) => (
                  <div key={d.day} title={`${d.day}: ${d.views} views, ${d.errors} errors`} className="flex-1 rounded-t" style={{ height: `${Math.max(3, (d.views / max) * 100)}%`, background: d.errors ? "#f97316" : "var(--accent, #6d4aff)" }} />
                ))}
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <List title="Top pages" rows={stats.pages.map((p) => [p.path, p.views])} />
              <List title="Errors" rows={stats.errors.map((e) => [e.message, e.count])} empty="No errors reported." />
              <List title="Events" rows={stats.events.map((e) => [e.name, e.count])} empty='None yet: iotx("event", "Signed up")' />
              <List title="Came from" rows={stats.referrers.map((r) => [r.referrer, r.views])} />
            </div>
            {stats.recentEvents.length > 0 && <List title="Sent to the suite" rows={stats.recentEvents.map((e) => [`${e.title ?? e.type} (${e.type})`, new Date(e.createdAt).toLocaleString()])} />}
            {!stats.views && !stats.recentEvents.length && <p style={muted}>Nothing reported yet. Add the script from &ldquo;How to connect&rdquo; to the app&apos;s pages.</p>}
          </div>
        ))}

      {tab === "connect" && (
        <div className="space-y-3 text-xs">
          <div>
            <p className="font-medium">1. Analytics: add to every page, before &lt;/body&gt;</p>
            <Code>{`<script defer src="${origin}/ext/analytics.js" data-key="${app.siteKey}"></script>`}</Code>
            <p style={muted}>Custom events: {`window.iotx && iotx("event", "Order placed", { value: 4999 })`}</p>
          </div>
          <div>
            <p className="font-medium">2. Sign in with the suite (OpenID Connect)</p>
            <Code>{`Issuer / discovery: ${origin}/.well-known/openid-configuration\nClient ID:          ${app.clientId}\nClient secret:      (shown once when connected; make a new one in Settings)\nScopes:             openid email profile\nReturn address:     ${app.redirectUris[0] ?? "(add one in Settings)"}`}</Code>
            <p style={muted}>Most frameworks have this built in (NextAuth/Auth.js, Passport, Django allauth, Laravel Socialite, Spring Security, Keycloak brokering). The ID token carries email, name, and iotx_role.</p>
          </div>
          <div>
            <p className="font-medium">3. Send events to the suite</p>
            <Code>{`curl -X POST ${origin}/api/ext/${app.id}/events \\\n  -H "Authorization: Bearer <app key>" -H "Content-Type: application/json" \\\n  -d '{"type":"order.created","title":"Order #123 from Acme","data":{"amount":4999}}'`}</Code>
            <p style={muted}>They appear here, reach Settings → Events destinations as external.&lt;type&gt;, and can start workflows.</p>
          </div>
          <div>
            <p className="font-medium">4. Receive the suite&apos;s events</p>
            <p style={muted}>Set a webhook in Settings below. Each event is POSTed as JSON with x-forge-timestamp and x-forge-signature (sha256 HMAC of &quot;timestamp.body&quot;).</p>
          </div>
          <div>
            <p className="font-medium">5. Read and write suite data</p>
            <p style={muted}>Use an API key from Settings → API &amp; MCP (it can act as a bot member), for the REST API or the MCP server.</p>
          </div>
        </div>
      )}

      {tab === "access" && (
        <div className="space-y-2 text-xs">
          <label className="flex items-center gap-1.5"><input type="radio" checked={access.mode === "everyone"} onChange={() => setAccess({ ...access, mode: "everyone" })} /> Everyone in the workspace</label>
          <label className="flex items-center gap-1.5"><input type="radio" checked={access.mode === "chosen"} onChange={() => setAccess({ ...access, mode: "chosen" })} /> Only the people I choose (owners and admins always)</label>
          {access.mode === "chosen" && (
            <>
              <div className="flex flex-wrap gap-4">
                {["MEMBER", "VIEWER"].map((r) => (
                  <label key={r} className="flex items-center gap-1.5"><input type="checkbox" checked={access.roles.includes(r)} onChange={() => setAccess({ ...access, roles: toggle(access.roles, r) })} /> Every {r.toLowerCase()}</label>
                ))}
                {data.groups.map((g) => (
                  <label key={g.id} className="flex items-center gap-1.5"><input type="checkbox" checked={access.groups.includes(g.id)} onChange={() => setAccess({ ...access, groups: toggle(access.groups, g.id) })} /> {g.name}</label>
                ))}
              </div>
              <div className="grid max-h-48 gap-1 overflow-y-auto sm:grid-cols-2">
                {data.members.filter((m) => m.role !== "OWNER" && m.role !== "ADMIN").map((m) => (
                  <label key={m.id} className="flex min-w-0 items-center gap-1.5"><input type="checkbox" checked={access.users.includes(m.id)} onChange={() => setAccess({ ...access, users: toggle(access.users, m.id) })} /><span className="truncate">{m.name ? `${m.name} (${m.email})` : m.email}</span></label>
                ))}
              </div>
            </>
          )}
          <button className="btn-primary rounded-lg px-3 py-1.5" onClick={async () => (await post({ action: "update", id: app.id, app: { access } })) && setNote("Access saved.")}>
            Save access
          </button>
        </div>
      )}

      {tab === "settings" && (
        <div className="space-y-3 text-xs">
          <div className="grid gap-3 sm:grid-cols-2">
            <label>Name<input className={input} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></label>
            <label>Address<input className={input} value={edit.url} onChange={(e) => setEdit({ ...edit, url: e.target.value })} /></label>
            <label className="sm:col-span-2">Sign-in return addresses (one per line)<textarea className={input} rows={2} value={edit.redirect} onChange={(e) => setEdit({ ...edit, redirect: e.target.value })} /></label>
            <label className="sm:col-span-2">
              Webhook address {app.hasWebhook ? "(one is set; enter a new one to replace it, or clear it below)" : "(none)"}
              <input className={input} value={edit.webhook} onChange={(e) => setEdit({ ...edit, webhook: e.target.value })} placeholder="https://…" />
            </label>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={edit.embed} onChange={(e) => setEdit({ ...edit, embed: e.target.checked })} /> Open inside a suite tab</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={edit.showInSidebar} onChange={(e) => setEdit({ ...edit, showInSidebar: e.target.checked })} /> Show in the sidebar</label>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              className="btn-primary rounded-lg px-3 py-1.5"
              onClick={async () => {
                const d = await post({
                  action: "update",
                  id: app.id,
                  app: { name: edit.name, url: edit.url, redirectUris: edit.redirect.split(/\s+/).filter(Boolean), embed: edit.embed, showInSidebar: edit.showInSidebar, ...(edit.webhook ? { webhookUrl: edit.webhook } : {}) },
                });
                if (d) {
                  setNote("Saved.");
                  if (d.webhookSecret) onSecrets({ webhookSecret: d.webhookSecret as string });
                }
              }}
            >
              Save
            </button>
            {app.hasWebhook && <button className="rounded-lg border px-3 py-1.5" onClick={async () => (await post({ action: "update", id: app.id, app: { webhookUrl: null } })) && setNote("Webhook removed.")}>Remove webhook</button>}
            <button className="rounded-lg border px-3 py-1.5" onClick={async () => { const d = await post({ action: "rotate", id: app.id, which: "secret" }); if (d) onSecrets({ clientSecret: d.clientSecret as string }); }}>New sign-in secret</button>
            <button className="rounded-lg border px-3 py-1.5" onClick={async () => { const d = await post({ action: "rotate", id: app.id, which: "key" }); if (d) onSecrets({ inboundKey: d.inboundKey as string }); }}>New event key</button>
            <button className="rounded-lg border px-3 py-1.5" style={{ color: "#b91c1c" }} onClick={async () => confirm(`Disconnect ${app.name}? Its analytics and events here are deleted.`) && (await post({ action: "delete", id: app.id }))}>Disconnect</button>
          </div>
        </div>
      )}
    </div>
  );
}

function List({ title, rows, empty }: { title: string; rows: [string, string | number][]; empty?: string }) {
  return (
    <div>
      <p className="mb-1 font-medium">{title}</p>
      {rows.length ? (
        <ul className="divide-y rounded-lg border">
          {rows.map(([k, v], i) => (
            <li key={i} className="flex gap-2 px-2 py-1">
              <span className="min-w-0 flex-1 truncate" title={k}>{k}</span>
              <span style={{ color: "var(--muted)" }}>{v}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p style={{ color: "var(--muted)" }}>{empty ?? "—"}</p>
      )}
    </div>
  );
}
