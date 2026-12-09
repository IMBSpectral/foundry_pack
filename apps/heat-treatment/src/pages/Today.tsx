import { useCallback, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Button, Card, ErrorText, Input, Table, useAction } from "@/kit/ui";
import { addDays } from "@/lib/model";
import { batchLink, BatchTable, Stat, usePlant } from "./Common";
import { BatchForm } from "./Forms";
import type { Batch, PartTotal } from "./types";

type Day = {
  date: string;
  today: string;
  batches: Batch[];
  in_furnace: Batch[];
  finished: Batch[];
  parts: PartTotal[];
  stats: { batches_loaded: number; pieces_loaded: number; treated_pieces: number; batches_done: number; batches_failed: number; in_furnace: number };
};

export function Today() {
  const { can } = useSession();
  const { tz } = usePlant();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [d, setD] = useState<Day>();
  const [loading, setLoading] = useState(false);
  const load = useAction();
  const date = params.get("date") ?? "";
  const refresh = useCallback(() => load.run(async () => setD(await api<Day>("day.get", date ? { date } : {}))), [date]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);
  const setDate = (v: string) => setParams(v && v !== d?.today ? { date: v } : {});
  const open = (b: Batch) => nav(batchLink(b));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">{d && d.date === d.today ? "Today" : "Treatment day"}</h1>
        {d && (
          <>
            <Button size="sm" tone="ghost" onClick={() => setDate(addDays(d.date, -1))} aria-label="Previous day">←</Button>
            <Input type="date" value={d.date} onChange={(e) => e.target.value && setDate(e.target.value)} className="w-40" />
            <Button size="sm" tone="ghost" onClick={() => setDate(addDays(d.date, 1))} aria-label="Next day">→</Button>
            {d.date !== d.today && <Button size="sm" tone="outline" onClick={() => setDate("")}>Today</Button>}
          </>
        )}
        <span className="flex-1" />
        {can("treatment.edit") && d && <Button size="sm" onClick={() => setLoading(true)}>Load batch</Button>}
      </div>
      <ErrorText>{load.error}</ErrorText>
      {!d ? (
        !load.error && <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Heat-treated pieces" value={d.stats.treated_pieces} tone="text-emerald-700" hint="Pieces of batches done this day." />
            <Stat label="Batches done / failed" value={`${d.stats.batches_done} / ${d.stats.batches_failed}`} tone={d.stats.batches_failed ? "text-red-700" : ""} />
            <Stat label="Loaded this day" value={d.stats.batches_loaded} hint={`${d.stats.pieces_loaded.toLocaleString()} piece(s)`} />
            <Stat label="In a furnace now" value={d.stats.in_furnace} />
          </div>
          <Card title="In a furnace now">
            <BatchTable rows={d.in_furnace} tz={tz} onRow={open} empty="No batch is in a furnace." />
          </Card>
          <Card title={`Loaded on ${d.date}`}>
            <BatchTable rows={d.batches} tz={tz} onRow={open} empty="No batches loaded this day." />
          </Card>
          <Card title={`Finished on ${d.date}`}>
            <BatchTable rows={d.finished} tz={tz} onRow={open} empty="No batches finished this day." />
          </Card>
          {d.parts.length > 0 && (
            <Card title="Heat-treated pieces by part">
              <Table
                rows={d.parts}
                rowKey="part_no"
                cols={[
                  { key: "part_no", label: "Part", render: (r) => <span className="font-medium">{r.part_no}</span> },
                  { key: "batches", label: "Batches", className: "text-right" },
                  { key: "pieces", label: "Heat-treated pieces", className: "text-right", render: (r) => r.pieces.toLocaleString() },
                ]}
              />
            </Card>
          )}
          <BatchForm open={loading} onClose={() => setLoading(false)} onSaved={(id) => { setLoading(false); nav(batchLink({ batch_id: id })); }} date={d.date} />
        </>
      )}
    </div>
  );
}
