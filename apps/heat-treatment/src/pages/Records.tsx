import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "@/kit/cloud";
import { Button, Card, ErrorText, Field, Input, Select, Table, useAction } from "@/kit/ui";
import { addDays, isoToLocal, toCsv } from "@/lib/model";
import { batchLink, BatchTable, download, processLabel, usePlant } from "./Common";
import type { Batch, PartTotal } from "./types";

type Result = { from: string; to: string; rows: Batch[]; parts: PartTotal[]; furnaces: string[]; cycles: string[] };
type Filters = { from: string; to: string; furnace: string; cycle: string; status: string; part: string; lot: string };
const blank: Filters = { from: "", to: "", furnace: "", cycle: "", status: "", part: "", lot: "" };

export function Records() {
  const nav = useNavigate();
  const { tz } = usePlant();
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
  // First load: the last 7 production days up to today.
  useEffect(() => {
    void load.run(async () => {
      const today = (await api<Result>("records.list", {})).to;
      await search({ ...blank, from: addDays(today, -6), to: today });
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof Filters) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const exportCsv = () => {
    if (!res) return;
    // One row per lot of each batch; the batch's cycle and result repeat on each lot row.
    const rows = res.rows.flatMap((b) => b.lots.map((l) => ({ ...b, lot_id: l.lot_id, part_no: l.part_no, lot_pieces: l.pieces, lot_kg: l.weight_kg, typed: !l.from_link })));
    download(
      `treatment-batches-${res.from}-to-${res.to}.csv`,
      toCsv(rows, [
        { key: "batch_id", label: "Treatment batch" },
        { key: "date", label: "Production date loaded" },
        { key: "furnace", label: "Furnace" },
        { key: "cycle", label: "Cycle" },
        { key: "process", label: "Process", value: (r) => processLabel(r.process) },
        { key: "set_temp_c", label: "Set temp C" },
        { key: "soak_min", label: "Set soak min" },
        { key: "cooling", label: "Set cooling" },
        { key: "status", label: "Status" },
        { key: "lot_id", label: "Casting lot" },
        { key: "typed", label: "Typed lot", value: (r) => (r.typed ? "yes" : "no") },
        { key: "part_no", label: "Part" },
        { key: "lot_pieces", label: "Pieces loaded" },
        { key: "treated", label: "Heat-treated pieces", value: (r) => (r.status === "done" ? r.lot_pieces : 0) },
        { key: "lot_kg", label: "Weight kg" },
        { key: "actual_temp_c", label: "Actual temp C" },
        { key: "actual_soak_min", label: "Actual soak min" },
        { key: "cooling_actual", label: "Cooling done" },
        { key: "start_at", label: "Start (plant time)", value: (r) => isoToLocal(r.start_at, tz).replace("T", " ") },
        { key: "end_at", label: "End (plant time)", value: (r) => isoToLocal(r.end_at, tz).replace("T", " ") },
        { key: "operator", label: "Operator" },
        { key: "result_note", label: "Result note" },
        { key: "notes", label: "Notes" },
      ]),
    );
  };

  const treated = res?.rows.reduce((s, r) => s + r.treated_pieces, 0) ?? 0;
  return (
    <div className="space-y-4">
      <Card title="Treatment batches">
        <div className="mb-3 flex flex-wrap items-end gap-2">
          <Field label="From"><Input type="date" value={f.from} onChange={set("from")} className="w-40" /></Field>
          <Field label="To"><Input type="date" value={f.to} onChange={set("to")} className="w-40" /></Field>
          <Field label="Furnace">
            <Select value={f.furnace} onChange={set("furnace")} className="w-28"><option value="">All</option>{res?.furnaces.map((x) => <option key={x}>{x}</option>)}</Select>
          </Field>
          <Field label="Cycle">
            <Select value={f.cycle} onChange={set("cycle")} className="w-32"><option value="">All</option>{res?.cycles.map((x) => <option key={x}>{x}</option>)}</Select>
          </Field>
          <Field label="Status">
            <Select value={f.status} onChange={set("status")} className="w-32"><option value="">All</option><option value="loaded">In furnace</option><option value="done">Done</option><option value="failed">Failed</option></Select>
          </Field>
          <Field label="Part"><Input value={f.part} onChange={set("part")} placeholder="PN-1001" className="w-28" /></Field>
          <Field label="Lot"><Input value={f.lot} onChange={set("lot")} placeholder="CL-…" className="w-36" /></Field>
          <Button disabled={load.busy} onClick={() => void search(f)}>Show</Button>
          <span className="flex-1" />
          <Button tone="outline" disabled={!res?.rows.length} onClick={exportCsv}>Export CSV</Button>
        </div>
        <ErrorText>{load.error}</ErrorText>
        {res && <p className="mb-2 text-xs text-muted-foreground">{res.rows.length} batch(es) loaded from {res.from} to {res.to} · {treated.toLocaleString()} heat-treated piece(s) (done batches only).</p>}
        <BatchTable rows={res?.rows ?? []} tz={tz} onRow={(b) => nav(batchLink(b))} />
      </Card>
      {res && res.parts.length > 0 && (
        <Card title="Heat-treated pieces by part">
          <Table
            rows={res.parts}
            rowKey="part_no"
            cols={[
              { key: "part_no", label: "Part", render: (r) => <span className="font-medium">{r.part_no}</span> },
              { key: "batches", label: "Batches", className: "text-right" },
              { key: "pieces", label: "Heat-treated pieces", className: "text-right", render: (r) => r.pieces.toLocaleString() },
            ]}
          />
        </Card>
      )}
    </div>
  );
}
