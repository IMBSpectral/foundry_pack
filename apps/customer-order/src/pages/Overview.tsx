import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Button, Card, ErrorText, Select, Table, useAction } from "@/kit/ui";
import { toCsv } from "@/lib/model";
import { bucketBadge, DispatchNote, dispatchedText, download, priorityBadge, Stat, type DispatchState, type OpenLine, type Order } from "./common";
import { OrderForm } from "./OrderForm";

type Overview = {
  today: string;
  soonDays: number;
  dispatchState: DispatchState;
  stats: { customers_active: number; orders_open: number; waiting_approval: number; lines_overdue: number; pieces_overdue: number; pieces_due_soon: number; pieces_open: number };
  waiting: Order[];
  urgent: OpenLine[];
};

export function LineTable({ rows }: { rows: OpenLine[] }) {
  const nav = useNavigate();
  return (
    <Table
      rows={rows.map((l) => ({ ...l, id: `${l.order_id}/${l.line}` }))}
      onRow={(l) => nav(`/orders/${l.order_id}`)}
      empty="Nothing here."
      cols={[
        { key: "due_date", label: "Due", render: (l) => <span className="whitespace-nowrap">{l.due_date} {bucketBadge(l.bucket)}</span> },
        { key: "order_id", label: "Order / line", render: (l) => <span className="font-medium">{l.order_id} / {l.line}</span> },
        { key: "customer_name", label: "Customer", render: (l) => <Link className="hover:underline" to={`/customers/${l.customer_id}`} onClick={(e) => e.stopPropagation()}>{l.customer_name}</Link> },
        { key: "part_no", label: "Part", render: (l) => <span className="font-medium">{l.part_no}</span> },
        { key: "priority", label: "Priority", render: (l) => priorityBadge(l.priority) },
        { key: "qty", label: "Ordered", className: "text-right", render: (l) => l.qty.toLocaleString() },
        { key: "dispatched", label: "Dispatched", className: "text-right", render: (l) => dispatchedText(l.dispatched) },
        { key: "balance", label: "Still to dispatch", className: "text-right", render: (l) => <span className="font-semibold">{l.balance.toLocaleString()}</span> },
        { key: "schedule", label: "Next scheduled", render: (l) => <span className="text-xs">{l.schedule[0] ? `${l.schedule[0].date}: ${l.schedule[0].qty}` : "—"}</span> },
      ]}
    />
  );
}

export function OverviewPage() {
  const nav = useNavigate();
  const { can } = useSession();
  const [d, setD] = useState<Overview>();
  const [creating, setCreating] = useState(false);
  const load = useAction();
  const refresh = useCallback(() => load.run(async () => setD(await api<Overview>("overview"))), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">Order book</h1>
        {d && <span className="text-sm text-muted-foreground">production day {d.today}</span>}
        <span className="flex-1" />
        {can("orders.edit") && <Button size="sm" onClick={() => setCreating(true)}>New order</Button>}
      </div>
      <ErrorText>{load.error}</ErrorText>
      {!d ? (
        !load.error && <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <>
          <DispatchNote state={d.dispatchState} />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Open orders" value={d.stats.orders_open} />
            <Stat label="Pieces still to dispatch" value={d.stats.pieces_open} hint={d.dispatchState.known ? undefined : "Ordered pieces: dispatches not known"} />
            <Stat label="Overdue pieces" value={d.stats.pieces_overdue} tone={d.stats.pieces_overdue ? "text-red-700" : "text-emerald-700"} hint={`${d.stats.lines_overdue} line(s)`} />
            <Stat label={`Due in ${d.soonDays} days`} value={d.stats.pieces_due_soon} tone={d.stats.pieces_due_soon ? "text-amber-700" : ""} hint="pieces" />
          </div>
          {d.waiting.length > 0 && (
            <Card title={`Waiting for approval (${d.waiting.length})`}>
              <Table
                rows={d.waiting}
                rowKey="order_id"
                onRow={(o) => nav(`/orders/${o.order_id}`)}
                cols={[
                  { key: "order_id", label: "Order", render: (o) => <span className="font-medium">{o.order_id}</span> },
                  { key: "kind", label: "What", render: (o) => (o.status === "approved" ? `Amendment ${o.pending_rev}` : "New order") },
                  { key: "customer_name", label: "Customer" },
                  { key: "po_no", label: "Customer PO" },
                  { key: "pieces_ordered", label: "Pieces", className: "text-right", render: (o) => o.pieces_ordered.toLocaleString() },
                  { key: "updated_by", label: "By" },
                ]}
              />
            </Card>
          )}
          <Card title="Overdue and due soon" actions={<Button size="sm" tone="ghost" onClick={() => nav("/due")}>All open lines</Button>}>
            <LineTable rows={d.urgent} />
          </Card>
          <p className="text-xs text-muted-foreground">{d.stats.customers_active} active customer(s).</p>
        </>
      )}
      <OrderForm open={creating} onClose={() => setCreating(false)} onSaved={(id) => { setCreating(false); nav(`/orders/${id}`); }} />
    </div>
  );
}

type Due = { today: string; soonDays: number; dispatchState: DispatchState; lines: OpenLine[] };

/** Every open line with its due state, for chasing deliveries. */
export function DuePage() {
  const [bucket, setBucket] = useState("");
  const [d, setD] = useState<Due>();
  const load = useAction();
  const refresh = useCallback((b: string) => load.run(async () => setD(await api<Due>("due.list", { bucket: b }))), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(bucket), [refresh, bucket]);
  const exportCsv = () =>
    d &&
    download(
      `open-lines-${d.today}.csv`,
      toCsv(d.lines, [
        { key: "due_date", label: "Due date" },
        { key: "bucket", label: "Due state" },
        { key: "order_id", label: "Order" },
        { key: "line", label: "Line" },
        { key: "customer_id", label: "Customer ID" },
        { key: "customer_name", label: "Customer" },
        { key: "po_no", label: "Customer PO" },
        { key: "part_no", label: "Part" },
        { key: "priority", label: "Priority" },
        { key: "qty", label: "Pieces ordered" },
        { key: "dispatched", label: "Pieces dispatched", value: (r) => (r.dispatched === null ? "not connected" : r.dispatched) },
        { key: "balance", label: "Pieces still to dispatch" },
      ]),
    );
  const pieces = d?.lines.reduce((s, l) => s + l.balance, 0) ?? 0;
  return (
    <Card
      title="Open order lines"
      actions={
        <>
          <Select value={bucket} onChange={(e) => setBucket(e.target.value)} className="w-40">
            <option value="">All open</option>
            <option value="overdue">Overdue</option>
            <option value="due_soon">Due soon</option>
            <option value="later">Later</option>
          </Select>
          <Button size="sm" tone="outline" disabled={!d?.lines.length} onClick={exportCsv}>Export CSV</Button>
        </>
      }
    >
      <ErrorText>{load.error}</ErrorText>
      <DispatchNote state={d?.dispatchState} />
      {d && <p className="my-2 text-xs text-muted-foreground">{d.lines.length} line(s), {pieces.toLocaleString()} piece(s) still to dispatch. "Due soon" means within {d.soonDays} days of {d.today}.</p>}
      <LineTable rows={d?.lines ?? []} />
    </Card>
  );
}
