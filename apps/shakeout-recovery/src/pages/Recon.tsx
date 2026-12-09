import { useCallback, useEffect, useState } from "react";
import { api } from "@/kit/cloud";
import { Button, Card, ErrorText, Field, Input, Table, useAction } from "@/kit/ui";
import { addDays, NOT_FOUND, toCsv, type ReconRow } from "@/lib/model";
import { download, pctText, ReconTable, Stat } from "./Common";
import type { Recon } from "./types";

/** Date range + part filter shared by Reconciliation and Analytics. */
function useRecon(days: number) {
  const [f, setF] = useState({ from: "", to: "", part: "" });
  const [res, setRes] = useState<Recon>();
  const load = useAction();
  const search = useCallback(
    (q: typeof f) =>
      load.run(async () => {
        const r = await api<Recon>("recon.get", q);
        setRes(r);
        setF((x) => ({ ...x, from: r.from, to: r.to }));
      }),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );
  useEffect(() => {
    void load.run(async () => {
      const today = (await api<Recon>("recon.get", {})).to;
      await search({ from: addDays(today, -(days - 1)), to: today, part: "" });
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const bar = (extra?: React.ReactNode) => (
    <div className="mb-3 flex flex-wrap items-end gap-2">
      <Field label="From"><Input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} className="w-40" /></Field>
      <Field label="To"><Input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} className="w-40" /></Field>
      <Field label="Part"><Input value={f.part} onChange={(e) => setF({ ...f, part: e.target.value })} placeholder="All parts" className="w-32" /></Field>
      <Button disabled={load.busy} onClick={() => void search(f)}>Show</Button>
      <span className="flex-1" />
      {extra}
    </div>
  );
  return { res, error: load.error, bar };
}

function Totals({ r }: { r: Recon }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
      <Stat label="Estimated pieces" value={r.totals.estimated} hint="Estimate from the pours." />
      <Stat label="Recovered pieces" value={r.totals.recovered} tone="text-emerald-700" />
      <Stat label="Rejected at shakeout" value={r.totals.rejected} />
      <Stat label="Not found" value={r.totals.unaccounted} hint="Estimate − recovered − rejected." />
      <Stat label="Recovery" value={pctText(r.totals.pct)} tone={r.totals.pct !== null && r.totals.pct < r.alertPct ? "text-amber-700" : ""} hint={`${r.totals.lots} lot(s)${r.totals.typed ? `, ${r.totals.typed} typed` : ""} · alert under ${r.alertPct}%`} />
    </div>
  );
}

const reconCols = (label: string) => [
  { key: "key", label },
  { key: "lots", label: "Lots" },
  { key: "estimated", label: "Estimated pieces (estimate)" },
  { key: "recovered", label: "Recovered pieces" },
  { key: "rejected", label: "Rejected pieces" },
  { key: "unaccounted", label: "Not found" },
  { key: "pct", label: "Recovery %" },
  { key: "low", label: "Under alert", value: (r: ReconRow) => (r.low ? "yes" : "") },
];

export function Reconciliation() {
  const { res, error, bar } = useRecon(7);
  const exportCsv = () => res && download(`recovery-by-lot-${res.from}-to-${res.to}.csv`, toCsv(res.by_lot, reconCols("Casting lot")));
  return (
    <div className="space-y-4">
      <Card title="Recovery reconciliation: estimated against actual">
        {bar(<Button tone="outline" disabled={!res?.by_lot.length} onClick={exportCsv}>Export CSV</Button>)}
        <ErrorText>{error}</ErrorText>
        {res && <Totals r={res} />}
      </Card>
      {res && (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="By part"><ReconTable rows={res.by_part} label="Part" /></Card>
            <Card title="By day"><ReconTable rows={res.by_day} label="Shakeout date" /></Card>
          </div>
          <Card title="By casting lot"><ReconTable rows={res.by_lot} label="Casting lot" link /></Card>
          <p className="text-[11px] text-muted-foreground">Estimated pieces are moulds poured × cavities, an estimate. Lots flagged ⚠ recovered less than {res.alertPct}% of the estimate.</p>
        </>
      )}
    </div>
  );
}

function Bars({ rows, alertPct }: { rows: ReconRow[]; alertPct: number }) {
  if (!rows.length) return <p className="py-8 text-center text-sm text-muted-foreground">No casting lots in this range.</p>;
  const max = Math.max(100, ...rows.map((r) => r.pct ?? 0));
  return (
    <div className="space-y-1">
      {rows.map((r) => (
        <div key={r.key} className="flex items-center gap-2 text-xs">
          <span className="w-24 shrink-0 text-muted-foreground">{r.key}</span>
          <div className="relative h-5 flex-1 rounded bg-muted">
            {r.pct !== null && <div className={`h-5 rounded ${r.low ? "bg-amber-500" : "bg-emerald-600"}`} style={{ width: `${(r.pct / max) * 100}%` }} />}
            <div className="absolute inset-y-0 border-l-2 border-dashed border-foreground/40" style={{ left: `${(alertPct / max) * 100}%` }} title={`Alert ${alertPct}%`} />
          </div>
          <span className="w-28 shrink-0 text-right">{pctText(r.pct)} · {r.recovered.toLocaleString()}/{r.estimated.toLocaleString()}</span>
        </div>
      ))}
    </div>
  );
}

export function Analytics() {
  const { res, error, bar } = useRecon(30);
  const lossTotal = res?.loss.reduce((s, l) => s + l.pieces, 0) ?? 0;
  return (
    <div className="space-y-4">
      <Card title="Recovery analytics">
        {bar()}
        <ErrorText>{error}</ErrorText>
        {res && <Totals r={res} />}
      </Card>
      {res && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Recovery % by day">
            <Bars rows={res.by_day} alertPct={res.alertPct} />
            <p className="mt-2 text-[11px] text-muted-foreground">Recovered ÷ estimated pieces for lots shaken out each day. The dashed line is the {res.alertPct}% alert.</p>
          </Card>
          <Card title="Loss against the estimate, by reason">
            <Table
              rows={res.loss}
              rowKey="reason"
              empty="No loss in this range."
              cols={[
                { key: "reason", label: "Reason", render: (r) => <span className={r.reason === NOT_FOUND ? "italic" : ""}>{r.reason}</span> },
                { key: "pieces", label: "Pieces", className: "text-right", render: (r) => r.pieces.toLocaleString() },
                { key: "share", label: "Share", className: "text-right", render: (r) => (lossTotal ? `${Math.round((r.pieces / lossTotal) * 1000) / 10}%` : "—") },
              ]}
            />
            <p className="mt-2 text-[11px] text-muted-foreground">“{NOT_FOUND}” is estimated pieces neither recovered nor rejected.</p>
          </Card>
          <Card title="Recovery % by part" className="lg:col-span-2">
            <Bars rows={res.by_part} alertPct={res.alertPct} />
          </Card>
        </div>
      )}
    </div>
  );
}
