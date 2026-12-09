import { useCallback, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Button, Card, ErrorText, Input, Table, useAction } from "@/kit/ui";
import { addDays, type Productivity, type Reject } from "@/lib/model";
import { ProdTable, QueueTable, recLink, RecTable, Stat, usePlant } from "./Common";
import { RecordForm } from "./Forms";
import type { CastingLot, Queue, Rec } from "./types";

type Day = {
  date: string;
  today: string;
  records: Rec[];
  by_operator: Productivity[];
  rejects: Reject[];
  stats: { records: number; lots: number; pieces_in: number; cleaned: number; rejected: number; in_work: number; typed: number };
};

/** Casting lots from Recovery with pieces still waiting for fettling. */
export function QueueCard({ onPick, reload }: { onPick?: (l: CastingLot) => void; reload: number }) {
  const [qd, setQ] = useState<Queue>();
  const load = useAction();
  useEffect(() => void load.run(async () => setQ(await api<Queue>("queue.get"))), [reload]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = qd?.lots?.reduce((s, l) => s + l.available, 0) ?? 0;
  return (
    <Card title="Lots waiting for fettling" actions={qd?.lots && <span className="text-xs text-muted-foreground">{qd.lots.length} lot(s) · {total.toLocaleString()} pieces · lots shaken out {qd.from} to {qd.to}</span>}>
      <ErrorText>{load.error}</ErrorText>
      {!qd ? (
        !load.error && <p className="text-sm text-muted-foreground">Loading…</p>
      ) : !qd.connected ? (
        <p className="py-4 text-center text-sm text-muted-foreground">Shakeout & Recovery isn't connected, so lots waiting can't be shown. Use “Record fettling” and type the lot.</p>
      ) : (
        <>
          {qd.error && <ErrorText>Shakeout & Recovery couldn't be reached just now ({qd.error}). This list may be incomplete.</ErrorText>}
          <QueueTable rows={qd.lots ?? []} onPick={onPick} />
          <p className="mt-2 text-[11px] text-muted-foreground">Waiting = recovered pieces less pieces already taken in by fettling records.</p>
        </>
      )}
    </Card>
  );
}

export function Today() {
  const { can } = useSession();
  const { tz } = usePlant();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [d, setD] = useState<Day>();
  const [open, setOpen] = useState(false);
  const [lot, setLot] = useState<CastingLot>();
  const [tick, setTick] = useState(0);
  const load = useAction();
  const date = params.get("date") ?? "";
  const refresh = useCallback(() => load.run(async () => setD(await api<Day>("day.get", date ? { date } : {}))), [date]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);
  const setDate = (v: string) => setParams(v && v !== d?.today ? { date: v } : {});
  const close = () => {
    setOpen(false);
    setLot(undefined);
  };
  const edit = can("fettling.edit");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">{d && d.date === d.today ? "Today" : "Fettling day"}</h1>
        {d && (
          <>
            <Button size="sm" tone="ghost" onClick={() => setDate(addDays(d.date, -1))} aria-label="Previous day">←</Button>
            <Input type="date" value={d.date} onChange={(e) => e.target.value && setDate(e.target.value)} className="w-40" />
            <Button size="sm" tone="ghost" onClick={() => setDate(addDays(d.date, 1))} aria-label="Next day">→</Button>
            {d.date !== d.today && <Button size="sm" tone="outline" onClick={() => setDate("")}>Today</Button>}
          </>
        )}
        <span className="flex-1" />
        {edit && <Button size="sm" onClick={() => setOpen(true)}>Record fettling</Button>}
      </div>
      <ErrorText>{load.error}</ErrorText>
      {!d ? (
        !load.error && <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <Stat label="Cleaned pieces" value={d.stats.cleaned} tone="text-emerald-700" />
            <Stat label="Pieces taken in" value={d.stats.pieces_in} hint={`${d.stats.lots} lot(s)`} />
            <Stat label="Rejected at fettling" value={d.stats.rejected} tone={d.stats.rejected ? "text-amber-700" : ""} />
            <Stat label="Still in work" value={d.stats.in_work} hint="Taken in, not yet cleaned or rejected." />
            <Stat label="Records" value={d.stats.records} hint={d.stats.typed ? `${d.stats.typed} against typed lots` : undefined} />
          </div>

          {d.date === d.today && <QueueCard reload={tick} onPick={edit ? (l) => { setLot(l); setOpen(true); } : undefined} />}

          <Card title={`Fettling ${d.date === d.today ? "today" : `on ${d.date}`}`}>
            <RecTable rows={d.records} tz={tz} onRow={(r) => nav(recLink(r))} empty="No fettling recorded for this day yet." />
          </Card>

          {d.records.length > 0 && (
            <div className="grid gap-4 lg:grid-cols-2">
              <Card title="By operator"><ProdTable rows={d.by_operator} label="Operator" /></Card>
              <Card title="Rejected by reason">
                <Table rows={d.rejects} rowKey="reason" empty="Nothing rejected." cols={[{ key: "reason", label: "Reason" }, { key: "pieces", label: "Pieces", className: "text-right" }]} />
              </Card>
            </div>
          )}
        </>
      )}
      <RecordForm
        open={open}
        onClose={close}
        lot={lot}
        onSaved={() => {
          close();
          setTick((t) => t + 1);
          void refresh();
        }}
      />
    </div>
  );
}
