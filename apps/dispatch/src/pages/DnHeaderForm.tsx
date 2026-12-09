import { useEffect, useState } from "react";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { Button, ErrorText, Field, Input, Modal, Select, Textarea, useAction } from "@/kit/ui";
import { useOptions, type Dn } from "./common";

/** A new dispatch note, or its header: customer (while a draft), vehicle, LR / transporter and invoice. */
export function DnHeaderForm({ open, dn, onClose, onSaved }: { open: boolean; dn?: Dn; onClose: () => void; onSaved: (id: string) => void }) {
  const { opts, error: optErr, refresh } = useOptions(open);
  const [v, setV] = useState({ customer_id: "", customer_name: "", ship_to: "", vehicle_no: "", lr_no: "", transporter: "", invoice_no: "", invoice_date: "", notes: "" });
  const save = useAction();
  const sync = useAction();
  useEffect(() => {
    if (!open) return;
    save.setError(undefined);
    setV({ customer_id: dn?.customer_id ?? "", customer_name: dn?.customer_name ?? "", ship_to: dn?.ship_to ?? "", vehicle_no: dn?.vehicle_no ?? "", lr_no: dn?.lr_no ?? "", transporter: dn?.transporter ?? "", invoice_no: dn?.invoice_no ?? "", invoice_date: dn?.invoice_date ?? "", notes: dn?.notes ?? "" });
  }, [open, dn]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const linked = opts?.customersState.connected;
  const locked = dn && dn.status !== "draft";
  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={dn ? `${dn.dispatch_id}: customer, vehicle and invoice` : "New dispatch note"}
      footer={
        <>
          <Button tone="outline" onClick={onClose}>Cancel</Button>
          <Button
            disabled={save.busy || !opts}
            onClick={() =>
              void save.run(async () => {
                if (dn) {
                  await api("dispatch.update", { dispatch_id: dn.dispatch_id, ...v });
                  toast.success("Saved");
                  onSaved(dn.dispatch_id);
                } else {
                  const r = await api<{ dispatch_id: string }>("dispatch.create", v);
                  toast.success(`${r.dispatch_id} started`);
                  onSaved(r.dispatch_id);
                }
              })
            }
          >
            {dn ? "Save" : "Start dispatch note"}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <ErrorText>{optErr}</ErrorText>
        {locked ? (
          <p className="text-sm">Customer <span className="font-medium">{dn.customer_name}</span>{dn.customer_id ? ` (${dn.customer_id})` : ""}. The note is {dn.status}: only transport and invoice details can change.</p>
        ) : linked ? (
          <Field label="Customer (from Customer & Order)">
            <div className="flex gap-2">
              <Select value={v.customer_id} onChange={set("customer_id")}>
                <option value="">Pick a customer…</option>
                {(opts?.customers ?? []).map((c) => <option key={c.customer_id} value={c.customer_id}>{c.name} ({c.code || c.customer_id})</option>)}
              </Select>
              <Button size="sm" tone="ghost" disabled={sync.busy} onClick={() => void sync.run(async () => { await api("customers.sync"); await refresh(); })}>Refresh</Button>
            </div>
          </Field>
        ) : (
          <div className="grid gap-3 sm:grid-cols-3">
            <p className="text-xs text-muted-foreground sm:col-span-3">Customer & Order isn't connected: type the customer.</p>
            <Field label="Customer name" className="sm:col-span-2"><Input value={v.customer_name} onChange={set("customer_name")} placeholder="Acme Castings" /></Field>
            <Field label="Customer ID (optional)"><Input value={v.customer_id} onChange={set("customer_id")} placeholder="CU-0001" /></Field>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Ship to" className="sm:col-span-3"><Textarea value={v.ship_to} onChange={set("ship_to")} /></Field>
          <Field label="Vehicle number"><Input value={v.vehicle_no} onChange={set("vehicle_no")} placeholder="MH12AB1234" /></Field>
          <Field label="LR number"><Input value={v.lr_no} onChange={set("lr_no")} /></Field>
          <Field label="Transporter">
            {opts?.transporters.length ? (
              <Select value={v.transporter} onChange={set("transporter")}>
                <option value="">—</option>
                {[...new Set([...opts.transporters, ...(v.transporter ? [v.transporter] : [])])].map((t) => <option key={t}>{t}</option>)}
              </Select>
            ) : (
              <Input value={v.transporter} onChange={set("transporter")} />
            )}
          </Field>
          <Field label="Invoice number"><Input value={v.invoice_no} onChange={set("invoice_no")} /></Field>
          <Field label="Invoice date"><Input type="date" value={v.invoice_date} onChange={set("invoice_date")} /></Field>
          <Field label="Notes" className="sm:col-span-3"><Textarea value={v.notes} onChange={set("notes")} /></Field>
        </div>
        {opts?.requireInvoice && <p className="text-xs text-muted-foreground">The vehicle number, invoice number and date are needed before the goods are dispatched.</p>}
        <ErrorText>{save.error}</ErrorText>
      </div>
    </Modal>
  );
}
