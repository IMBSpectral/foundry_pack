import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { PendingChange, RevisionHistory, type Rev } from "@/kit/revisions";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, Field, fmtDate, Input, Modal, Table, useAction } from "@/kit/ui";
import { FIELD_LABELS, PRIORITY_LABEL, type OrderData } from "@/lib/model";
import { bucketBadge, DispatchNote, dispatchedText, orderBadge, priorityBadge, type Customer, type DispatchState, type Line, type Order } from "./common";
import { OrderForm } from "./OrderForm";

type Detail = { order: Order; customer: Customer | null; revisions: Rev<OrderData>[]; fourEyes: boolean; dispatchState: DispatchState };

function show(d: OrderData, f: string) {
  if (f === "lines") return (d.lines ?? []).map((l) => `#${l.line} ${l.part_no} × ${l.qty} pcs, due ${l.due_date}${l.price !== null ? ` @ ${l.price}` : ""}${l.priority !== "normal" ? ` (${PRIORITY_LABEL[l.priority]})` : ""}`).join("; ") || "—";
  const v = (d as unknown as Record<string, unknown>)[f];
  return v === null || v === undefined || v === "" ? "—" : String(v);
}

export function OrderDetail() {
  const { orderId = "" } = useParams();
  const { can, settings } = useSession();
  const [d, setD] = useState<Detail>();
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState<"close" | "cancel" | "reopen">();
  const [why, setWhy] = useState("");
  const [sched, setSched] = useState<Line>();
  const load = useAction();
  const act = useAction();
  const refresh = useCallback(() => load.run(async () => setD(await api<Detail>("orders.get", { order_id: orderId }))), [orderId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);

  if (!d) return load.error ? <ErrorText>{load.error}</ErrorText> : <p className="text-sm text-muted-foreground">Loading…</p>;
  const o = d.order;
  const draft = d.revisions.find((r) => r.status === "draft");
  const approved = o.status === "approved";
  const editable = o.status === "draft" || o.status === "approved";
  const doit = (action: string, body: Record<string, unknown>, msg: string) =>
    act.run(async () => {
      await api(action, { order_id: o.order_id, ...body });
      toast.success(msg);
      setAsking(undefined);
      setWhy("");
      await refresh();
    });
  const currency = settings.currency || "";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link to="/orders" className="text-sm text-muted-foreground hover:underline">← Orders</Link>
        <h1 className="text-xl font-semibold">{o.order_id}</h1>
        {orderBadge(o)}
        {o.rev && <Badge tone="info">Amendment {o.rev}</Badge>}
        <span className="flex-1" />
        {can("orders.edit") && editable && <Button size="sm" onClick={() => setEditing(true)}>{draft && approved ? "Edit amendment" : approved ? "Amend" : "Edit"}</Button>}
        {can("orders.approve") && approved && <Button size="sm" tone="outline" onClick={() => setAsking("close")}>Close order</Button>}
        {can("orders.approve") && o.status === "closed" && <Button size="sm" tone="outline" onClick={() => setAsking("reopen")}>Reopen</Button>}
        {((o.status === "draft" && can("orders.edit")) || (approved && can("orders.approve"))) && <Button size="sm" tone="ghost" onClick={() => setAsking("cancel")}>Cancel order</Button>}
      </div>
      <ErrorText>{act.error}</ErrorText>
      <DispatchNote state={d.dispatchState} />

      {draft && (
        <PendingChange
          draft={draft}
          current={o as unknown as OrderData}
          approved={approved}
          currentRev={o.rev}
          labels={FIELD_LABELS}
          show={show}
          approvePerm="orders.approve"
          fourEyes={d.fourEyes}
          busy={act.busy}
          onApprove={() => void doit("orders.approve", {}, approved ? `Amendment ${draft.rev} approved` : "Order approved")}
          onReject={(note) => void doit("orders.reject", { note }, "Rejected")}
          onDiscard={() => void doit(o.rev ? "orders.discard" : "orders.cancel", o.rev ? {} : { note: "Draft discarded" }, "Draft discarded")}
        />
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title={approved ? `Approved order${o.rev ? ` · amendment ${o.rev}` : ""}` : o.status === "draft" ? "Order (not approved yet)" : "Order"} className="lg:col-span-2">
          <dl className="mb-4 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-4">
            <div><dt className="text-xs text-muted-foreground">Customer</dt><dd><Link className="hover:underline" to={`/customers/${o.customer_id}`}>{o.customer_name}</Link> <span className="text-xs text-muted-foreground">{o.customer_id}</span></dd></div>
            <div><dt className="text-xs text-muted-foreground">Customer PO</dt><dd>{o.po_no || "—"}{o.po_date ? ` · ${o.po_date}` : ""}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Order date</dt><dd>{o.order_date}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Value</dt><dd>{currency} {o.value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</dd></div>
          </dl>
          <Table
            rows={o.lines.map((l) => ({ ...l, id: String(l.line) }))}
            cols={[
              { key: "line", label: "Line" },
              { key: "part_no", label: "Part", render: (l) => <span className="font-medium">{l.part_no} {!l.from_product && <Badge tone="warn">Typed</Badge>}</span> },
              { key: "qty", label: "Pieces", className: "text-right", render: (l) => l.qty.toLocaleString() },
              { key: "price", label: "Price", className: "text-right", render: (l) => (l.price === null ? "—" : l.price.toLocaleString()) },
              { key: "due_date", label: "Due", render: (l) => <span>{l.due_date} {approved && bucketBadge(l.bucket)}</span> },
              { key: "priority", label: "Priority", render: (l) => priorityBadge(l.priority) },
              { key: "dispatched", label: "Dispatched", className: "text-right", render: (l) => dispatchedText(l.dispatched) },
              { key: "balance", label: "Still to dispatch", className: "text-right", render: (l) => <span className={l.balance === 0 ? "text-emerald-700" : "font-medium"}>{l.balance.toLocaleString()}</span> },
              {
                key: "schedule",
                label: "Delivery schedule",
                render: (l) => (
                  <span className="text-xs">
                    {l.schedule.length ? l.schedule.map((e) => `${e.date}: ${e.qty}`).join(" · ") : <span className="text-muted-foreground">—</span>}
                    {l.schedule.length > 0 && l.scheduled < l.qty && <span className="text-amber-700"> ({l.qty - l.scheduled} not scheduled)</span>}
                    {can("orders.edit") && editable && <Button size="sm" tone="ghost" onClick={() => setSched(l)}>Schedule</Button>}
                  </span>
                ),
              },
            ]}
          />
          <p className="mt-2 text-[11px] text-muted-foreground">Dispatched pieces come from Finished Goods & Dispatch. A part on several lines gets its dispatched pieces line by line, earliest due first.</p>
          {o.notes && <p className="mt-3 whitespace-pre-wrap rounded-md bg-muted/50 p-3 text-sm"><span className="block text-xs text-muted-foreground">Notes</span>{o.notes}</p>}
          {(o.status === "closed" || o.status === "cancelled") && (
            <p className="mt-3 text-sm text-muted-foreground">{o.status === "closed" ? "Closed" : "Cancelled"} by {o.closed_by}, {fmtDate(o.closed_at)}{o.close_note ? ` — ${o.close_note}` : ""}</p>
          )}
        </Card>
        <Card title="Customer">
          {d.customer ? (
            <dl className="space-y-3 text-sm">
              <div><dt className="text-xs text-muted-foreground">Name</dt><dd>{d.customer.name} ({d.customer.code})</dd></div>
              <div><dt className="text-xs text-muted-foreground">GST / tax ID</dt><dd>{d.customer.tax_id || "—"}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Payment terms</dt><dd>{d.customer.payment_terms || "—"}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Ship to</dt><dd className="whitespace-pre-wrap">{d.customer.shipping_address || d.customer.billing_address || "—"}</dd></div>
              {d.customer.status !== "active" && <p className="text-xs text-amber-700">This customer is {d.customer.status === "on_hold" ? "on hold" : "inactive"}: orders can't be approved.</p>}
            </dl>
          ) : (
            <p className="text-sm text-muted-foreground">Customer not found.</p>
          )}
        </Card>
      </div>

      <RevisionHistory revisions={d.revisions} labels={FIELD_LABELS} />

      <OrderForm open={editing} order={o} initial={draft?.snapshot ? ({ ...o, ...draft.snapshot } as Order) : undefined} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); void refresh(); }} />
      <ScheduleForm line={sched} orderId={o.order_id} onClose={() => setSched(undefined)} onSaved={() => { setSched(undefined); void refresh(); }} />

      <Modal
        open={!!asking}
        title={asking === "close" ? `Close ${o.order_id}` : asking === "reopen" ? `Reopen ${o.order_id}` : `Cancel ${o.order_id}`}
        onClose={() => setAsking(undefined)}
        footer={
          <Button tone={asking === "cancel" ? "danger" : "primary"} disabled={act.busy} onClick={() => void doit(`orders.${asking}`, { note: why }, asking === "close" ? "Order closed" : asking === "reopen" ? "Order reopened" : "Order cancelled")}>
            {asking === "close" ? "Close order" : asking === "reopen" ? "Reopen" : "Cancel order"}
          </Button>
        }
      >
        <div className="space-y-3">
          {asking === "close" && !o.complete && <p className="text-sm">{o.pieces_balance.toLocaleString()} piece(s) are still to dispatch{o.dispatch_known ? "" : " as far as this app knows"}. Say why the order is closed short.</p>}
          <Field label={asking === "close" && o.complete ? "Note (optional)" : "Reason"}><Input value={why} onChange={(e) => setWhy(e.target.value)} autoFocus /></Field>
          <ErrorText>{act.error}</ErrorText>
        </div>
      </Modal>
    </div>
  );
}

function ScheduleForm({ line, orderId, onClose, onSaved }: { line?: Line; orderId: string; onClose: () => void; onSaved: () => void }) {
  const [rows, setRows] = useState<{ date: string; qty: string }[]>([]);
  const save = useAction();
  useEffect(() => {
    if (!line) return;
    save.setError(undefined);
    setRows(line.schedule.length ? line.schedule.map((e) => ({ date: e.date, qty: String(e.qty) })) : [{ date: line.due_date, qty: String(line.qty) }]);
  }, [line]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!line) return null;
  const total = rows.reduce((s, r) => s + (Number(r.qty) || 0), 0);
  return (
    <Modal
      open
      title={`Delivery schedule · line ${line.line} · ${line.part_no}`}
      onClose={onClose}
      footer={<Button disabled={save.busy} onClick={() => void save.run(async () => { await api("schedule.save", { order_id: orderId, line: line.line, entries: rows }); toast.success("Schedule saved"); onSaved(); })}>Save schedule</Button>}
    >
      <div className="space-y-2">
        <p className="text-sm">Split the line's {line.qty.toLocaleString()} pieces into delivery dates.</p>
        {rows.map((r, i) => (
          <div key={i} className="flex items-end gap-2">
            <Field label="Date"><Input type="date" value={r.date} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, date: e.target.value } : x)))} /></Field>
            <Field label="Pieces"><Input inputMode="numeric" value={r.qty} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))} className="w-28" /></Field>
            <Button size="sm" tone="ghost" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label="Remove">✕</Button>
          </div>
        ))}
        <Button size="sm" tone="outline" onClick={() => setRows([...rows, { date: "", qty: "" }])}>Add date</Button>
        <p className={`text-xs ${total > line.qty ? "text-red-700" : "text-muted-foreground"}`}>Scheduled {total.toLocaleString()} of {line.qty.toLocaleString()} pieces.</p>
        <ErrorText>{save.error}</ErrorText>
      </div>
    </Modal>
  );
}
