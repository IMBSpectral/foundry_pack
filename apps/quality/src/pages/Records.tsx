import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "@/kit/cloud";
import { Button, Card, ErrorText, Field, Input, Select, useAction } from "@/kit/ui";
import { addDays, DISPOSITION_LABEL, DISPOSITIONS, NDT_LABEL, STAGE_LABEL, STAGES, toCsv, type NdtMethod } from "@/lib/model";
import { download, inspLink, InspTable } from "./Common";
import type { Inspection } from "./types";

type Result = { from: string; to: string; rows: Inspection[] };
type Filters = { from: string; to: string; stage: string; disposition: string; status: string; part: string; lot: string };
const blank: Filters = { from: "", to: "", stage: "", disposition: "", status: "", part: "", lot: "" };

export function Records() {
  const nav = useNavigate();
  const [f, setF] = useState<Filters>(blank);
  const [res, setRes] = useState<Result>();
  const load = useAction();
  const search = useCallback(
    (q: Filters) =>
      load.run(async () => {
        const r = await api<Result>("records.list", q);
        setRes(r);
        setF((x) => ({ ...x, from: r.from, to: r.to }));
      }),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );
  useEffect(() => {
    void load.run(async () => {
      const today = (await api<Result>("records.list", {})).to;
      await search({ ...blank, from: addDays(today, -6), to: today });
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof Filters) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const exportCsv = () => {
    if (!res) return;
    download(
      `inspection-lots-${res.from}-to-${res.to}.csv`,
      toCsv(res.rows, [
        { key: "inspection_id", label: "Inspection lot" },
        { key: "date", label: "Production date" },
        { key: "lot_id", label: "Casting lot" },
        { key: "from_link", label: "Typed lot", value: (r) => (r.from_link ? "no" : "yes") },
        { key: "part_no", label: "Part" },
        { key: "stage", label: "Stage", value: (r) => STAGE_LABEL[r.stage] },
        { key: "source_pieces", label: "Pieces the lot had for this stage" },
        { key: "pieces_inspected", label: "Pieces inspected" },
        { key: "accepted", label: "Accepted" },
        { key: "rejected", label: "Rejected" },
        { key: "rework", label: "Rework" },
        { key: "disposition", label: "Disposition", value: (r) => DISPOSITION_LABEL[r.disposition] },
        { key: "status", label: "Released", value: (r) => (r.status === "released" ? "yes" : "no") },
        { key: "released_by", label: "Released by" },
        { key: "released_date", label: "Release date" },
        { key: "defects", label: "Defects", value: (r) => r.defects.map((d) => `${d.code}:${d.count}`).join("; ") },
        { key: "ndt", label: "Tests", value: (r) => r.ndt.map((t) => `${NDT_LABEL[t.method as NdtMethod] ?? t.method} ${t.result}${t.value ? ` ${t.value}` : ""}${t.report_no ? ` (${t.report_no})` : ""}`).join("; ") },
        { key: "inspector", label: "Inspector" },
        { key: "notes", label: "Notes" },
      ]),
    );
  };
  const t = res?.rows.reduce((s, r) => ({ i: s.i + r.pieces_inspected, a: s.a + r.accepted, r: s.r + r.rejected }), { i: 0, a: 0, r: 0 });
  return (
    <Card title="Inspection lots">
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <Field label="From"><Input type="date" value={f.from} onChange={set("from")} className="w-40" /></Field>
        <Field label="To"><Input type="date" value={f.to} onChange={set("to")} className="w-40" /></Field>
        <Field label="Stage"><Select value={f.stage} onChange={set("stage")} className="w-44"><option value="">All</option>{STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}</Select></Field>
        <Field label="Disposition"><Select value={f.disposition} onChange={set("disposition")} className="w-32"><option value="">All</option>{DISPOSITIONS.map((d) => <option key={d} value={d}>{DISPOSITION_LABEL[d]}</option>)}</Select></Field>
        <Field label="Release"><Select value={f.status} onChange={set("status")} className="w-36"><option value="">All</option><option value="open">Waiting</option><option value="released">Released</option></Select></Field>
        <Field label="Part"><Input value={f.part} onChange={set("part")} placeholder="PN-1001" className="w-28" /></Field>
        <Field label="Lot"><Input value={f.lot} onChange={set("lot")} placeholder="CL-…" className="w-36" /></Field>
        <Button disabled={load.busy} onClick={() => void search(f)}>Show</Button>
        <span className="flex-1" />
        <Button tone="outline" disabled={!res?.rows.length} onClick={exportCsv}>Export CSV</Button>
      </div>
      <ErrorText>{load.error}</ErrorText>
      {res && t && <p className="mb-2 text-xs text-muted-foreground">{res.rows.length} inspection lot(s) from {res.from} to {res.to} · {t.i.toLocaleString()} inspected · {t.a.toLocaleString()} accepted · {t.r.toLocaleString()} rejected (released and waiting; only released lots count as accepted pieces).</p>}
      <InspTable rows={res?.rows ?? []} onRow={(i) => nav(inspLink(i))} />
    </Card>
  );
}
