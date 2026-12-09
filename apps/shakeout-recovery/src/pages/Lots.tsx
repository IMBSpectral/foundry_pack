import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "@/kit/cloud";
import { Button, Card, ErrorText, Field, Input, Select, useAction } from "@/kit/ui";
import { addDays, toCsv } from "@/lib/model";
import { download, fmtLocal, LotTable, lotLink, rejectsText, usePlant } from "./Common";
import type { Lot } from "./types";

type Result = { from: string; to: string; alertPct: number; rows: Lot[] };
const blank = { from: "", to: "", part: "", heat: "", pour: "", status: "" };

export function Lots() {
  const nav = useNavigate();
  const { tz } = usePlant();
  const [f, setF] = useState(blank);
  const [res, setRes] = useState<Result>();
  const load = useAction();
  const search = useCallback(
    (q: typeof f) =>
      load.run(async () => {
        const r = await api<Result>("lots.list", q);
        setRes(r);
        setF((x) => ({ ...x, from: r.from, to: r.to }));
      }),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );
  // First load: the last 7 production days up to today.
  useEffect(() => {
    void load.run(async () => {
      const today = (await api<Result>("lots.list", {})).to;
      await search({ ...blank, from: addDays(today, -6), to: today });
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const exportCsv = () => {
    if (!res) return;
    download(
      `casting-lots-${res.from}-to-${res.to}.csv`,
      toCsv(res.rows, [
        { key: "lot_id", label: "Casting lot" },
        { key: "date", label: "Shakeout production date" },
        { key: "pour_id", label: "Pour record" },
        { key: "pour_date", label: "Poured on" },
        { key: "heat_no", label: "Heat" },
        { key: "pattern_code", label: "Pattern" },
        { key: "pair_group_id", label: "Pair group" },
        { key: "part_no", label: "Part" },
        { key: "typed", label: "From Pouring", value: (r) => (r.typed ? "no (typed)" : "yes") },
        { key: "mould_count", label: "Moulds poured" },
        { key: "cavities", label: "Cavities per mould" },
        { key: "estimated_pieces", label: "Estimated pieces (estimate)" },
        { key: "recovered_pieces", label: "Recovered pieces" },
        { key: "rejected_pieces", label: "Rejected pieces" },
        { key: "rejects", label: "Reject reasons", value: (r) => rejectsText(r.rejects) },
        { key: "unaccounted", label: "Not found" },
        { key: "recovery_pct", label: "Recovery %" },
        { key: "sand_kg", label: "Sand recovered kg" },
        { key: "status", label: "Status" },
        { key: "override_reason", label: "Allowed over moulds x cavities because" },
        { key: "shakeout_at", label: "Shakeout (plant time)", value: (r) => fmtLocal(r.shakeout_at, tz) },
        { key: "operator", label: "Operator / team" },
        { key: "notes", label: "Notes" },
      ]),
    );
  };

  const rec = res?.rows.reduce((s, r) => s + r.recovered_pieces, 0) ?? 0;
  const est = res?.rows.reduce((s, r) => s + r.estimated_pieces, 0) ?? 0;
  return (
    <Card title="Casting lots">
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <Field label="From"><Input type="date" value={f.from} onChange={set("from")} className="w-40" /></Field>
        <Field label="To"><Input type="date" value={f.to} onChange={set("to")} className="w-40" /></Field>
        <Field label="Part"><Input value={f.part} onChange={set("part")} placeholder="PN-1001" className="w-32" /></Field>
        <Field label="Heat"><Input value={f.heat} onChange={set("heat")} placeholder="H-4001" className="w-28" /></Field>
        <Field label="Pour record"><Input value={f.pour} onChange={set("pour")} placeholder="PR-20261210-001" className="w-44" /></Field>
        <Field label="Show">
          <Select value={f.status} onChange={set("status")} className="w-40">
            <option value="">All lots</option>
            <option value="open">Open</option>
            <option value="closed">Closed</option>
            <option value="low">Under recovery alert</option>
            <option value="typed">Typed</option>
          </Select>
        </Field>
        <Button disabled={load.busy} onClick={() => void search(f)}>Show</Button>
        <span className="flex-1" />
        <Button tone="outline" disabled={!res?.rows.length} onClick={exportCsv}>Export CSV</Button>
      </div>
      <ErrorText>{load.error}</ErrorText>
      {res && (
        <p className="mb-2 text-xs text-muted-foreground">
          {res.rows.length} lot(s) from {res.from} to {res.to} · {rec.toLocaleString()} recovered of {est.toLocaleString()} estimated (estimate).
        </p>
      )}
      <LotTable rows={res?.rows ?? []} showDate onRow={(l) => nav(lotLink(l))} />
    </Card>
  );
}
