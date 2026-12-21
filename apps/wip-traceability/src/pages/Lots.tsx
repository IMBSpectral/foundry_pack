import { useCallback, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "@/kit/cloud";
import { Button, Card, ErrorText, Field, Input, Select, useAction } from "@/kit/ui";
import { addDays, STAGE_LABEL, toCsv, WIP_STAGES } from "@/lib/model";
import { download, LotTable, lotLink, stageName, SyncBar } from "./common";
import type { Lot } from "./types";

type ListResult = { from: string; to: string; today: string; rows: Lot[]; lastSynced: string | null; coverFrom: string };
type SearchResult = { lots: Lot[]; note: string | null; lastSynced: string | null };
type Filters = { from: string; to: string; part: string; stage: string; flagged: boolean; watched: boolean; in_wip: boolean };

export function Lots() {
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const q0 = params.get("q") ?? "";
  const [q, setQ] = useState(q0);
  const [found, setFound] = useState<SearchResult>();
  const [f, setF] = useState<Filters>({ from: "", to: "", part: "", stage: "", flagged: false, watched: false, in_wip: false });
  const [res, setRes] = useState<ListResult>();
  const find = useAction();
  const load = useAction();

  const list = useCallback(
    (x: Filters) =>
      load.run(async () => {
        const r = await api<ListResult>("lots.list", x);
        setRes(r);
        setF((y) => ({ ...y, from: r.from, to: r.to }));
      }),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );
  useEffect(() => {
    void load.run(async () => {
      const today = (await api<ListResult>("lots.list", {})).today;
      await list({ ...f, from: addDays(today, -13), to: today });
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setQ(q0);
    if (q0) void find.run(async () => setFound(await api<SearchResult>("lots.search", { q: q0 })));
    else setFound(undefined);
  }, [q0]); // eslint-disable-line react-hooks/exhaustive-deps

  const exportCsv = () => {
    if (!res) return;
    download(
      `lots-${res.from}-to-${res.to}.csv`,
      toCsv(res.rows, [
        { key: "lot_id", label: "Lot" },
        { key: "date", label: "Lot date" },
        { key: "part_no", label: "Part" },
        { key: "heat_no", label: "Heat" },
        { key: "pour_id", label: "Pour record" },
        { key: "found", label: "In Shakeout & Recovery", value: (r) => (r.found ? "yes" : "no") },
        { key: "recovered", label: "Recovered pieces" },
        { key: "stage", label: "Furthest stage", value: (r) => stageName(r.stage) },
        { key: "wip", label: "Pieces in WIP" },
        { key: "wip_stage", label: "WIP waiting at", value: (r) => stageName(r.wip_stage) },
        { key: "fg_available", label: "FG ready" },
        { key: "dispatched", label: "Dispatched / used from FG" },
        { key: "flags", label: "Problems", value: (r) => r.flags.join("; ") },
        { key: "watched", label: "On watch", value: (r) => (r.watched ? "yes" : "") },
      ]),
    );
  };
  const set = (k: keyof Filters) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const tick = (k: "flagged" | "watched" | "in_wip", label: string) => (
    <label className="flex h-9 items-center gap-1.5 text-sm"><input type="checkbox" checked={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.checked })} /> {label}</label>
  );

  return (
    <div className="space-y-4">
      <Card title="Find a lot">
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); setParams(q.trim() ? { q: q.trim() } : {}); }}>
          <Field label="Lot, heat, pour, part, dispatch or any record ID" className="min-w-[16rem] flex-1">
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="CL-20261209-001 · H-4001 · PR-20261209-003 · PN-1001 · DN-2026-0012" />
          </Field>
          <Button type="submit" disabled={find.busy}>Find</Button>
          {found && <Button type="button" tone="ghost" onClick={() => setParams({})}>Clear</Button>}
        </form>
        <ErrorText>{find.error}</ErrorText>
        {found && (
          <div className="mt-3 space-y-2">
            {found.note && <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">{found.note}</p>}
            <LotTable rows={found.lots} onRow={(l) => nav(lotLink(l.lot_id))} empty={`Nothing found for "${q0}" in the copy.`} />
          </div>
        )}
      </Card>

      <Card title="Lots">
        <div className="mb-3 flex flex-wrap items-end gap-2">
          <Field label="From"><Input type="date" value={f.from} onChange={set("from")} className="w-40" /></Field>
          <Field label="To"><Input type="date" value={f.to} onChange={set("to")} className="w-40" /></Field>
          <Field label="Part"><Input value={f.part} onChange={set("part")} placeholder="PN-1001" className="w-28" /></Field>
          <Field label="Waiting at">
            <Select value={f.stage} onChange={set("stage")} className="w-44">
              <option value="">Any</option>
              {WIP_STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
            </Select>
          </Field>
          {tick("in_wip", "In WIP")}
          {tick("flagged", "Problems")}
          {tick("watched", "On watch")}
          <Button disabled={load.busy} onClick={() => void list(f)}>Show</Button>
          <span className="flex-1" />
          <Button tone="outline" disabled={!res?.rows.length} onClick={exportCsv}>Export CSV</Button>
        </div>
        {res && (
          <div className="mb-2 flex flex-wrap items-center gap-3">
            <p className="text-xs text-muted-foreground">{res.rows.length} lot(s) dated {res.from} to {res.to}. The copy covers lots from {res.coverFrom}.</p>
            <SyncBar lastSynced={res.lastSynced} onDone={() => void list(f)} />
          </div>
        )}
        <ErrorText>{load.error}</ErrorText>
        <LotTable rows={res?.rows ?? []} onRow={(l) => nav(lotLink(l.lot_id))} />
      </Card>
    </div>
  );
}
