import { useCallback, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, Input, Table, useAction } from "@/kit/ui";
import { addDays, type ReconRow } from "@/lib/model";
import { fmtLocal, LotTable, lotLink, pctText, ReconTable, Stat, usePlant } from "./Common";
import { ShakeoutForm } from "./Forms";
import type { Lot, Pour, Schedule, SchedPour } from "./types";

type Day = {
  date: string;
  today: string;
  alertPct: number;
  lots: Lot[];
  parts: ReconRow[];
  stats: { lots: number; estimated: number; recovered: number; rejected: number; sand_kg: number | null; recovery_pct: number | null; low: number; typed: number };
};

const STATE: Record<SchedPour["state"], { label: string; tone: "warn" | "good" | "info" }> = {
  cooling: { label: "Cooling", tone: "info" },
  due: { label: "Due", tone: "warn" },
  partly: { label: "Partly shaken out", tone: "warn" },
};

function ScheduleCard({ onShake, reload }: { onShake: (p: Pour) => void; reload: number }) {
  const { can } = useSession();
  const { tz } = usePlant();
  const [s, setS] = useState<Schedule>();
  const load = useAction();
  useEffect(() => void load.run(async () => setS(await api<Schedule>("schedule.get"))), [reload]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Card title="Shakeout schedule" actions={s && <span className="text-xs text-muted-foreground">Pours of {s.from === s.to ? s.to : `${s.from} to ${s.to}`} · cooling {s.cooling_hours} h</span>}>
      <ErrorText>{load.error}</ErrorText>
      {!s ? (
        !load.error && <p className="text-sm text-muted-foreground">Loading…</p>
      ) : !s.connected ? (
        <p className="py-4 text-center text-sm text-muted-foreground">Pouring isn't connected, so the schedule can't be shown. Use “Record shakeout” and type the pour.</p>
      ) : (
        <>
          {s.error && <ErrorText>Pouring couldn't be reached just now ({s.error}). The schedule may be incomplete.</ErrorText>}
          <Table
            rows={s.pours}
            rowKey="pour_id"
            empty="Nothing waiting for shakeout."
            cols={[
              { key: "pour_id", label: "Pour record", render: (r) => <span className="font-medium">{r.pour_id}</span> },
              { key: "date", label: "Poured" },
              { key: "heat_no", label: "Heat" },
              { key: "pattern_code", label: "Pattern", render: (r) => <span>{r.pattern_code} {r.pair_group_id && <Badge tone="info">Pair</Badge>}</span> },
              { key: "moulds_poured", label: "Moulds", className: "text-right" },
              {
                key: "lines",
                label: "Parts (estimated pieces)",
                render: (r) => (
                  <span className="text-xs">
                    {r.lines.map((l) => (
                      <span key={l.part_no} className="mr-2 inline-block">
                        {l.part_no} ≈ {l.estimated_pieces.toLocaleString()} {l.lot_id && <Badge tone="good">{l.lot_id}</Badge>}
                      </span>
                    ))}
                  </span>
                ),
              },
              { key: "due_at", label: "Earliest due", render: (r) => <span className="text-xs">{fmtLocal(r.due_at, tz)}</span> },
              { key: "state", label: "", render: (r) => <Badge tone={STATE[r.state].tone}>{STATE[r.state].label}</Badge> },
              ...(can("lots.edit") ? [{ key: "x", label: "", render: (r: SchedPour) => <Button size="sm" tone={r.state === "cooling" ? "outline" : "primary"} onClick={() => onShake(r)}>Shake out</Button> }] : []),
            ]}
          />
          <p className="mt-2 text-[11px] text-muted-foreground">Pouring doesn't share the time of each pour, so cooling is counted from the start of the pour's production day. Check the moulds are cool before shaking out.</p>
        </>
      )}
    </Card>
  );
}

export function Today() {
  const { can } = useSession();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [d, setD] = useState<Day>();
  const [open, setOpen] = useState(false);
  const [pour, setPour] = useState<Pour>();
  const [tick, setTick] = useState(0);
  const load = useAction();
  const date = params.get("date") ?? "";
  const refresh = useCallback(() => load.run(async () => setD(await api<Day>("day.get", date ? { date } : {}))), [date]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);
  const setDate = (v: string) => setParams(v && v !== d?.today ? { date: v } : {});
  const close = () => {
    setOpen(false);
    setPour(undefined);
  };
  const saved = () => {
    close();
    setTick((t) => t + 1);
    void refresh();
  };
  const low = d?.lots.filter((l) => l.low) ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">{d && d.date === d.today ? "Today" : "Shakeout day"}</h1>
        {d && (
          <>
            <Button size="sm" tone="ghost" onClick={() => setDate(addDays(d.date, -1))} aria-label="Previous day">←</Button>
            <Input type="date" value={d.date} onChange={(e) => e.target.value && setDate(e.target.value)} className="w-40" />
            <Button size="sm" tone="ghost" onClick={() => setDate(addDays(d.date, 1))} aria-label="Next day">→</Button>
            {d.date !== d.today && <Button size="sm" tone="outline" onClick={() => setDate("")}>Today</Button>}
          </>
        )}
        <span className="flex-1" />
        {can("lots.edit") && <Button size="sm" onClick={() => setOpen(true)}>Record shakeout</Button>}
      </div>
      <ErrorText>{load.error}</ErrorText>
      {!d ? (
        !load.error && <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <Stat label="Recovered pieces" value={d.stats.recovered} tone="text-emerald-700" hint="Counted after shakeout." />
            <Stat label="Estimated pieces" value={d.stats.estimated} hint="Estimate from the pours (moulds × cavities)." />
            <Stat label="Recovery" value={pctText(d.stats.recovery_pct)} tone={d.stats.recovery_pct !== null && d.stats.recovery_pct < d.alertPct ? "text-amber-700" : ""} hint={`Alert under ${d.alertPct}%`} />
            <Stat label="Rejected at shakeout" value={d.stats.rejected} tone={d.stats.rejected ? "text-amber-700" : ""} />
            <Stat label="Casting lots" value={d.stats.lots} hint={d.stats.typed ? `${d.stats.typed} typed` : d.stats.sand_kg !== null ? `${d.stats.sand_kg.toLocaleString()} kg sand recovered` : undefined} />
          </div>

          {d.date === d.today && <ScheduleCard reload={tick} onShake={(p) => { setPour(p); setOpen(true); }} />}

          {low.length > 0 && (
            <Card title={<span className="text-amber-800">Lots under {d.alertPct}% recovery</span>}>
              <LotTable rows={low} onRow={(l) => nav(lotLink(l))} />
            </Card>
          )}

          <Card title={`Casting lots made ${d.date === d.today ? "today" : `on ${d.date}`}`}>
            <LotTable rows={d.lots} onRow={(l) => nav(lotLink(l))} empty="No shakeouts recorded for this day yet." />
          </Card>

          {d.parts.length > 0 && (
            <Card title="By part: estimated against recovered">
              <ReconTable rows={d.parts} label="Part" />
            </Card>
          )}
        </>
      )}
      <ShakeoutForm open={open} onClose={close} onSaved={saved} pour={pour} />
    </div>
  );
}
