import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Button, Card, ErrorText, Field, Input, Modal, Select, Table, useAction } from "@/kit/ui";
import { addDays, toCsv } from "@/lib/model";
import { DispatchNote, download, orderBadge, type DispatchState, type Order } from "./common";
import { OrderForm } from "./OrderForm";

type Result = { from: string; to: string; orders: Order[]; dispatchState: DispatchState };
const STATUSES = [
  ["", "All"],
  ["open", "Open"],
  ["draft", "Draft"],
  ["waiting", "Waiting for approval"],
  ["complete", "Fully dispatched"],
  ["closed", "Closed"],
  ["cancelled", "Cancelled"],
];

export function Orders() {
  const nav = useNavigate();
  const { can } = useSession();
  const [f, setF] = useState({ from: "", to: "", status: "", customer_id: "", part: "" });
  const [res, setRes] = useState<Result>();
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const load = useAction();
  const search = useCallback(
    (q: typeof f) =>
      load.run(async () => {
        const r = await api<Result>("orders.list", q);
        setRes(r);
        setF((x) => ({ ...x, from: r.from, to: r.to }));
      }),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );
  useEffect(() => {
    void load.run(async () => {
      const to = (await api<Result>("orders.list", {})).to;
      await search({ from: addDays(to, -89), to, status: "", customer_id: "", part: "" });
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const exportLines = () => {
    if (!res) return;
    const rows = res.orders.flatMap((o) => o.lines.map((l) => ({ ...l, o })));
    download(
      `orders-${res.from}-to-${res.to}.csv`,
      toCsv(rows, [
        { key: "order_id", label: "Order", value: (r) => r.o.order_id },
        { key: "order_date", label: "Order date", value: (r) => r.o.order_date },
        { key: "status", label: "Status", value: (r) => r.o.status },
        { key: "customer_id", label: "Customer ID", value: (r) => r.o.customer_id },
        { key: "customer_name", label: "Customer", value: (r) => r.o.customer_name },
        { key: "po_no", label: "Customer PO", value: (r) => r.o.po_no },
        { key: "line", label: "Line" },
        { key: "part_no", label: "Part" },
        { key: "qty", label: "Pieces ordered" },
        { key: "price", label: "Price per piece" },
        { key: "due_date", label: "Due date" },
        { key: "priority", label: "Priority" },
        { key: "dispatched", label: "Pieces dispatched", value: (r) => (r.dispatched === null ? "not connected" : r.dispatched) },
        { key: "balance", label: "Pieces still to dispatch" },
        { key: "scheduled", label: "Pieces scheduled" },
      ]),
    );
  };

  return (
    <div className="space-y-4">
      <Card
        title="Sales orders"
        actions={
          can("orders.edit") && (
            <>
              <Button size="sm" tone="outline" onClick={() => setImporting(true)}>Import CSV</Button>
              <Button size="sm" onClick={() => setCreating(true)}>New order</Button>
            </>
          )
        }
      >
        <div className="mb-3 flex flex-wrap items-end gap-2">
          <Field label="Order date from"><Input type="date" value={f.from} onChange={set("from")} className="w-40" /></Field>
          <Field label="To"><Input type="date" value={f.to} onChange={set("to")} className="w-40" /></Field>
          <Field label="Status">
            <Select value={f.status} onChange={set("status")} className="w-44">
              {STATUSES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </Select>
          </Field>
          <Field label="Customer ID"><Input value={f.customer_id} onChange={set("customer_id")} placeholder="CU-0001" className="w-28" /></Field>
          <Field label="Part"><Input value={f.part} onChange={set("part")} placeholder="PN-1001" className="w-28" /></Field>
          <Button disabled={load.busy} onClick={() => void search(f)}>Show</Button>
          <span className="flex-1" />
          <Button tone="outline" disabled={!res?.orders.length} onClick={exportLines}>Export CSV</Button>
        </div>
        <ErrorText>{load.error}</ErrorText>
        <DispatchNote state={res?.dispatchState} />
        {res && <p className="my-2 text-xs text-muted-foreground">{res.orders.length} order(s) dated {res.from} to {res.to}.</p>}
        <Table
          rows={res?.orders ?? []}
          rowKey="order_id"
          onRow={(o) => nav(`/orders/${o.order_id}`)}
          empty="No orders in this range."
          cols={[
            { key: "order_id", label: "Order", render: (o) => <span className="font-medium">{o.order_id}</span> },
            { key: "order_date", label: "Date" },
            { key: "customer_name", label: "Customer", render: (o) => <Link className="hover:underline" to={`/customers/${o.customer_id}`} onClick={(e) => e.stopPropagation()}>{o.customer_name}</Link> },
            { key: "po_no", label: "Customer PO" },
            { key: "parts", label: "Parts", render: (o) => <span className="text-xs">{[...new Set(o.lines.map((l) => l.part_no))].join(", ")}</span> },
            { key: "pieces_ordered", label: "Pieces", className: "text-right", render: (o) => o.pieces_ordered.toLocaleString() },
            { key: "pieces_balance", label: "Still to dispatch", className: "text-right", render: (o) => (o.status === "approved" ? o.pieces_balance.toLocaleString() : "—") },
            { key: "next_due", label: "Next due", render: (o) => o.lines.filter((l) => l.balance > 0).map((l) => l.due_date).sort()[0] ?? "—" },
            { key: "rev", label: "Amendment", render: (o) => o.rev || "—" },
            { key: "status", label: "Status", render: (o) => orderBadge(o) },
          ]}
        />
      </Card>
      <OrderForm open={creating} onClose={() => setCreating(false)} onSaved={(id) => { setCreating(false); nav(`/orders/${id}`); }} />
      <ImportForm open={importing} onClose={() => setImporting(false)} onDone={() => { setImporting(false); void search(f); }} />
    </div>
  );
}

type ImportResult = { created: string[]; plan: { customer_id: string; customer_name: string; po_no: string; po_date: string | null; lines: number; pieces: number; rows: number[] }[]; errors: { row: number; error: string }[] };

/** Orders from a CSV file: checked first, then made as drafts waiting for approval. */
export function ImportForm({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [csv, setCsv] = useState("");
  const [name, setName] = useState("");
  const [check, setCheck] = useState<ImportResult>();
  const act = useAction();
  useEffect(() => {
    if (open) {
      setCsv("");
      setName("");
      setCheck(undefined);
      act.setError(undefined);
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 1_000_000) return act.setError("The file is too big (1 MB at most).");
    setName(file.name);
    const text = await file.text();
    setCsv(text);
    await act.run(async () => setCheck(await api<ImportResult>("orders.import", { csv: text, dry_run: true })));
  };
  const template = () =>
    download("order-import-template.csv", "customer,po_no,po_date,part_no,qty,price,due_date,priority\r\nACME,PO-4471,2026-12-01,PN-1001,100,12.50,2026-12-20,high\r\nACME,PO-4471,2026-12-01,PN-1002,50,,2026-12-24,normal\r\n");
  const ok = check && !check.errors.length && check.plan.length > 0;
  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title="Import orders from CSV"
      footer={
        <>
          <Button tone="outline" onClick={onClose}>Cancel</Button>
          <Button
            disabled={!ok || act.busy}
            onClick={() =>
              void act.run(async () => {
                const r = await api<ImportResult>("orders.import", { csv });
                if (r.errors.length) return setCheck(r);
                toast.success(`${r.created.length} draft order(s) made: ${r.created.join(", ")}`);
                onDone();
              })
            }
          >
            Import {check?.plan.length ?? 0} order(s)
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <p>
          One row per order line. Columns: <code>customer</code> (code or CU-ID), <code>po_no</code>, <code>po_date</code>, <code>part_no</code>, <code>qty</code> (pieces), <code>price</code>, <code>due_date</code> (YYYY-MM-DD), <code>priority</code> (urgent, high, normal). Rows with the same customer and PO become one order. Orders are made as drafts waiting for approval.
          <Button size="sm" tone="ghost" onClick={template}>Download template</Button>
        </p>
        <Input type="file" accept=".csv,text/csv" onChange={(e) => void pick(e.target.files?.[0])} />
        {name && <p className="text-xs text-muted-foreground">{name}</p>}
        <ErrorText>{act.error}</ErrorText>
        {check && check.errors.length > 0 && (
          <div className="rounded-md bg-red-50 p-3 text-xs text-red-700">
            <p className="mb-1 font-medium">Fix these rows and pick the file again. Nothing was imported.</p>
            {check.errors.slice(0, 50).map((e, i) => <p key={i}>Row {e.row}: {e.error}</p>)}
            {check.errors.length > 50 && <p>…and {check.errors.length - 50} more.</p>}
          </div>
        )}
        {check && check.plan.length > 0 && (
          <Table
            rows={check.plan.map((p, i) => ({ ...p, id: String(i) }))}
            cols={[
              { key: "customer_name", label: "Customer" },
              { key: "po_no", label: "PO", render: (p) => p.po_no || "—" },
              { key: "lines", label: "Lines", className: "text-right" },
              { key: "pieces", label: "Pieces", className: "text-right", render: (p) => p.pieces.toLocaleString() },
              { key: "rows", label: "File rows", render: (p) => <span className="text-xs">{p.rows.join(", ")}</span> },
            ]}
          />
        )}
      </div>
    </Modal>
  );
}
