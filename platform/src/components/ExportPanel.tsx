"use client";

import { useEffect, useState } from "react";

type Part = { id: string; label: string; hint: string };
type Data = { parts: Part[]; apps: { id: string; name: string }[]; workspace: string };

/** Settings → Export: pick what to take out and how; downloads one ZIP. */
export default function ExportPanel() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [parts, setParts] = useState<string[]>(["people", "apps", "knowledge"]);
  const [format, setFormat] = useState<"csv" | "json">("csv");
  const [allApps, setAllApps] = useState(true);
  const [apps, setApps] = useState<string[]>([]);
  const muted = { color: "var(--muted)" };

  useEffect(() => {
    fetch("/api/export")
      .then(async (r) => (r.ok ? setData(await r.json()) : setError((await r.json().catch(() => ({}))).error ?? "Only owners and admins can export.")))
      .catch(() => setError("Couldn't load the export options."));
  }, []);

  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const needsApps = parts.includes("apps") || parts.includes("code");
  const href =
    `/api/export?download=1&parts=${parts.join(",")}&format=${format}` + `&apps=${allApps ? "all" : apps.join(",")}`;
  const ready = parts.length > 0 && (!needsApps || allApps || apps.length > 0);

  if (error) return <p className="text-sm" role="alert">{error}</p>;
  if (!data) return <p className="text-sm" style={muted}>Loading…</p>;
  return (
    <div className="space-y-5 text-sm">
      <fieldset className="space-y-2">
        <legend className="mb-1 font-medium">What to export</legend>
        {data.parts.map((p) => (
          <label key={p.id} className="flex items-start gap-2">
            <input type="checkbox" className="mt-1" checked={parts.includes(p.id)} onChange={() => setParts(toggle(parts, p.id))} />
            <span>
              {p.label}
              <span className="block text-xs" style={muted}>
                {p.hint}
              </span>
            </span>
          </label>
        ))}
      </fieldset>

      {needsApps && (
        <fieldset className="space-y-2">
          <legend className="mb-1 font-medium">Which apps</legend>
          <label className="flex items-center gap-2">
            <input type="radio" checked={allApps} onChange={() => setAllApps(true)} /> All apps ({data.apps.length})
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" checked={!allApps} onChange={() => setAllApps(false)} /> Only these:
          </label>
          {!allApps && (
            <div className="grid max-h-56 gap-1 overflow-y-auto pl-6 sm:grid-cols-2">
              {data.apps.map((a) => (
                <label key={a.id} className="flex min-w-0 items-center gap-2">
                  <input type="checkbox" checked={apps.includes(a.id)} onChange={() => setApps(toggle(apps, a.id))} />
                  <span className="truncate">{a.name}</span>
                </label>
              ))}
            </div>
          )}
        </fieldset>
      )}

      <fieldset className="space-y-2">
        <legend className="mb-1 font-medium">Format for tables</legend>
        <label className="flex items-center gap-2">
          <input type="radio" checked={format === "csv"} onChange={() => setFormat("csv")} /> CSV (opens in Excel and Google Sheets)
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" checked={format === "json"} onChange={() => setFormat("json")} /> JSON (for developers and other systems)
        </label>
      </fieldset>

      <div>
        <a
          href={ready ? href : undefined}
          aria-disabled={!ready}
          className="btn-primary inline-block rounded-lg px-4 py-2"
          style={ready ? undefined : { opacity: 0.4, pointerEvents: "none" }}
        >
          Download ZIP
        </a>
        <p className="mt-2 text-xs" style={muted}>
          One ZIP with a folder for each part and a README listing what&apos;s inside. Large file stores can take a few minutes. Exports are recorded in the audit log.
        </p>
      </div>
    </div>
  );
}
