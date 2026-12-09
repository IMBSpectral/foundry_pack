import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "@/kit/cloud";
import { Button, Card, ErrorText, Field, Input, useAction } from "@/kit/ui";
import { addDays, toCsv } from "@/lib/model";
import { batchLink, download, rejectsText, type Batch } from "./common";
import { BatchTable } from "./Today";

type Result = { from: string; to: string; rows: Batch[] };

export function Batches() {
  const nav = useNavigate();
  const [f, setF] = useState({ from: "", to: "", part: "", box: "", shift: "" });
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
  // First load: the last 7 production days up to today.
  useEffect(() => {
    void load.run(async () => {
      const today = (await api<Result>("records.list", {})).to;
      await search({ from: addDays(today, -6), to: today, part: "", box: "", shift: "" });
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const rows = res?.rows ?? [];
  const sum = (k: "made" | "ok" | "rejected") => rows.reduce((s, r) => s + r[k], 0);

  const exportCsv = () =>
    res &&
    download(
      `core-batches-${res.from}-to-${res.to}.csv`,
      toCsv(rows, [
        { key: "batch_id", label: "Core batch" },
        { key: "date", label: "Production date" },
        { key: "shift", label: "Shift" },
        { key: "core_box", label: "Core box" },
        { key: "part_no", label: "Part" },
        { key: "made", label: "Cores made" },
        { key: "ok", label: "OK cores" },
        { key: "rejected", label: "Rejected cores" },
        { key: "awaiting", label: "Not yet inspected" },
        { key: "rejects", label: "Reject reasons", value: (r) => rejectsText(r.rejects) },
        { key: "sand_ref", label: "Sand mix / batch" },
        { key: "operator", label: "Operator" },
        { key: "machine", label: "Machine" },
        { key: "curing_min", label: "Curing minutes" },
        { key: "notes", label: "Notes" },
      ]),
    );

  return (
    <Card title="Core batches">
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <Field label="From"><Input type="date" value={f.from} onChange={set("from")} className="w-40" /></Field>
        <Field label="To"><Input type="date" value={f.to} onChange={set("to")} className="w-40" /></Field>
        <Field label="Part"><Input value={f.part} onChange={set("part")} placeholder="PN-1001" className="w-32" /></Field>
        <Field label="Core box"><Input value={f.box} onChange={set("box")} placeholder="CBX-01" className="w-32" /></Field>
        <Field label="Shift"><Input value={f.shift} onChange={set("shift")} className="w-20" /></Field>
        <Button disabled={load.busy} onClick={() => void search(f)}>Show</Button>
        <span className="flex-1" />
        <Button tone="outline" disabled={!rows.length} onClick={exportCsv}>Export CSV</Button>
      </div>
      <ErrorText>{load.error}</ErrorText>
      {res && (
        <p className="mb-2 text-xs text-muted-foreground">
          {rows.length} batch(es) from {res.from} to {res.to} · {sum("made").toLocaleString()} made · {sum("ok").toLocaleString()} OK · {sum("rejected").toLocaleString()} rejected
        </p>
      )}
      <BatchTable rows={rows} showDate onRow={(b) => nav(batchLink(b.batch_id))} />
    </Card>
  );
}
