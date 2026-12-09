import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, Field, Input, Modal, Select, Table, useAction } from "@/kit/ui";
import { PRIORITIES, PRIORITY_LABEL, type PlanLine } from "@/lib/model";
import { fmtDay, LinkNote, priorityBadge, statusBadge, type LinkState, type OrderRow } from "./common";
import { OrderForm, RouteView, type OrderDraft, type Options } from "./OrderForm";

type Line = PlanLine & { plan_id: string };
type Detail = {
  order: OrderRow;
  part: Options["part"];
  partsState: LinkState;
  approvedLines: Line[];
  draftLines: Line[];
  demand: { id: string; customer: string; qty: number; due_date: string } | null;
};

export function OrderDetail() {
  const { id = "" } = useParams();
  const { can } = useSession();
  const [d, setD] = useState<Detail>();
  const [editing, setEditing] = useState<OrderDraft | null>(null);
  const [prio, setPrio] = useState({ priority: "normal", sort_order: "0" });
  const [closing, setClosing] = useState<"done" | "cancelled" | "open">();
  const [why, setWhy] = useState("");
  const load = useAction();
  const act = useAction();
  const refresh = useCallback(
    () =>
      load.run(async () => {
        const r = await api<Detail>("orders.get", { order_id: id });
        setD(r);
        setPrio({ priority: r.order.priority, sort_order: String(r.order.sort_order) });
      }),
    [id], // eslint-disable-line react-hooks/exhaustive-deps
  );
  useEffect(() => void refresh(), [refresh]);

  if (!d) return load.error ? <ErrorText>{load.error}</ErrorText> : <p className="text-sm text-muted-foreground">Loading…</p>;
  const o = d.order;
  const planned = d.approvedLines.reduce((s, l) => s + l.moulds, 0);
  const plannedDraft = d.draftLines.reduce((s, l) => s + l.moulds, 0);
  const editable = can("orders.edit") && o.status === "open";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link to="/" className="text-sm text-muted-foreground hover:underline">← Orders</Link>
        <h1 className="text-xl font-semibold">{o.order_id}</h1>
        {statusBadge(o.status)}
        {priorityBadge(o.priority)}
        {o.overdue && <Badge tone="bad">Overdue</Badge>}
        <span className="flex-1" />
        {editable && <Button size="sm" onClick={() => setEditing({ order_id: o.order_id, customer: o.customer, part_no: o.part_no, qty: String(o.qty), due_date: o.due_date, priority: o.priority, pattern_code: o.pattern_code, cavities: o.cavities ? String(o.cavities) : "", note: o.note })}>Edit</Button>}
        {editable && <Button size="sm" tone="outline" onClick={() => { setClosing("done"); setWhy(""); }}>Mark done</Button>}
        {editable && <Button size="sm" tone="outline" onClick={() => { setClosing("cancelled"); setWhy(""); }}>Cancel order</Button>}
        {can("orders.edit") && o.status === "done" && <Button size="sm" tone="outline" onClick={() => { setClosing("open"); setWhy(""); }}>Reopen</Button>}
      </div>
      <ErrorText>{act.error}</ErrorText>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Order" className="lg:col-span-2">
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
            <div><dt className="text-xs text-muted-foreground">Customer</dt><dd>{o.customer || "—"}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Part</dt><dd className="font-medium">{o.part_no}{d.part?.description ? <span className="block text-xs font-normal text-muted-foreground">{d.part.description}</span> : null}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Due</dt><dd className={o.overdue ? "font-medium text-red-700" : ""}>{fmtDay(o.due_date)}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Quantity</dt><dd>{o.qty.toLocaleString()} pieces</dd></div>
            <div><dt className="text-xs text-muted-foreground">Pattern</dt><dd>{o.pattern_code ? `${o.pattern_code} · ${o.cavities} cavities for this part` : <span className="text-amber-700">Not chosen (needed to schedule)</span>}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Moulds needed</dt><dd className="font-semibold">{o.moulds_needed?.toLocaleString() ?? "—"}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Planned (approved)</dt><dd>{planned.toLocaleString()} moulds</dd></div>
            <div><dt className="text-xs text-muted-foreground">Planned incl. drafts</dt><dd>{plannedDraft.toLocaleString()} moulds</dd></div>
            <div><dt className="text-xs text-muted-foreground">Still to plan</dt><dd>{o.moulds_needed === null ? "—" : Math.max(0, o.moulds_needed - plannedDraft).toLocaleString()}</dd></div>
          </dl>
          {d.demand && <p className="mt-3 text-xs text-muted-foreground">From demand: {d.demand.customer}, {d.demand.qty.toLocaleString()} pcs due {fmtDay(d.demand.due_date)}.</p>}
          {o.note && <p className="mt-3 whitespace-pre-wrap rounded-md bg-muted/50 p-3 text-sm">{o.note}</p>}
          <div className="mt-4 space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Production routing (from Product & Engineering, read only)</span>
            <RouteView part={d.part} state={d.partsState} />
            {d.partsState.connected && <LinkNote name="Product & Engineering" state={d.partsState} what="" />}
          </div>
        </Card>

        <Card title="Priority">
          <div className="space-y-3">
            <Field label="Priority">
              <Select value={prio.priority} disabled={!editable} onChange={(e) => setPrio({ ...prio, priority: e.target.value })}>
                {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
              </Select>
            </Field>
            <Field label="Sort order" hint="Lower comes first within the same priority.">
              <Input inputMode="numeric" value={prio.sort_order} disabled={!editable} onChange={(e) => setPrio({ ...prio, sort_order: e.target.value })} />
            </Field>
            {editable && (
              <Button size="sm" disabled={act.busy} onClick={() => void act.run(async () => { await api("orders.priority", { order_id: o.order_id, priority: prio.priority, sort_order: Number(prio.sort_order) }); toast.success("Priority saved"); await refresh(); })}>
                Save priority
              </Button>
            )}
          </div>
        </Card>
      </div>

      <Card title="Schedule for this order">
        <Table
          rows={d.draftLines.map((l, i) => ({ ...l, id: i, approved: d.approvedLines.some((a) => a.date === l.date && a.shift === l.shift && a.moulds === l.moulds) }))}
          empty="Not in any plan yet."
          cols={[
            { key: "date", label: "Date", render: (l) => <Link className="underline" to={`/schedule?week=${l.date}`}>{fmtDay(l.date)}</Link> },
            { key: "shift", label: "Shift", render: (l) => l.shift || "Day" },
            { key: "pattern_code", label: "Pattern" },
            { key: "moulds", label: "Moulds", className: "text-right" },
            { key: "pieces", label: "Pieces", className: "text-right", render: (l) => (l.moulds * l.cavities).toLocaleString() },
            { key: "res", label: "Line / furnace / team", render: (l) => [l.line, l.furnace, l.team].filter(Boolean).join(" · ") || "—" },
            { key: "plan_id", label: "Plan", render: (l) => <span className="flex gap-1">{l.plan_id}{l.approved ? <Badge tone="good">Approved</Badge> : <Badge tone="warn">Draft</Badge>}</span> },
          ]}
        />
      </Card>

      <OrderForm open={!!editing} initial={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); toast.success("Saved"); void refresh(); }} />

      <Modal
        open={!!closing}
        title={closing === "done" ? `Mark ${o.order_id} done` : closing === "cancelled" ? `Cancel ${o.order_id}` : `Reopen ${o.order_id}`}
        onClose={() => setClosing(undefined)}
        footer={
          <Button
            tone={closing === "cancelled" ? "danger" : "primary"}
            disabled={act.busy || (closing === "cancelled" && !why.trim())}
            onClick={() => void act.run(async () => { await api("orders.status", { order_id: o.order_id, status: closing, note: why }); setClosing(undefined); toast.success("Saved"); await refresh(); })}
          >
            {closing === "done" ? "Mark done" : closing === "cancelled" ? "Cancel order" : "Reopen"}
          </Button>
        }
      >
        {closing === "cancelled" && <p className="mb-3 text-sm">Its demand goes back to waiting. Take it out of any schedule before the plan is approved again.</p>}
        <Field label={closing === "cancelled" ? "Reason" : "Note (optional)"}><Input value={why} onChange={(e) => setWhy(e.target.value)} autoFocus /></Field>
        <div className="mt-3"><ErrorText>{act.error}</ErrorText></div>
      </Modal>
    </div>
  );
}
