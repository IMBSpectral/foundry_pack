import { useCallback, useEffect, useState } from "react";
import { api } from "@/kit/cloud";
import { Button, Card, ErrorText, Field, Input, Select, Table, useAction } from "@/kit/ui";
import { addDays, STAGE_LABEL, STAGES, type DefectCode } from "@/lib/model";
import { Stat } from "./Common";

type Res = {
  from: string;
  to: string;
  lots: number;
  includeOpen: boolean;
  totals: { inspected: number; accepted: number; rejected: number; rework: number };
  pareto: { code: string; count: number; pct: number; cum_pct: number }[];
  byPart: { part_no: string; inspected: number; accepted: number; rejected: number; rework: number; rejection_pct: number; rework_pct: number }[];
  byDefect: { code: string; count: number; rate_pct: number }[];
  defectCodes: DefectCode[];
};

export function Analytics() {
  const [f, setF] = useState({ from: "", to: "", stage: "", include_open: false });
  const [r, setR] = useState<Res>();
  const load = useAction();
  const run = useCallback((q: typeof f) => load.run(async () => {
    const x = await api<Res>("analytics.get", q);
    setR(x);
    setF((y) => ({ ...y, from: x.from, to: x.to }));
  }), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    void load.run(async () => {
      const today = (await api<Res>("analytics.get", {})).to;
      await run({ from: addDays(today, -29), to: today, stage: "", include_open: false });
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const desc = (code: string) => r?.defectCodes.find((d) => d.code.toUpperCase() === code.toUpperCase())?.description ?? "";
  const max = Math.max(1, ...(r?.pareto.map((p) => p.count) ?? [1]));
  const rate = r && r.totals.inspected ? Math.round((r.totals.rejected / r.totals.inspected) * 1000) / 10 : 0;
  return (
    <div className="space-y-4">
      <Card title="Quality analytics">
        <div className="flex flex-wrap items-end gap-2">
          <Field label="From"><Input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} className="w-40" /></Field>
          <Field label="To"><Input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} className="w-40" /></Field>
          <Field label="Stage"><Select value={f.stage} onChange={(e) => setF({ ...f, stage: e.target.value })} className="w-44"><option value="">All stages</option>{STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}</Select></Field>
          <label className="flex items-center gap-1 pb-2 text-sm"><input type="checkbox" checked={f.include_open} onChange={(e) => setF({ ...f, include_open: e.target.checked })} /> Include lots not released yet (and holds)</label>
          <Button disabled={load.busy} onClick={() => void run(f)}>Show</Button>
        </div>
        <ErrorText>{load.error}</ErrorText>
        {r && <p className="mt-2 text-xs text-muted-foreground">{r.lots} inspection lot(s), {r.from} to {r.to}{r.includeOpen ? ", including lots not released yet" : ", released lots only (holds left out)"}.</p>}
      </Card>
      {r && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Pieces inspected" value={r.totals.inspected} />
            <Stat label="Accepted" value={r.totals.accepted} tone="text-emerald-700" />
            <Stat label="Rejected" value={r.totals.rejected} tone={r.totals.rejected ? "text-red-700" : ""} />
            <Stat label="Rejection %" value={`${rate}%`} hint="Rejected ÷ inspected." />
          </div>
          <Card title="Defect Pareto">
            <Table
              rows={r.pareto}
              rowKey="code"
              empty="No defects recorded in this range."
              cols={[
                { key: "code", label: "Defect", render: (p) => <span><span className="font-medium">{p.code}</span> <span className="text-xs text-muted-foreground">{desc(p.code)}</span></span> },
                { key: "bar", label: "", className: "w-1/3", render: (p) => <div className="h-3 rounded bg-red-500/70" style={{ width: `${(p.count / max) * 100}%` }} /> },
                { key: "count", label: "Pieces", className: "text-right" },
                { key: "pct", label: "% of defects", className: "text-right", render: (p) => `${p.pct}%` },
                { key: "cum_pct", label: "Cumulative %", className: "text-right", render: (p) => <span className={p.cum_pct <= 80 ? "font-medium" : "text-muted-foreground"}>{p.cum_pct}%</span> },
              ]}
            />
            <p className="mt-2 text-[11px] text-muted-foreground">Largest first. The defects up to about 80% cumulative are the few that cause most of the trouble.</p>
          </Card>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Rejection % by part">
              <Table
                rows={r.byPart}
                rowKey="part_no"
                empty="Nothing inspected in this range."
                cols={[
                  { key: "part_no", label: "Part", render: (p) => <span className="font-medium">{p.part_no}</span> },
                  { key: "inspected", label: "Inspected", className: "text-right" },
                  { key: "rejected", label: "Rejected", className: "text-right" },
                  { key: "rejection_pct", label: "Rejection %", className: "text-right", render: (p) => <span className={p.rejection_pct > 5 ? "text-red-700" : ""}>{p.rejection_pct}%</span> },
                  { key: "rework_pct", label: "Rework %", className: "text-right", render: (p) => `${p.rework_pct}%` },
                ]}
              />
            </Card>
            <Card title="Rejection % by defect">
              <Table
                rows={r.byDefect}
                rowKey="code"
                empty="No defects recorded in this range."
                cols={[
                  { key: "code", label: "Defect", render: (p) => <span className="font-medium">{p.code}</span> },
                  { key: "count", label: "Pieces", className: "text-right" },
                  { key: "rate_pct", label: "% of pieces inspected", className: "text-right", render: (p) => `${p.rate_pct}%` },
                ]}
              />
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
