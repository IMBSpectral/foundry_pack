import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/kit/cloud";
import { Button, Card, cx, ErrorText, Field, Input, Table, useAction } from "@/kit/ui";
import { addDays, type PvaRow } from "@/lib/model";
import { fmtDay, Stat } from "./common";

type Result = { from: string; to: string; rows: PvaRow[]; moulding: { connected: boolean; error: string | null }; pouring: { connected: boolean; error: string | null } };

function SourceNote({ name, s }: { name: string; s?: { connected: boolean; error: string | null } }) {
  if (!s) return null;
  if (!s.connected) return <p className="text-xs text-muted-foreground">{name} isn't connected: its column shows “not connected”.</p>;
  if (s.error) return <p className="text-xs text-red-700">{name} couldn't be read: {s.error}</p>;
  return <p className="text-xs text-emerald-700">{name} connected.</p>;
}

/** Actual against planned: red when short of plan, amber when more than planned. */
function Gap({ actual, planned }: { actual: number | null; planned: number }) {
  if (actual === null) return <span className="text-xs text-muted-foreground">not connected</span>;
  const gap = actual - planned;
  return (
    <span className={cx(gap < 0 ? "font-medium text-red-700" : gap > 0 ? "text-amber-700" : "text-emerald-700")}>
      {actual.toLocaleString()}
      {gap !== 0 && <span className="ml-1 text-[11px]">({gap > 0 ? "+" : ""}{gap.toLocaleString()})</span>}
    </span>
  );
}

export function PlanActual() {
  const [range, setRange] = useState({ from: "", to: "" });
  const [r, setR] = useState<Result>();
  const load = useAction();
  const run = useCallback((from: string, to: string) => load.run(async () => setR(await api<Result>("pva.get", { from, to }))), []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    void api<{ today: string }>("summary").then((s) => {
      const from = addDays(s.today, -6);
      setRange({ from, to: s.today });
      void run(from, s.today);
    }, (e) => load.setError((e as Error).message));
  }, [run]); // eslint-disable-line react-hooks/exhaustive-deps

  const totals = useMemo(() => {
    const rows = r?.rows ?? [];
    const sum = (f: (x: PvaRow) => number | null) => (rows.some((x) => f(x) !== null) ? rows.reduce((s, x) => s + (f(x) ?? 0), 0) : null);
    return { planned: sum((x) => x.planned_moulds), moulded: r?.moulding.connected && !r.moulding.error ? sum((x) => x.moulded) : null, poured: r?.pouring.connected && !r.pouring.error ? sum((x) => x.poured) : null, est: r?.pouring.connected && !r.pouring.error ? sum((x) => x.est_pieces) : null };
  }, [r]);
  const pct = (a: number | null, p: number | null) => (a === null || !p ? "—" : `${Math.round((a / p) * 100)}%`);

  return (
    <div className="space-y-4">
      <Card title="Plan vs actual">
        <div className="flex flex-wrap items-end gap-2">
          <Field label="From"><Input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></Field>
          <Field label="To"><Input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></Field>
          <Button disabled={load.busy || !range.from || !range.to} onClick={() => void run(range.from, range.to)}>Show</Button>
        </div>
        <div className="mt-3 space-y-0.5">
          <SourceNote name="Moulding (moulds made)" s={r?.moulding} />
          <SourceNote name="Pouring (moulds poured)" s={r?.pouring} />
          <p className="text-xs text-muted-foreground">Planned is the approved plan only. Pieces from Pouring are an estimate (moulds poured × cavities).</p>
        </div>
        <div className="mt-2"><ErrorText>{load.error}</ErrorText></div>
      </Card>

      {r && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Planned moulds" value={totals.planned?.toLocaleString() ?? "0"} />
          <Stat label="Moulded" value={totals.moulded === null ? "—" : `${totals.moulded.toLocaleString()} · ${pct(totals.moulded, totals.planned)}`} />
          <Stat label="Poured" value={totals.poured === null ? "—" : `${totals.poured.toLocaleString()} · ${pct(totals.poured, totals.planned)}`} />
          <Stat label="Estimated pieces poured" value={totals.est === null ? "—" : totals.est.toLocaleString()} />
        </div>
      )}

      {r && (
        <Card title={`${fmtDay(r.from)} – ${fmtDay(r.to)}`}>
          <Table
            rows={r.rows.map((x) => ({ ...x, id: `${x.date}|${x.part_no}` }))}
            empty="Nothing planned, moulded or poured in these dates."
            cols={[
              { key: "date", label: "Date", className: "whitespace-nowrap", render: (x) => fmtDay(x.date) },
              { key: "part_no", label: "Part", render: (x) => <span className="font-medium">{x.part_no}</span> },
              { key: "planned_moulds", label: "Planned moulds", className: "text-right", render: (x) => x.planned_moulds.toLocaleString() },
              { key: "planned_pieces", label: "Planned pieces", className: "text-right", render: (x) => x.planned_pieces.toLocaleString() },
              { key: "moulded", label: "Moulded (06)", className: "text-right", render: (x) => (r.moulding.error ? <span className="text-xs text-red-700">error</span> : <Gap actual={x.moulded} planned={x.planned_moulds} />) },
              { key: "poured", label: "Poured (10)", className: "text-right", render: (x) => (r.pouring.error ? <span className="text-xs text-red-700">error</span> : <Gap actual={x.poured} planned={x.planned_moulds} />) },
              { key: "est_pieces", label: "Pieces (estimate, 10)", className: "text-right", render: (x) => (x.est_pieces === null || r.pouring.error ? "—" : <span className="text-muted-foreground">~{x.est_pieces.toLocaleString()}</span>) },
            ]}
          />
        </Card>
      )}
    </div>
  );
}
