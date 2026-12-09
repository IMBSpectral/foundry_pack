import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, Input, Table, useAction } from "@/kit/ui";
import { addDays } from "@/lib/model";
import { AllocForm, ExceptionForm, PourForm, ScheduleForm, type SchedLine } from "./Forms";
import { fmtTime, layoutText, usePlant } from "./Pickers";
import type { Heat, PairTotal, PartTotal, Pour } from "./types";

type Day = {
  date: string;
  today: string;
  heats: Heat[];
  schedule: (SchedLine & { pair_group_id: string | null; from_pattern: boolean; allocated: number; poured: number })[];
  parts: PartTotal[];
  pair_groups: PairTotal[];
  stats: { moulds_poured: number; estimated_pieces: number; heats_poured: number; exceptions: number; open_heats: number };
};

export function Stat({ label, value, tone, hint }: { label: string; value: number | string; tone?: string; hint?: string }) {
  return (
    <div className="rounded-lg border bg-card px-4 py-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`text-2xl font-semibold ${tone ?? ""}`}>{typeof value === "number" ? value.toLocaleString() : value}</p>
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

export const heatLink = (h: { heat_no: string; date: string }) => `/heats/${encodeURIComponent(h.heat_no)}?date=${h.date}`;
export const statusBadge = (s: "open" | "closed") => (s === "closed" ? <Badge tone="good">Closed</Badge> : <Badge tone="warn">Open</Badge>);
export const estimateText = (p: Pick<Pour, "lines">) => p.lines.map((l) => `${l.part_no} ≈ ${l.estimated_pieces.toLocaleString()}`).join(" · ");

export function PourTable({ rows, onRow, tz, showHeat }: { rows: Pour[]; onRow?: (p: Pour) => void; tz: number; showHeat?: boolean }) {
  return (
    <Table
      rows={rows}
      onRow={onRow}
      empty="Nothing poured yet."
      cols={[
        { key: "pour_id", label: "Pour record", render: (r) => <span className="font-medium">{r.pour_id}</span> },
        ...(showHeat ? [{ key: "heat_no", label: "Heat", render: (r: Pour) => <Link className="hover:underline" to={heatLink(r)} onClick={(e) => e.stopPropagation()}>{r.heat_no}</Link> }] : []),
        {
          key: "pattern_code",
          label: "Pattern",
          render: (r) => (
            <span>
              {r.pattern_code} {r.pair_group_id && <Badge tone="info">Pair</Badge>} {!r.from_pattern && <Badge tone="warn">Typed</Badge>}
              <span className="block text-xs text-muted-foreground">{layoutText(r.layout)}</span>
            </span>
          ),
        },
        { key: "moulds_poured", label: "Moulds poured", className: "text-right" },
        { key: "moulds_scrapped", label: "Scrapped", className: "text-right" },
        { key: "lines", label: "Estimated pieces (estimate)", render: (r) => <span className="text-xs">{estimateText(r)}</span> },
        { key: "temp_c", label: "°C", render: (r) => (r.temp_c ?? "—") },
        { key: "ladle", label: "Ladle" },
        { key: "operator", label: "Team" },
        { key: "time", label: "Time", render: (r) => (r.start_at || r.end_at ? `${fmtTime(r.start_at, tz) || "?"}–${fmtTime(r.end_at, tz) || "?"}` : "—") },
      ]}
    />
  );
}

export function Today() {
  const { can } = useSession();
  const { tz } = usePlant();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [d, setD] = useState<Day>();
  const [modal, setModal] = useState<"pour" | "alloc" | "exc" | "sched" | null>(null);
  const [pourHeat, setPourHeat] = useState<{ heat_no: string; date: string }>();
  const [schedLine, setSchedLine] = useState<SchedLine>();
  const load = useAction();
  const act = useAction();
  const date = params.get("date") ?? "";
  const refresh = useCallback(() => load.run(async () => setD(await api<Day>("day.get", date ? { date } : {}))), [date]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);
  const day = d?.date ?? date;
  const setDate = (v: string) => setParams(v && v !== d?.today ? { date: v } : {});
  const close = () => {
    setModal(null);
    setPourHeat(undefined);
    setSchedLine(undefined);
  };
  const saved = () => {
    close();
    void refresh();
  };
  const edit = can("pours.edit");
  const known = d?.heats.map((h) => h.heat_no) ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">{d && d.date === d.today ? "Today" : "Pouring day"}</h1>
        {d && (
          <>
            <Button size="sm" tone="ghost" onClick={() => setDate(addDays(d.date, -1))} aria-label="Previous day">←</Button>
            <Input type="date" value={d.date} onChange={(e) => e.target.value && setDate(e.target.value)} className="w-40" />
            <Button size="sm" tone="ghost" onClick={() => setDate(addDays(d.date, 1))} aria-label="Next day">→</Button>
            {d.date !== d.today && <Button size="sm" tone="outline" onClick={() => setDate("")}>Today</Button>}
          </>
        )}
        <span className="flex-1" />
        {edit && d && (
          <>
            <Button size="sm" tone="outline" onClick={() => setModal("sched")}>Schedule moulds</Button>
            <Button size="sm" tone="outline" onClick={() => setModal("alloc")}>Allocate to heat</Button>
            <Button size="sm" tone="outline" onClick={() => setModal("exc")}>Exception</Button>
            <Button size="sm" onClick={() => setModal("pour")}>Record pour</Button>
          </>
        )}
      </div>
      <ErrorText>{load.error || act.error}</ErrorText>
      {!d ? (
        !load.error && <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Moulds poured" value={d.stats.moulds_poured} tone="text-emerald-700" />
            <Stat label="Estimated pieces" value={d.stats.estimated_pieces} hint="Estimate: moulds × cavities. Not recovered or accepted pieces." />
            <Stat label="Heats poured" value={d.stats.heats_poured} />
            <Stat label="Pouring exceptions" value={d.stats.exceptions} tone={d.stats.exceptions ? "text-amber-700" : ""} />
          </div>

          <Card title="Pouring schedule">
            <Table
              rows={d.schedule}
              empty="Nothing scheduled for this day."
              onRow={edit ? (r) => { setSchedLine(r); setModal("sched"); } : undefined}
              cols={[
                { key: "pattern_code", label: "Pattern", render: (r) => <span className="font-medium">{r.pattern_code} {r.pair_group_id && <Badge tone="info">Pair</Badge>} {!r.from_pattern && <Badge tone="warn">Typed</Badge>}</span> },
                { key: "layout", label: "Parts × cavities", render: (r) => <span className="text-xs">{layoutText(r.layout)}</span> },
                { key: "moulds_planned", label: "Planned", className: "text-right" },
                { key: "allocated", label: "Allocated", className: "text-right" },
                { key: "poured", label: "Poured", className: "text-right" },
                { key: "left", label: "Still to pour", className: "text-right", render: (r) => <span className={r.poured >= r.moulds_planned ? "text-emerald-700" : ""}>{Math.max(0, r.moulds_planned - r.poured)}</span> },
                { key: "note", label: "Note" },
                ...(edit
                  ? [{
                      key: "x",
                      label: "",
                      render: (r: SchedLine) => (
                        <Button size="sm" tone="ghost" disabled={act.busy} onClick={(e) => { e.stopPropagation(); if (confirm(`Take ${r.pattern_code} off the schedule?`)) void act.run(async () => { await api("schedule.remove", { id: r.id }); toast.success("Removed"); await refresh(); }); }}>✕</Button>
                      ),
                    }]
                  : []),
              ]}
            />
          </Card>

          {d.heats.length === 0 && <Card title="Heats"><p className="py-6 text-center text-sm text-muted-foreground">No heats recorded for this day yet. Record a pour or allocate moulds to a heat.</p></Card>}
          {d.heats.map((h) => (
            <Card
              key={h.heat_key}
              title={
                <span className="flex flex-wrap items-center gap-2">
                  <Link to={heatLink(h)} className="hover:underline">Heat {h.heat_no}</Link>
                  <span className="font-normal text-muted-foreground">{h.furnace || "—"}{h.grade ? ` · ${h.grade}` : ""}{h.tapped_kg ? ` · ${h.tapped_kg.toLocaleString()} kg tapped` : ""}</span>
                  {statusBadge(h.status)}
                  {!h.from_melting && <Badge>Typed heat</Badge>}
                  {h.exceptions.length > 0 && <Badge tone="warn">{h.exceptions.length} exception(s)</Badge>}
                </span>
              }
              actions={
                <>
                  <Button size="sm" tone="ghost" onClick={() => nav(heatLink(h))}>Open</Button>
                  {edit && h.status === "open" && <Button size="sm" tone="outline" onClick={() => { setPourHeat(h); setModal("pour"); }}>Record pour</Button>}
                </>
              }
            >
              <p className="mb-2 text-xs text-muted-foreground">
                Allocated {h.recon.allocated} · poured {h.recon.poured} · scrapped {h.recon.scrapped}
                {h.allocations.length > 0 && ` · ${h.allocations.map((a) => `${a.pattern_code} ${a.moulds}`).join(", ")}`}
                {" · "}estimated {h.estimated_pieces.toLocaleString()} pcs (estimate)
              </p>
              <PourTable rows={h.pours} tz={tz} onRow={() => nav(heatLink(h))} />
            </Card>
          ))}

          {d.parts.length > 0 && (
            <Card title="By part (estimate: moulds × cavities)">
              <Table
                rows={d.parts}
                rowKey="part_no"
                cols={[
                  { key: "part_no", label: "Part", render: (r) => <span className="font-medium">{r.part_no}</span> },
                  { key: "moulds_poured", label: "Moulds poured", className: "text-right" },
                  { key: "estimated_pieces", label: "Estimated pieces", className: "text-right", render: (r) => r.estimated_pieces.toLocaleString() },
                ]}
              />
              <p className="mt-2 text-[11px] text-muted-foreground">A pair pattern's moulds count against each part it makes. These are estimates, not recovered or accepted pieces.</p>
            </Card>
          )}
        </>
      )}

      {d && (
        <>
          <PourForm open={modal === "pour"} onClose={close} onSaved={saved} date={day} heat={pourHeat} known={known} />
          <AllocForm open={modal === "alloc"} onClose={close} onSaved={saved} date={day} known={known} />
          <ExceptionForm open={modal === "exc"} onClose={close} onSaved={saved} date={day} known={known} />
          <ScheduleForm open={modal === "sched"} onClose={close} onSaved={saved} date={day} line={schedLine} />
        </>
      )}
    </div>
  );
}
