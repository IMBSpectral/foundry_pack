import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Button, Card, ErrorText, Field, Input, Select, Table, useAction } from "@/kit/ui";
import { addDays, toCsv } from "@/lib/model";
import { dnBadge, download, type Dn } from "./common";
import { DnHeaderForm } from "./DnHeaderForm";

type Result = { from: string; to: string; dispatches: Dn[] };

export function Dispatches() {
  const nav = useNavigate();
  const { can } = useSession();
  const [f, setF] = useState({ from: "", to: "", status: "", customer: "", part: "" });
  const [res, setRes] = useState<Result>();
  const [creating, setCreating] = useState(false);
  const load = useAction();
  const search = useCallback(
    (q: typeof f) =>
      load.run(async () => {
        const r = await api<Result>("dispatch.list", q);
        setRes(r);
        setF((x) => ({ ...x, from: r.from, to: r.to }));
      }),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );
  useEffect(() => {
    void load.run(async () => {
      const to = (await api<Result>("dispatch.list", {})).to;
      await search({ from: addDays(to, -29), to, status: "", customer: "", part: "" });
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const exportCsv = () => {
    if (!res) return;
    const rows = res.dispatches.flatMap((d) => d.lines.map((l) => ({ ...l, d })));
    download(
      `dispatches-${res.from}-to-${res.to}.csv`,
      toCsv(rows, [
        { key: "dispatch_id", label: "Dispatch note", value: (r) => r.d.dispatch_id },
        { key: "date", label: "Date", value: (r) => r.d.date },
        { key: "status", label: "Status", value: (r) => r.d.status },
        { key: "customer_id", label: "Customer ID", value: (r) => r.d.customer_id ?? "" },
        { key: "customer_name", label: "Customer", value: (r) => r.d.customer_name },
        { key: "line_no", label: "Line" },
        { key: "order_id", label: "Order" },
        { key: "order_line", label: "Order line" },
        { key: "part_no", label: "Part" },
        { key: "pieces", label: "Pieces" },
        { key: "lots", label: "FG lots", value: (r) => r.picks.map((p) => `${p.fg_lot_id}:${p.pieces}`).join(" ") },
        { key: "vehicle_no", label: "Vehicle", value: (r) => r.d.vehicle_no },
        { key: "lr_no", label: "LR", value: (r) => r.d.lr_no },
        { key: "transporter", label: "Transporter", value: (r) => r.d.transporter },
        { key: "invoice_no", label: "Invoice", value: (r) => r.d.invoice_no },
        { key: "invoice_date", label: "Invoice date", value: (r) => r.d.invoice_date ?? "" },
      ]),
    );
  };
  const shipped = res?.dispatches.filter((d) => d.status === "dispatched").reduce((s, d) => s + d.pieces, 0) ?? 0;
  return (
    <div className="space-y-4">
      <Card title="Dispatch notes" actions={can("dispatch.edit") && <Button size="sm" onClick={() => setCreating(true)}>New dispatch note</Button>}>
        <div className="mb-3 flex flex-wrap items-end gap-2">
          <Field label="From"><Input type="date" value={f.from} onChange={set("from")} className="w-40" /></Field>
          <Field label="To"><Input type="date" value={f.to} onChange={set("to")} className="w-40" /></Field>
          <Field label="Status">
            <Select value={f.status} onChange={set("status")} className="w-36">
              <option value="">All</option>
              <option value="draft">Draft</option>
              <option value="dispatched">Dispatched</option>
              <option value="cancelled">Cancelled</option>
            </Select>
          </Field>
          <Field label="Customer"><Input value={f.customer} onChange={set("customer")} placeholder="CU-0001 or name" className="w-40" /></Field>
          <Field label="Part"><Input value={f.part} onChange={set("part")} placeholder="PN-1001" className="w-28" /></Field>
          <Button disabled={load.busy} onClick={() => void search(f)}>Show</Button>
          <span className="flex-1" />
          <Button tone="outline" disabled={!res?.dispatches.length} onClick={exportCsv}>Export CSV</Button>
        </div>
        <ErrorText>{load.error}</ErrorText>
        {res && <p className="mb-2 text-xs text-muted-foreground">{res.dispatches.length} note(s) from {res.from} to {res.to} · {shipped.toLocaleString()} pieces dispatched.</p>}
        <Table
          rows={res?.dispatches ?? []}
          rowKey="dispatch_id"
          onRow={(d) => nav(`/dispatches/${d.dispatch_id}`)}
          empty="No dispatch notes in this range."
          cols={[
            { key: "dispatch_id", label: "Dispatch note", render: (d) => <span className="font-medium">{d.dispatch_id}</span> },
            { key: "date", label: "Date" },
            { key: "customer_name", label: "Customer" },
            { key: "parts", label: "Parts", render: (d) => <span className="text-xs">{d.lines.map((l) => `${l.part_no} × ${l.pieces}`).join(", ") || "—"}</span> },
            { key: "pieces", label: "Pieces", className: "text-right" },
            { key: "vehicle_no", label: "Vehicle" },
            { key: "invoice_no", label: "Invoice" },
            { key: "status", label: "Status", render: (d) => dnBadge(d.status) },
          ]}
        />
      </Card>
      <DnHeaderForm open={creating} onClose={() => setCreating(false)} onSaved={(id) => { setCreating(false); nav(`/dispatches/${id}`); }} />
    </div>
  );
}
