import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "@/kit/cloud";
import { Button, Card, ErrorText, Field, Input, Table, useAction } from "@/kit/ui";
import { addDays, toCsv, type Productivity, type Reject } from "@/lib/model";
import { download, fmtLocal, ProdTable, recLink, RecTable, rejectsText, usePlant } from "./Common";
import type { Rec } from "./types";

type Result = { from: string; to: string; rows: Rec[]; by_operator: Productivity[]; by_day: Productivity[]; rejects: Reject[] };
const blank = { from: "", to: "", part: "", lot: "", operator: "", operation: "" };

export function Records() {
  const nav = useNavigate();
  const { tz } = usePlant();
  const [f, setF] = useState(blank);
  const [res, setRes] = useState<Result>();
  const load = useAction();
  const search = useCallback(
    (q: typeof f) =>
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
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const exportCsv = () => {
    if (!res) return;
    download(
      `fettling-${res.from}-to-${res.to}.csv`,
      toCsv(res.rows, [
        { key: "record_id", label: "Fettling record" },
        { key: "date", label: "Production date" },
        { key: "lot_id", label: "Casting lot" },
        { key: "typed", label: "Lot from Recovery", value: (r) => (r.typed ? "no (typed)" : "yes") },
        { key: "part_no", label: "Part" },
        { key: "heat_no", label: "Heat" },
        { key: "operations", label: "Operations", value: (r) => r.operations.join("; ") },
        { key: "shot_machine", label: "Shot-blast machine" },
        { key: "shot_cycle", label: "Shot-blast cycle" },
        { key: "pieces_in", label: "Pieces in" },
        { key: "cleaned_pieces", label: "Cleaned pieces" },
        { key: "rejected_pieces", label: "Rejected pieces" },
        { key: "rejects", label: "Reject reasons", value: (r) => rejectsText(r.rejects) },
        { key: "in_work", label: "Still in work" },
        { key: "operator", label: "Operator" },
        { key: "workstation", label: "Workstation" },
        { key: "start_at", label: "Start (plant time)", value: (r) => fmtLocal(r.start_at, tz) },
        { key: "end_at", label: "End (plant time)", value: (r) => fmtLocal(r.end_at, tz) },
        { key: "minutes", label: "Minutes" },
        { key: "notes", label: "Notes" },
      ]),
    );
  };

  const sum = (k: "pieces_in" | "cleaned_pieces" | "rejected_pieces") => res?.rows.reduce((s, r) => s + r[k], 0) ?? 0;
  return (
    <div className="space-y-4">
      <Card title="Fettling records">
        <div className="mb-3 flex flex-wrap items-end gap-2">
          <Field label="From"><Input type="date" value={f.from} onChange={set("from")} className="w-40" /></Field>
          <Field label="To"><Input type="date" value={f.to} onChange={set("to")} className="w-40" /></Field>
          <Field label="Part"><Input value={f.part} onChange={set("part")} placeholder="PN-1001" className="w-32" /></Field>
          <Field label="Casting lot"><Input value={f.lot} onChange={set("lot")} placeholder="CL-20261210-001" className="w-44" /></Field>
          <Field label="Operator"><Input value={f.operator} onChange={set("operator")} className="w-32" /></Field>
          <Field label="Operation"><Input value={f.operation} onChange={set("operation")} placeholder="Grinding" className="w-32" /></Field>
          <Button disabled={load.busy} onClick={() => void search(f)}>Show</Button>
          <span className="flex-1" />
          <Button tone="outline" disabled={!res?.rows.length} onClick={exportCsv}>Export CSV</Button>
        </div>
        <ErrorText>{load.error}</ErrorText>
        {res && (
          <p className="mb-2 text-xs text-muted-foreground">
            {res.rows.length} record(s) from {res.from} to {res.to} · {sum("pieces_in").toLocaleString()} pieces in · {sum("cleaned_pieces").toLocaleString()} cleaned · {sum("rejected_pieces").toLocaleString()} rejected.
          </p>
        )}
        <RecTable rows={res?.rows ?? []} tz={tz} showDate onRow={(r) => nav(recLink(r))} />
      </Card>
      {res && res.rows.length > 0 && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Productivity by operator"><ProdTable rows={res.by_operator} label="Operator" /></Card>
          <Card title="Output by day"><ProdTable rows={res.by_day} label="Date" /></Card>
          <Card title="Rejected by reason">
            <Table rows={res.rejects} rowKey="reason" empty="Nothing rejected." cols={[{ key: "reason", label: "Reason" }, { key: "pieces", label: "Pieces", className: "text-right" }]} />
          </Card>
        </div>
      )}
    </div>
  );
}
