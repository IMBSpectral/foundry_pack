import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, Input, Table, useAction } from "@/kit/ui";
import { addDays, type PartNeed, type ReadyRow } from "@/lib/model";
import { LinkState, Stat, type MasterState } from "./common";
import { PlanLineForm, type TypedLine } from "./Forms";

type Ready = {
  date: string;
  today: string;
  source: "planning" | "typed";
  planState: { connected: boolean; error: string | null };
  patternsState: MasterState;
  plan: { order_id: string; part_no: string; pattern_code: string; planned_moulds: number; planned_pieces: number | null }[];
  typed: TypedLine[];
  needs: PartNeed[];
  rows: ReadyRow[];
  stats: { parts: number; short: number; no_box: number; ready: number };
};

export function Readiness() {
  const { can } = useSession();
  const [params, setParams] = useSearchParams();
  const [d, setD] = useState<Ready>();
  const [form, setForm] = useState<{ line?: TypedLine } | null>(null);
  const load = useAction();
  const act = useAction();
  const date = params.get("date") ?? "";
  const refresh = useCallback(() => load.run(async () => setD(await api<Ready>("readiness.get", date ? { date } : {}))), [date]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);
  const setDate = (v: string) => setParams(v && v !== d?.today ? { date: v } : {});
  const edit = can("cores.edit");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">Core readiness</h1>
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
          <Button size="sm" tone="outline" disabled={act.busy} onClick={() => void act.run(async () => { await api("patterns.sync"); toast.success("Layouts refreshed"); await refresh(); })}>Refresh layouts</Button>
        )}
      </div>
      <ErrorText>{load.error || act.error}</ErrorText>
      {d && (
        <>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {d.source === "planning" ? <span className="text-xs text-muted-foreground">Planned moulds from Production Planning (approved plan).</span> : <LinkState name="Production Planning" state={d.planState} />}
            <LinkState name="Pattern & Tooling (layouts)" state={d.patternsState} />
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Parts planned" value={d.stats.parts} />
            <Stat label="Ready" value={d.stats.ready} tone="text-emerald-700" />
            <Stat label="Short of cores" value={d.stats.short} tone={d.stats.short ? "text-red-700" : ""} />
            <Stat label="No core box" value={d.stats.no_box} hint="Parts with no active core box: cores not needed, or the box is missing." />
          </div>
          <Card title={`Cores needed for ${d.date}`}>
            <Table
              rows={d.rows.map((r) => ({ ...r, id: `${r.part_no}|${r.core_box ?? ""}` }))}
              empty={d.source === "planning" ? "Nothing planned for this day in Production Planning." : "No moulds planned for this day. Add them below."}
              cols={[
                { key: "part_no", label: "Part", render: (r) => <span className="font-medium">{r.part_no}</span> },
                { key: "core_box", label: "Core box", render: (r) => r.core_box ?? "—" },
                { key: "moulds", label: "Moulds planned", className: "text-right" },
                { key: "pieces", label: "Castings planned", className: "text-right" },
                { key: "cores_per_piece", label: "Cores / casting", className: "text-right", render: (r) => r.cores_per_piece ?? "—" },
                { key: "needed", label: "Cores needed", className: "text-right", render: (r) => r.needed?.toLocaleString() ?? "—" },
                { key: "available", label: "Cores in stock", className: "text-right", render: (r) => r.available?.toLocaleString() ?? "—" },
                {
                  key: "state",
                  label: "",
                  render: (r) => (r.state === "ready" ? <Badge tone="good">Ready</Badge> : r.state === "short" ? <Badge tone="bad">Short {r.short}</Badge> : <Badge>No core box</Badge>),
                },
              ]}
            />
            <p className="mt-2 text-[11px] text-muted-foreground">
              Castings planned = moulds × cavities of the part in its pattern (a pair pattern's moulds count for each part it makes). Cores needed = castings × cores per casting. Stock is today's OK cores not yet issued.
            </p>
          </Card>
          {d.source === "planning" ? (
            <Card title="Plan lines from Production Planning">
              <Table
                rows={d.plan.map((p, i) => ({ ...p, id: String(i) }))}
                empty="No approved plan lines."
                cols={[
                  { key: "order_id", label: "Order" },
                  { key: "part_no", label: "Part" },
                  { key: "pattern_code", label: "Pattern" },
                  { key: "planned_moulds", label: "Moulds", className: "text-right" },
                  { key: "planned_pieces", label: "Pieces", className: "text-right", render: (r) => r.planned_pieces ?? "—" },
                ]}
              />
            </Card>
          ) : (
            <Card title="Moulds planned (typed here)" actions={edit && <Button size="sm" onClick={() => setForm({})}>Add part</Button>}>
              <Table
                rows={d.typed}
                onRow={edit ? (line) => setForm({ line }) : undefined}
                empty="Nothing typed for this day."
                cols={[
                  { key: "part_no", label: "Part", render: (r) => <span className="font-medium">{r.part_no}</span> },
                  { key: "pattern_code", label: "Pattern" },
                  { key: "moulds", label: "Moulds", className: "text-right" },
                  { key: "pieces_per_mould", label: "Castings / mould", className: "text-right" },
                  { key: "note", label: "Note" },
                  ...(edit
                    ? [{ key: "x", label: "", render: (r: TypedLine) => <Button size="sm" tone="ghost" disabled={act.busy} onClick={(e) => { e.stopPropagation(); if (confirm(`Remove ${r.part_no} from the plan?`)) void act.run(async () => { await api("plan.remove", { id: r.id }); await refresh(); }); }}>✕</Button> }]
                    : []),
                ]}
              />
            </Card>
          )}
          <PlanLineForm open={!!form} onClose={() => setForm(null)} onSaved={() => { setForm(null); void refresh(); }} date={d.date} line={form?.line} />
        </>
      )}
    </div>
  );
}
