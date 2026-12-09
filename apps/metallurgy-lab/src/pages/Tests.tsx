import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "@/kit/cloud";
import { Badge, Button, Card, ErrorText, Field, Input, Select, Table, useAction } from "@/kit/ui";
import { addDays, isoToLocal, toCsv, type Status } from "@/lib/model";
import { download, heatLink, LinkState, sampleLabel, StatusBadge, usePlant, type MasterState, type Sample } from "./common";

type Row = Sample & { furnace: string; grade: string; status: Status; out: number; out_els: string[] };
type Result = { from: string; to: string; rows: Row[]; elements: string[]; materialsState: MasterState };

export function Tests() {
  const nav = useNavigate();
  const { tz } = usePlant();
  const [f, setF] = useState({ from: "", to: "", heat: "", grade: "", sample_type: "" });
  const [res, setRes] = useState<Result>();
  const load = useAction();
  const search = useCallback(
    (q: typeof f) =>
      load.run(async () => {
        const r = await api<Result>("tests.list", q);
        setRes(r);
        setF((x) => ({ ...x, from: r.from, to: r.to }));
      }),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );
  useEffect(() => {
    void load.run(async () => {
      const today = (await api<Result>("tests.list", {})).to;
      await search({ from: addDays(today, -6), to: today, heat: "", grade: "", sample_type: "" });
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const els = res ? [...new Set([...res.elements, ...res.rows.flatMap((r) => Object.keys(r.chemistry))])] : [];

  const exportCsv = () =>
    res &&
    download(
      `lab-tests-${res.from}-to-${res.to}.csv`,
      toCsv(res.rows, [
        { key: "test_id", label: "Test ID" },
        { key: "date", label: "Heat production date" },
        { key: "heat_no", label: "Heat" },
        { key: "furnace", label: "Furnace" },
        { key: "grade", label: "Grade" },
        { key: "sample_type", label: "Sample" },
        { key: "tested_at", label: "Tested (plant time)", value: (r) => isoToLocal(r.tested_at, tz).replace("T", " ") },
        ...els.map((el) => ({ key: `el_${el}`, label: `${el} %`, value: (r: Row) => r.chemistry[el] ?? "" })),
        { key: "ce", label: "Carbon equivalent" },
        { key: "temp_c", label: "Temperature C" },
        { key: "nodularity_pct", label: "Nodularity %" },
        { key: "microstructure", label: "Microstructure" },
        { key: "out_els", label: "Out of grade range", value: (r) => r.out_els.join(" ") },
        { key: "status", label: "Heat decision" },
        { key: "equipment", label: "Equipment" },
        { key: "operator", label: "Operator" },
        { key: "notes", label: "Notes" },
      ]),
    );

  return (
    <Card title="Samples">
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <Field label="From"><Input type="date" value={f.from} onChange={set("from")} className="w-40" /></Field>
        <Field label="To"><Input type="date" value={f.to} onChange={set("to")} className="w-40" /></Field>
        <Field label="Heat"><Input value={f.heat} onChange={set("heat")} placeholder="H-4001" className="w-32" /></Field>
        <Field label="Grade"><Input value={f.grade} onChange={set("grade")} className="w-36" /></Field>
        <Field label="Sample">
          <Select value={f.sample_type} onChange={set("sample_type")} className="w-28">
            <option value="">All</option>
            <option value="bath">Bath</option>
            <option value="final">Final</option>
            <option value="ladle">Ladle</option>
          </Select>
        </Field>
        <Button disabled={load.busy} onClick={() => void search(f)}>Show</Button>
        <span className="flex-1" />
        <Button tone="outline" disabled={!res?.rows.length} onClick={exportCsv}>Export CSV</Button>
      </div>
      <ErrorText>{load.error}</ErrorText>
      {res && (
        <p className="mb-2 text-xs text-muted-foreground">
          {res.rows.length} sample(s) from {res.from} to {res.to} · {res.rows.filter((r) => r.out).length} with elements out of the grade's range · <LinkState name="Product & Engineering" state={res.materialsState} />
        </p>
      )}
      <Table
        rows={res?.rows ?? []}
        onRow={(r) => nav(heatLink(r))}
        empty="No samples."
        cols={[
          { key: "test_id", label: "Test", render: (r) => <span className="font-medium">{r.test_id}</span> },
          { key: "heat_no", label: "Heat", render: (r) => `${r.heat_no} · ${r.date}` },
          { key: "grade", label: "Grade" },
          { key: "sample_type", label: "Sample", render: (r) => sampleLabel(r.sample_type) },
          ...els.map((el) => ({ key: `el_${el}`, label: el, className: "text-right", render: (r: Row) => <span className={r.out_els.includes(el) ? "rounded bg-red-100 px-1 font-semibold text-red-800" : ""}>{r.chemistry[el] ?? "—"}</span> })),
          { key: "ce", label: "CE", className: "text-right", render: (r) => r.ce ?? "—" },
          { key: "temp_c", label: "°C", className: "text-right", render: (r) => r.temp_c ?? "—" },
          { key: "out", label: "", render: (r) => (r.out ? <Badge tone="bad">{r.out} out</Badge> : null) },
          { key: "status", label: "Heat", render: (r) => <StatusBadge status={r.status} /> },
        ]}
      />
    </Card>
  );
}
