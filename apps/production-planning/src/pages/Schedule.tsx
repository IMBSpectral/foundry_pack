import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { PendingChange, RevisionHistory, type Rev } from "@/kit/revisions";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, cx, ErrorText, Field, Input, Select, Table, Textarea, useAction } from "@/kit/ui";
import {
  addDays,
  capacityLoad,
  linesToRows,
  materialByGrade,
  PLAN_LABELS,
  rowsToLines,
  suggestSchedule,
  type Capacity,
  type DayLoad,
  type GridRow,
  type PartInfo,
  type PlanData,
  type PlanLine,
} from "@/lib/model";
import { fmtDay, LinkNote, num, priorityBadge, type LinkState, type OrderRow } from "./common";

type PlanOrder = OrderRow & { planned_elsewhere: number };
type Week = {
  week_start: string;
  days: string[];
  today: string;
  plan: { plan_id: string; status: string; rev: string; pending_rev: string; approved_at: string | null; updated_at: string | null; updated_by: string } | null;
  approved: PlanData | null;
  current: PlanData | null;
  revisions: Rev<PlanData>[];
  orders: PlanOrder[];
  parts: Record<string, PartInfo & { description: string }>;
  partsState: LinkState;
  capacity: Capacity;
  shifts: string[];
  fourEyes: boolean;
};

function showPlan(d: PlanData, f: string) {
  if (f === "remarks") return d.remarks || "—";
  const lines = d.lines ?? [];
  const moulds = lines.reduce((s, l) => s + l.moulds, 0);
  const byDay = new Map<string, number>();
  for (const l of lines) byDay.set(l.date, (byDay.get(l.date) ?? 0) + l.moulds);
  return (
    <span>
      {lines.length} line(s), {moulds.toLocaleString()} moulds
      <span className="block text-xs text-muted-foreground">{[...byDay].sort().map(([d, m]) => `${fmtDay(d)}: ${m}`).join(" · ") || "Empty"}</span>
    </span>
  );
}

function Bar({ value, cap, unit }: { value: number; cap: number | null; unit: string }) {
  if (!cap) return <span className="text-[11px] text-muted-foreground">{num(value, 1)} {unit}</span>;
  const pct = Math.round((value / cap) * 100);
  const tone = pct > 100 ? "bg-red-500" : pct >= 90 ? "bg-amber-500" : "bg-emerald-500";
  return (
    <div title={`${num(value, 1)} of ${num(cap, 1)} ${unit} (${pct}%)`}>
      <div className="h-1.5 overflow-hidden rounded bg-muted">
        <div className={cx("h-full", tone)} style={{ width: `${Math.min(100, pct)}%` }} />
      </div>
      <span className={cx("text-[11px]", pct > 100 ? "font-medium text-red-700" : "text-muted-foreground")}>{pct}%</span>
    </div>
  );
}

export function Schedule() {
  const { can } = useSession();
  const [params, setParams] = useSearchParams();
  const week = params.get("week") ?? "";
  const [w, setW] = useState<Week>();
  const [view, setView] = useState<"draft" | "approved">("draft");
  const [rows, setRows] = useState<GridRow[]>([]);
  const [remarks, setRemarks] = useState("");
  const [note, setNote] = useState("");
  const [dirty, setDirty] = useState(false);
  const [adding, setAdding] = useState({ order_id: "", shift: "" });
  const load = useAction();
  const act = useAction();

  const refresh = useCallback(
    () =>
      load.run(async () => {
        const r = await api<Week>("plans.get", { week });
        setW(r);
        const draft = r.revisions.find((x) => x.status === "draft");
        const data = draft?.snapshot ?? r.current ?? { lines: [], remarks: "" };
        setRows(linesToRows(data.lines ?? []));
        setRemarks(data.remarks ?? "");
        setNote("");
        setDirty(false);
        setView(draft || r.plan?.status !== "approved" ? "draft" : "approved");
      }),
    [week], // eslint-disable-line react-hooks/exhaustive-deps
  );
  useEffect(() => void refresh(), [refresh]);

  const orderMap = useMemo(() => new Map((w?.orders ?? []).map((o) => [o.order_id.toUpperCase(), o])), [w]);
  const draft = w?.revisions.find((x) => x.status === "draft");
  const showingApproved = view === "approved" && !!w?.approved;
  const shownRows = useMemo(() => (showingApproved ? linesToRows(w!.approved!.lines) : rows), [showingApproved, w, rows]);
  const lines: PlanLine[] = useMemo(() => {
    if (!w) return [];
    return rowsToLines(shownRows, w.days).map((l) => {
      const o = orderMap.get(l.order_id.toUpperCase());
      return { ...l, part_no: o?.part_no ?? "?", pattern_code: o?.pattern_code ?? "", cavities: o?.cavities ?? 0 };
    });
  }, [w, shownRows, orderMap]);
  const load_ = useMemo<DayLoad[]>(() => (w ? capacityLoad(lines, w.parts, w.capacity, w.days) : []), [w, lines]);
  const grades = useMemo(() => (w ? materialByGrade(lines, w.parts) : []), [w, lines]);

  if (!w) return load.error ? <ErrorText>{load.error}</ErrorText> : <p className="text-sm text-muted-foreground">Loading…</p>;
  const editable = can("plan.edit") && !showingApproved;
  const goWeek = (d: string) => {
    if (dirty && !confirm("Leave without saving the schedule?")) return;
    setParams({ week: d });
  };
  const setCell = (key: string, date: string, val: string) => {
    const n = val === "" ? 0 : Math.max(0, Math.floor(Number(val) || 0));
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, cells: { ...r.cells, [date]: n } } : r)));
    setDirty(true);
  };
  const setRow = (key: string, patch: Partial<GridRow>) => {
    if (patch.shift !== undefined) {
      const row = rows.find((r) => r.key === key);
      if (row && rows.some((r) => r.key === `${row.order_id.toUpperCase()}|${patch.shift}`)) return act.setError(`${row.order_id} already has a row for that shift.`);
    }
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch, key: patch.shift !== undefined ? `${r.order_id.toUpperCase()}|${patch.shift}` : r.key } : r)));
    setDirty(true);
  };
  const openOrders = w.orders.filter((o) => o.status === "open");
  const gridSum = (id: string) => rows.filter((r) => r.order_id.toUpperCase() === id.toUpperCase()).reduce((s, r) => s + Object.values(r.cells).reduce((a, b) => a + (Number(b) || 0), 0), 0);

  const suggest = () => {
    if (!w.capacity.mouldsPerDay) return act.setError("Set moulding capacity (moulds per hour and hours per day) in Admin → Settings first.");
    const days = w.days.filter((d) => d >= w.today);
    const used = Object.fromEntries(w.days.map((d) => [d, rows.reduce((s, r) => s + (Number(r.cells[d]) || 0), 0)]));
    const cands = openOrders.filter((o) => o.moulds_needed).map((o) => ({ ...o, remaining: Math.max(0, (o.moulds_needed ?? 0) - o.planned_elsewhere - gridSum(o.order_id)) }));
    const adds = suggestSchedule(cands, days, used, w.capacity.mouldsPerDay);
    if (!adds.length) return toast.info("Nothing to add: no free capacity or nothing left to plan.");
    setRows((rs) => {
      const next = rs.map((r) => ({ ...r, cells: { ...r.cells } }));
      for (const a of adds) {
        let r = next.find((x) => x.order_id.toUpperCase() === a.order_id.toUpperCase() && x.shift === "");
        if (!r) next.push((r = { key: `${a.order_id.toUpperCase()}|`, order_id: a.order_id, shift: "", line: "", furnace: "", team: "", cells: {} }));
        r.cells[a.date] = (r.cells[a.date] ?? 0) + a.moulds;
      }
      return next;
    });
    setDirty(true);
    toast.success(`Added ${adds.reduce((s, a) => s + a.moulds, 0).toLocaleString()} moulds. Check and save the draft.`);
  };

  const doit = (action: string, body: Record<string, unknown>, msg: string) =>
    act.run(async () => {
      await api(action, { week: w.week_start, ...body });
      toast.success(msg);
      await refresh();
    });

  const totalMoulds = lines.reduce((s, l) => s + l.moulds, 0);
  const totalPieces = lines.reduce((s, l) => s + l.moulds * l.cavities, 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" tone="outline" onClick={() => goWeek(addDays(w.week_start, -7))}>← Previous</Button>
        <Input type="date" className="w-40" value={w.week_start} onChange={(e) => e.target.value && goWeek(e.target.value)} />
        <Button size="sm" tone="outline" onClick={() => goWeek(addDays(w.week_start, 7))}>Next →</Button>
        <Button size="sm" tone="ghost" onClick={() => goWeek(w.today)}>This week</Button>
        <h1 className="ml-2 text-lg font-semibold">{w.plan?.plan_id ?? `PL-${w.week_start}`}</h1>
        {w.plan?.status === "approved" ? <Badge tone="good">Approved · rev {w.plan.rev}</Badge> : w.plan ? <Badge tone="warn">Not approved yet</Badge> : <Badge>No plan yet</Badge>}
        {w.plan?.pending_rev && <Badge tone="info">Rev {w.plan.pending_rev} waiting</Badge>}
        <span className="flex-1" />
        {w.approved && (draft || dirty) && (
          <Select className="w-52" value={view} onChange={(e) => setView(e.target.value as "draft" | "approved")}>
            <option value="draft">{draft ? `Draft rev ${draft.rev}` : "Your changes"}</option>
            <option value="approved">Approved rev {w.plan?.rev}</option>
          </Select>
        )}
      </div>
      <p className="text-xs text-muted-foreground">Only the approved plan is served to other modules. {w.plan?.status === "approved" ? `They see rev ${w.plan.rev}.` : "They see nothing for this week yet."}</p>
      <ErrorText>{act.error}</ErrorText>

      {draft && !dirty && (
        <PendingChange
          draft={draft}
          current={(w.approved ?? w.current ?? { lines: [], remarks: "" }) as PlanData}
          approved={w.plan?.status === "approved"}
          currentRev={w.plan?.rev ?? ""}
          labels={PLAN_LABELS}
          show={showPlan}
          approvePerm="plan.approve"
          fourEyes={w.fourEyes}
          busy={act.busy}
          onApprove={() => void doit("plans.approve", {}, `Plan rev ${draft.rev} approved`)}
          onReject={(n) => void doit("plans.reject", { note: n }, "Rejected")}
          onDiscard={() => void doit("plans.discard", {}, "Draft discarded")}
        />
      )}

      <Card
        title={showingApproved ? `Approved schedule · rev ${w.plan?.rev}` : draft ? `Draft schedule · rev ${draft.rev}` : "Schedule"}
        actions={
          editable && (
            <div className="flex gap-2">
              <Button size="sm" tone="outline" onClick={suggest} title="Fill free moulding capacity from today with open orders, most urgent first">Fill free capacity</Button>
            </div>
          )
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="px-2 py-2 font-medium">Order · part · pattern</th>
                <th className="px-2 py-2 font-medium">Shift</th>
                <th className="px-2 py-2 font-medium">Line / furnace / team</th>
                {w.days.map((d) => (
                  <th key={d} className={cx("px-1 py-2 text-center font-medium", d === w.today && "bg-sky-50 text-sky-900")}>{fmtDay(d)}</th>
                ))}
                <th className="px-2 py-2 text-right font-medium">Moulds</th>
                <th className="px-2 py-2 text-right font-medium">Pieces</th>
                {editable && <th />}
              </tr>
            </thead>
            <tbody>
              {shownRows.map((r) => {
                const o = orderMap.get(r.order_id.toUpperCase());
                const m = Object.values(r.cells).reduce((s, n) => s + (Number(n) || 0), 0);
                const late = o && w.days.some((d) => (r.cells[d] ?? 0) > 0 && d > o.due_date);
                return (
                  <tr key={r.key} className="border-b align-top">
                    <td className="px-2 py-1.5">
                      <div className="flex items-center gap-1">
                        {o && priorityBadge(o.priority)}
                        <Link to={`/orders/${encodeURIComponent(r.order_id)}`} className="font-medium hover:underline">{r.order_id}</Link>
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        {o ? `${o.part_no} · ${o.pattern_code || "no pattern"} (${o.cavities ?? "?"} cav.) · due ${fmtDay(o.due_date)}` : "Order not found"}
                        {o && o.status !== "open" && <> · <span className="text-red-700">{o.status}</span></>}
                        {late && <> · <span className="text-amber-700">after due date</span></>}
                      </div>
                    </td>
                    <td className="px-2 py-1.5">
                      {editable ? (
                        <Select className="h-8 w-20 px-1 text-xs" value={r.shift} onChange={(e) => setRow(r.key, { shift: e.target.value })}>
                          <option value="">Day</option>
                          {w.shifts.map((s) => <option key={s}>{s}</option>)}
                        </Select>
                      ) : (
                        r.shift || "Day"
                      )}
                    </td>
                    <td className="px-2 py-1.5">
                      {editable ? (
                        <div className="flex gap-1">
                          <Input className="h-8 w-20 px-1.5 text-xs" placeholder="Line" value={r.line} onChange={(e) => setRow(r.key, { line: e.target.value })} />
                          <Input className="h-8 w-20 px-1.5 text-xs" placeholder="Furnace" value={r.furnace} onChange={(e) => setRow(r.key, { furnace: e.target.value })} />
                          <Input className="h-8 w-20 px-1.5 text-xs" placeholder="Team" value={r.team} onChange={(e) => setRow(r.key, { team: e.target.value })} />
                        </div>
                      ) : (
                        <span className="text-xs">{[r.line, r.furnace, r.team].filter(Boolean).join(" · ") || "—"}</span>
                      )}
                    </td>
                    {w.days.map((d) => (
                      <td key={d} className={cx("px-1 py-1.5 text-center", d === w.today && "bg-sky-50/60")}>
                        {editable ? (
                          <Input className="h-8 w-16 px-1 text-center text-xs" inputMode="numeric" value={r.cells[d] ? String(r.cells[d]) : ""} onChange={(e) => setCell(r.key, d, e.target.value)} />
                        ) : (
                          <span className={r.cells[d] ? "font-medium" : "text-muted-foreground"}>{r.cells[d] || "·"}</span>
                        )}
                      </td>
                    ))}
                    <td className="px-2 py-1.5 text-right font-medium">{m.toLocaleString()}</td>
                    <td className="px-2 py-1.5 text-right">{o?.cavities ? (m * o.cavities).toLocaleString() : "—"}</td>
                    {editable && (
                      <td className="px-1 py-1.5">
                        <Button size="sm" tone="ghost" aria-label="Remove row" onClick={() => { setRows((rs) => rs.filter((x) => x.key !== r.key)); setDirty(true); }}>✕</Button>
                      </td>
                    )}
                  </tr>
                );
              })}
              {!shownRows.length && (
                <tr>
                  <td colSpan={w.days.length + 6} className="py-6 text-center text-sm text-muted-foreground">Nothing scheduled this week.</td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr className="border-t text-xs">
                <td className="px-2 py-2 font-medium" colSpan={3}>
                  Moulds per day
                  <span className="block font-normal text-muted-foreground">{w.capacity.mouldsPerDay ? `Moulding capacity ${w.capacity.mouldsPerDay.toLocaleString()} / day` : "Moulding capacity not set (Admin → Settings)"}</span>
                </td>
                {load_.map((d) => (
                  <td key={d.date} className="px-1 py-2 text-center align-top">
                    <span className={cx("font-semibold", d.overMoulds && "text-red-700")}>{d.moulds.toLocaleString()}</span>
                    <Bar value={d.moulds} cap={d.mouldCap} unit="moulds" />
                  </td>
                ))}
                <td className="px-2 py-2 text-right font-semibold">{totalMoulds.toLocaleString()}</td>
                <td className="px-2 py-2 text-right font-semibold">{totalPieces.toLocaleString()}</td>
                {editable && <td />}
              </tr>
              <tr className="text-xs">
                <td className="px-2 py-2 font-medium" colSpan={3}>
                  Metal per day (kg)
                  <span className="block font-normal text-muted-foreground">{w.capacity.kgPerDay ? `Furnace capacity ${w.capacity.heatsPerDay} heats × ${num(w.capacity.kgPerHeat)} kg = ${num(w.capacity.kgPerDay)} kg / day` : "Furnace capacity not set (Admin → Settings)"}</span>
                </td>
                {load_.map((d) => (
                  <td key={d.date} className="px-1 py-2 text-center align-top">
                    <span className={cx("font-semibold", d.overFurnace && "text-red-700")}>{num(d.kg)}</span>
                    <Bar value={d.kg} cap={d.kgCap} unit="kg" />
                    {d.heats !== null && d.kg > 0 && <span className="block text-[11px] text-muted-foreground">{d.heats} heat(s)</span>}
                    {d.missingWeight.length > 0 && <span className="block text-[11px] text-amber-700" title={`No weight for ${d.missingWeight.join(", ")}`}>+ {d.missingWeight.length} part(s) w/o weight</span>}
                  </td>
                ))}
                <td colSpan={editable ? 3 : 2} />
              </tr>
            </tfoot>
          </table>
        </div>

        {editable && (
          <div className="mt-4 space-y-3 border-t pt-4">
            <div className="flex flex-wrap items-end gap-2">
              <Field label="Add an order to the schedule" className="min-w-[260px] flex-1">
                <Select value={adding.order_id} onChange={(e) => setAdding({ ...adding, order_id: e.target.value })}>
                  <option value="">Choose an open order</option>
                  {openOrders.map((o) => {
                    const left = o.moulds_needed === null ? null : Math.max(0, o.moulds_needed - o.planned_elsewhere - gridSum(o.order_id));
                    return (
                      <option key={o.order_id} value={o.order_id} disabled={!o.pattern_code}>
                        {o.order_id} · {o.part_no} · {o.priority}{o.overdue ? " · OVERDUE" : ""} · due {o.due_date} · {o.pattern_code ? `${left?.toLocaleString()} moulds to plan` : "no pattern yet"}
                      </option>
                    );
                  })}
                </Select>
              </Field>
              {w.shifts.length > 0 && (
                <Field label="Shift" className="w-28">
                  <Select value={adding.shift} onChange={(e) => setAdding({ ...adding, shift: e.target.value })}>
                    <option value="">Day</option>
                    {w.shifts.map((s) => <option key={s}>{s}</option>)}
                  </Select>
                </Field>
              )}
              <Button
                tone="outline"
                disabled={!adding.order_id}
                onClick={() => {
                  const key = `${adding.order_id.toUpperCase()}|${adding.shift}`;
                  if (rows.some((r) => r.key === key)) return act.setError("That order and shift is already in the schedule.");
                  act.setError(undefined);
                  setRows((rs) => [...rs, { key, order_id: adding.order_id, shift: adding.shift, line: "", furnace: "", team: "", cells: {} }]);
                  setAdding({ order_id: "", shift: "" });
                  setDirty(true);
                }}
              >
                Add row
              </Button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Remarks (part of the plan)"><Textarea value={remarks} onChange={(e) => { setRemarks(e.target.value); setDirty(true); }} /></Field>
              <Field label="Reason for this change (for the approver)"><Textarea value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            </div>
            <div className="flex items-center gap-2">
              <Button
                disabled={act.busy || !dirty}
                onClick={() =>
                  void act.run(async () => {
                    const r = await api<{ rev: string }>("plans.save", { week: w.week_start, lines: rowsToLines(rows, w.days), remarks, note });
                    toast.success(`Draft rev ${r.rev} saved and waiting for approval`);
                    await refresh();
                  })
                }
              >
                Save draft for approval
              </Button>
              {dirty && <Button tone="ghost" onClick={() => void refresh()}>Undo changes</Button>}
              {dirty && <span className="text-xs text-amber-700">Unsaved changes</span>}
            </div>
          </div>
        )}
        {!editable && remarks && !showingApproved && <p className="mt-3 whitespace-pre-wrap rounded-md bg-muted/50 p-3 text-sm">{remarks}</p>}
        {showingApproved && w.approved?.remarks && <p className="mt-3 whitespace-pre-wrap rounded-md bg-muted/50 p-3 text-sm">{w.approved.remarks}</p>}
      </Card>

      <Card title={`Material requirement · ${showingApproved ? "approved plan" : "schedule on screen"}`}>
        <LinkNote name="Product & Engineering" state={w.partsState} what="weights and grades aren't known" />
        <Table
          rows={grades.map((g) => ({ ...g, id: g.grade }))}
          empty="Nothing scheduled."
          cols={[
            { key: "grade", label: "Grade", render: (g) => <span className="font-medium">{g.grade}</span> },
            { key: "parts", label: "Parts", render: (g) => <span className="text-xs">{g.parts.join(", ")}</span> },
            { key: "pieces", label: "Pieces", className: "text-right", render: (g) => g.pieces.toLocaleString() },
            { key: "kg", label: "Metal ≈ pieces × gross weight (kg)", className: "text-right", render: (g) => <span className="font-semibold">{num(g.kg)}</span> },
            { key: "missing", label: "", render: (g) => (g.missingWeight.length ? <span className="text-xs text-amber-700">No gross weight: {g.missingWeight.join(", ")}</span> : null) },
          ]}
        />
      </Card>

      {w.revisions.length > 0 && <RevisionHistory revisions={w.revisions} labels={PLAN_LABELS} />}
    </div>
  );
}
