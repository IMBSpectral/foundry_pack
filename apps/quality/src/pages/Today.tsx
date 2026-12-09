import { useCallback, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, Input, Table, useAction } from "@/kit/ui";
import { addDays, STAGE_LABEL, type Stage } from "@/lib/model";
import { inspLink, InspTable, LinkNote, NAMES, pendingText, sourceText, Stat } from "./Common";
import { InspectionForm, useOptions } from "./Forms";
import type { Inspection, QueueLot } from "./types";

type Day = {
  date: string;
  today: string;
  inspections: Inspection[];
  waiting: Inspection[];
  released: Inspection[];
  fgStages: Stage[];
  stats: { inspected: number; accepted_released: number; rejected_released: number; waiting: number; holds: number };
};

export function Today() {
  const { can } = useSession();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [d, setD] = useState<Day>();
  const [form, setForm] = useState<{ lot_id: string; stage: Stage } | "new" | null>(null);
  const load = useAction();
  const date = params.get("date") ?? "";
  const refresh = useCallback(() => load.run(async () => setD(await api<Day>("day.get", date ? { date } : {}))), [date]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);
  const { opts, error: qErr, refresh: refreshQueue } = useOptions(true);
  const setDate = (v: string) => setParams(v && v !== d?.today ? { date: v } : {});
  const open = (i: Inspection) => nav(inspLink(i));
  const queue = (opts?.queue ?? []).filter((l) => l.available === null || l.available > 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">{d && d.date === d.today ? "Today" : "Inspection day"}</h1>
        {d && (
          <>
            <Button size="sm" tone="ghost" onClick={() => setDate(addDays(d.date, -1))} aria-label="Previous day">←</Button>
            <Input type="date" value={d.date} onChange={(e) => e.target.value && setDate(e.target.value)} className="w-40" />
            <Button size="sm" tone="ghost" onClick={() => setDate(addDays(d.date, 1))} aria-label="Next day">→</Button>
            {d.date !== d.today && <Button size="sm" tone="outline" onClick={() => setDate("")}>Today</Button>}
          </>
        )}
        <span className="flex-1" />
        {can("quality.edit") && d && <Button size="sm" onClick={() => setForm("new")}>Record inspection</Button>}
      </div>
      <ErrorText>{load.error}</ErrorText>
      {!d ? (
        !load.error && <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <Stat label="Pieces inspected" value={d.stats.inspected} hint="Recorded this day, any stage." />
            <Stat label="Accepted pieces released" value={d.stats.accepted_released} tone="text-emerald-700" hint={`Released this day · ${d.fgStages.map((s) => STAGE_LABEL[s]).join(", ")}`} />
            <Stat label="Rejected pieces released" value={d.stats.rejected_released} tone={d.stats.rejected_released ? "text-red-700" : ""} hint="Released this day, any stage." />
            <Stat label="Waiting for release" value={d.stats.waiting} tone={d.stats.waiting ? "text-amber-700" : ""} />
            <Stat label="On hold (this day)" value={d.stats.holds} tone={d.stats.holds ? "text-amber-700" : ""} />
          </div>

          <Card
            title="Lots waiting for inspection"
            actions={<Button size="sm" tone="ghost" onClick={() => void refreshQueue()}>Refresh</Button>}
          >
            <div className="mb-2 flex flex-wrap gap-3">
              {opts && (["recovery", "fettling", "treatment", "machining"] as const).map((k) => <LinkNote key={k} name={NAMES[k]} s={opts.links[k]} />)}
            </div>
            <ErrorText>{qErr}</ErrorText>
            {opts && !opts.links.recovery.connected ? (
              <p className="py-6 text-center text-sm text-muted-foreground">Shakeout & Recovery isn't connected, so there is no queue. Record inspections with typed lots.</p>
            ) : (
              <Table
                rows={queue}
                rowKey="lot_id"
                empty={opts ? `Nothing waiting from lots cast since ${opts.from}.` : "Loading…"}
                cols={[
                  { key: "lot_id", label: "Casting lot", render: (r: QueueLot) => <span className="font-medium">{r.lot_id}</span> },
                  { key: "date", label: "Cast" },
                  { key: "part_no", label: "Part" },
                  { key: "stage", label: "Reached", render: (r: QueueLot) => <span>{STAGE_LABEL[r.stage]}{r.pending.length > 0 && <span className="block text-xs text-amber-700">{pendingText(r.pending)}</span>}</span> },
                  { key: "input", label: "Pieces out", render: (r: QueueLot) => sourceText(r.input, r.input_from) },
                  { key: "inspected", label: "Inspected", className: "text-right" },
                  { key: "available", label: "To inspect", className: "text-right", render: (r: QueueLot) => (r.available === null ? <Badge>not known</Badge> : <span className="font-medium">{r.available}</span>) },
                  ...(can("quality.edit") ? [{ key: "x", label: "", render: (r: QueueLot) => <Button size="sm" tone="outline" onClick={() => setForm({ lot_id: r.lot_id, stage: r.stage })}>Inspect</Button> }] : []),
                ]}
              />
            )}
          </Card>

          <Card title="Waiting for release">
            <InspTable rows={d.waiting} onRow={open} empty="Nothing is waiting for release." />
          </Card>
          <Card title={`Recorded on ${d.date}`}>
            <InspTable rows={d.inspections} onRow={open} empty="No inspection lots recorded this day." />
          </Card>
          <Card title={`Released on ${d.date}`}>
            <InspTable rows={d.released} onRow={open} empty="Nothing released this day." />
          </Card>
          <InspectionForm
            open={form !== null}
            onClose={() => setForm(null)}
            onSaved={(id) => { setForm(null); nav(inspLink({ inspection_id: id })); }}
            date={d.date}
            preset={form && form !== "new" ? form : undefined}
          />
        </>
      )}
    </div>
  );
}
