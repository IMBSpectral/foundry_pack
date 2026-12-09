import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "@/kit/cloud";
import { Button, Card, ErrorText, Field, Input, Table, useAction } from "@/kit/ui";
import { addDays, isoToLocal, toCsv } from "@/lib/model";
import { layoutText, usePlant } from "./Pickers";
import { heatLink, PourTable } from "./Today";
import type { PairTotal, PartTotal, Pour } from "./types";

type Result = { from: string; to: string; rows: Pour[]; parts: PartTotal[]; pair_groups: PairTotal[] };

function download(name: string, csv: string) {
  const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function Records() {
  const nav = useNavigate();
  const { tz } = usePlant();
  const [f, setF] = useState({ from: "", to: "", part: "", pattern: "", heat: "" });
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
      await search({ from: addDays(today, -6), to: today, part: "", pattern: "", heat: "" });
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const exportLines = () => {
    if (!res) return;
    // One row per part of each pour line (mould-wise and part-wise); the pour's moulds repeat on each part row.
    const rows = res.rows.flatMap((p) => p.lines.map((l) => ({ ...p, part_no: l.part_no, cavities: l.cavities, est: l.estimated_pieces })));
    download(
      `pours-${res.from}-to-${res.to}.csv`,
      toCsv(rows, [
        { key: "pour_id", label: "Pour record" },
        { key: "date", label: "Production date" },
        { key: "heat_no", label: "Heat" },
        { key: "furnace", label: "Furnace" },
        { key: "pattern_code", label: "Pattern" },
        { key: "pair_group_id", label: "Pair group" },
        { key: "from_pattern", label: "From Pattern & Tooling", value: (r) => (r.from_pattern ? "yes" : "no (typed)") },
        { key: "part_no", label: "Part" },
        { key: "cavities", label: "Cavities per mould" },
        { key: "moulds_poured", label: "Moulds poured" },
        { key: "moulds_scrapped", label: "Moulds scrapped" },
        { key: "est", label: "Estimated pieces (estimate: moulds x cavities)" },
        { key: "temp_c", label: "Pouring temp C" },
        { key: "ladle", label: "Ladle" },
        { key: "operator", label: "Operator / team" },
        { key: "start_at", label: "Start (plant time)", value: (r) => isoToLocal(r.start_at, tz).replace("T", " ") },
        { key: "end_at", label: "End (plant time)", value: (r) => isoToLocal(r.end_at, tz).replace("T", " ") },
        { key: "metal_kg", label: "Metal used kg" },
        { key: "notes", label: "Notes" },
      ]),
    );
  };

  const total = res?.rows.reduce((s, r) => s + r.moulds_poured, 0) ?? 0;
  return (
    <div className="space-y-4">
      <Card title="Pour records">
        <div className="mb-3 flex flex-wrap items-end gap-2">
          <Field label="From"><Input type="date" value={f.from} onChange={set("from")} className="w-40" /></Field>
          <Field label="To"><Input type="date" value={f.to} onChange={set("to")} className="w-40" /></Field>
          <Field label="Part"><Input value={f.part} onChange={set("part")} placeholder="PN-1001" className="w-32" /></Field>
          <Field label="Pattern"><Input value={f.pattern} onChange={set("pattern")} placeholder="PT-101" className="w-32" /></Field>
          <Field label="Heat"><Input value={f.heat} onChange={set("heat")} placeholder="H-0012" className="w-32" /></Field>
          <Button disabled={load.busy} onClick={() => void search(f)}>Show</Button>
          <span className="flex-1" />
          <Button tone="outline" disabled={!res?.rows.length} onClick={exportLines}>Export CSV</Button>
        </div>
        <ErrorText>{load.error}</ErrorText>
        {res && (
          <p className="mb-2 text-xs text-muted-foreground">
            {res.rows.length} pour line(s) from {res.from} to {res.to} · {total.toLocaleString()} moulds poured · estimated pieces are moulds × cavities, not recovered or accepted pieces.
          </p>
        )}
        <PourTable rows={res?.rows ?? []} tz={tz} showHeat onRow={(p) => nav(heatLink(p))} />
      </Card>
      {res && res.parts.length > 0 && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="By part (estimate)">
            <Table
              rows={res.parts}
              rowKey="part_no"
              cols={[
                { key: "part_no", label: "Part", render: (r) => <span className="font-medium">{r.part_no}</span> },
                { key: "moulds_poured", label: "Moulds poured", className: "text-right" },
                { key: "estimated_pieces", label: "Estimated pieces", className: "text-right", render: (r) => r.estimated_pieces.toLocaleString() },
              ]}
            />
          </Card>
          <Card title="By pair group (estimate)">
            <Table
              rows={res.pair_groups}
              rowKey="key"
              empty="No pair patterns poured."
              cols={[
                { key: "key", label: "Pair group", render: (r) => <span className="font-medium">{r.key}</span> },
                { key: "parts", label: "Parts", render: (r) => <span className="text-xs">{layoutText(res.rows.find((x) => x.pair_group_id === r.key)?.layout ?? [])}</span> },
                { key: "value", label: "Moulds poured", className: "text-right" },
                { key: "pieces", label: "Estimated pieces", className: "text-right", render: (r) => r.pieces.toLocaleString() },
              ]}
            />
          </Card>
        </div>
      )}
    </div>
  );
}
