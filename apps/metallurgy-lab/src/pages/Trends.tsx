import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "@/kit/cloud";
import { Badge, Button, Card, ErrorText, Field, Input, Select, Table, useAction } from "@/kit/ui";
import { checkChemistry, type Chemistry, type Spec, type Status, type TrendRow } from "@/lib/model";
import { CheckCell, heatLink, limitText, LinkState, Stat, StatusBadge, type MasterState } from "./common";

type Point = { date: string; heat_no: string; status: Status; test_id: string; chemistry: Chemistry; ce: number | null; temp_c: number | null; nodularity_pct: number | null };
type Trend = { from: string; to: string; grade: string; grades: string[]; spec: Spec; has_spec: boolean; materialsState: MasterState; elements: string[]; points: Point[]; stats: TrendRow[]; heats: number; out_heats: number };

export function Trends() {
  const nav = useNavigate();
  const [f, setF] = useState({ grade: "", from: "", to: "" });
  const [d, setD] = useState<Trend>();
  const load = useAction();
  const show = useCallback(
    (q: typeof f) =>
      load.run(async () => {
        const r = await api<Trend>("trends.get", q);
        setD(r);
        setF({ grade: r.grade, from: r.from, to: r.to });
      }),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );
  useEffect(() => void show({ grade: "", from: "", to: "" }), [show]);
  const els = d ? d.stats.map((s) => s.el) : [];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <h1 className="mr-2 text-xl font-semibold">Trends</h1>
        <Field label="Grade">
          <Select value={f.grade} onChange={(e) => setF({ ...f, grade: e.target.value })} className="w-48">
            {!d?.grades.length && <option value="">No graded heats</option>}
            {[...new Set([...(d?.grades ?? []), ...(f.grade ? [f.grade] : [])])].map((g) => <option key={g}>{g}</option>)}
          </Select>
        </Field>
        <Field label="From"><Input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} className="w-40" /></Field>
        <Field label="To"><Input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} className="w-40" /></Field>
        <Button disabled={load.busy} onClick={() => void show(f)}>Show</Button>
      </div>
      <ErrorText>{load.error}</ErrorText>
      {d && (
        <>
          <LinkState name="Product & Engineering (grade specs)" state={d.materialsState} />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Stat label="Heats of this grade" value={d.heats} hint="The latest sample of each heat counts." />
            <Stat label="Heats out of spec" value={d.has_spec ? d.out_heats : "—"} tone={d.out_heats ? "text-red-700" : ""} hint={d.has_spec ? undefined : "No grade spec: not checked"} />
            <Stat label="Share out of spec" value={d.has_spec && d.heats ? `${Math.round((d.out_heats / d.heats) * 1000) / 10}%` : "—"} />
          </div>
          <Card title={`Elements · ${d.grade || "—"} · ${d.from} to ${d.to}`}>
            <Table
              rows={d.stats}
              rowKey="el"
              empty="No samples for this grade in these dates."
              cols={[
                { key: "el", label: "Element", render: (r) => <span className="font-medium">{r.el}</span> },
                { key: "spec", label: "Grade range", render: (r) => limitText(r.spec_min, r.spec_max) || "—" },
                { key: "n", label: "Heats", className: "text-right" },
                { key: "min", label: "Min", className: "text-right", render: (r) => r.min ?? "—" },
                { key: "avg", label: "Average", className: "text-right", render: (r) => r.avg ?? "—" },
                { key: "max", label: "Max", className: "text-right", render: (r) => r.max ?? "—" },
                { key: "sd", label: "Std dev", className: "text-right", render: (r) => r.sd ?? "—" },
                { key: "out", label: "Out of spec", className: "text-right", render: (r) => (r.out ? <Badge tone="bad">{r.out}</Badge> : "0") },
              ]}
            />
          </Card>
          <Card title="Heat by heat">
            <Table
              rows={[...d.points].reverse().map((p) => ({ ...p, id: `${p.date}|${p.heat_no}` }))}
              onRow={(p) => nav(heatLink(p))}
              empty="No heats."
              cols={[
                { key: "date", label: "Date" },
                { key: "heat_no", label: "Heat", render: (r) => <span className="font-medium">{r.heat_no}</span> },
                ...els.map((el) => ({
                  key: `el_${el}`,
                  label: el,
                  className: "text-right",
                  render: (r: Point) => {
                    const c = checkChemistry(r.chemistry, d.spec).rows.find((x) => x.el === el);
                    return c ? <CheckCell value={c.value} state={c.state === "missing" ? "no_limit" : c.state} min={c.min} max={c.max} /> : "—";
                  },
                })),
                { key: "ce", label: "CE", className: "text-right", render: (r) => r.ce ?? "—" },
                { key: "status", label: "Decision", render: (r) => <StatusBadge status={r.status} /> },
              ]}
            />
          </Card>
        </>
      )}
    </div>
  );
}
