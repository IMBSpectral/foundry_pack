import { useEffect, useState } from "react";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Button, ErrorText, Field, Input, Modal, Select, Textarea, useAction } from "@/kit/ui";
import { PRIORITIES, PRIORITY_LABEL, type OrderLine } from "@/lib/model";
import { useOptions, type Options, type Order } from "./common";

type LineValue = { line: number | null; part_no: string; qty: string; price: string; due_date: string; priority: string };
const blankLine = (): LineValue => ({ line: null, part_no: "", qty: "", price: "", due_date: "", priority: "normal" });
const s = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v));

/** New order, edit a draft, or propose an amendment to an approved order. */
export function OrderForm({ open, order, initial, customerId, onClose, onSaved }: { open: boolean; order?: Order; initial?: Partial<Order> & { lines?: OrderLine[] }; customerId?: string; onClose: () => void; onSaved: (orderId: string) => void }) {
  const { opts, error: optErr, refresh } = useOptions(open);
  const { can } = useSession();
  const [v, setV] = useState({ customer_id: "", po_no: "", po_date: "", notes: "", note: "" });
  const [lines, setLines] = useState<LineValue[]>([blankLine()]);
  const save = useAction();
  const sync = useAction();
  const addCustomer = useAction();
  const [addingCustomer, setAddingCustomer] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [recentCustomer, setRecentCustomer] = useState<Options["customers"][number]>();
  useEffect(() => {
    if (!open) return;
    save.setError(undefined);
    addCustomer.setError(undefined);
    setAddingCustomer(false);
    setCustomerName("");
    setRecentCustomer(undefined);
    const src = initial ?? order;
    setV({ customer_id: src?.customer_id ?? customerId ?? "", po_no: src?.po_no ?? "", po_date: src?.po_date ?? "", notes: src?.notes ?? "", note: "" });
    setLines(src?.lines?.length ? src.lines.map((l) => ({ line: l.line, part_no: l.part_no, qty: s(l.qty), price: s(l.price), due_date: l.due_date, priority: l.priority })) : [blankLine()]);
  }, [open, order, initial, customerId]); // eslint-disable-line react-hooks/exhaustive-deps
  const amend = order?.status === "approved";
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const setLine = (i: number, k: keyof LineValue) => (e: { target: { value: string } }) => setLines(lines.map((l, j) => (j === i ? { ...l, [k]: e.target.value } : l)));
  const known = new Set((opts?.parts ?? []).map((p) => p.part_no.toUpperCase()));
  // Keep the new customer visible immediately, even if refreshing options takes time.
  const customers = [...(opts?.customers ?? [])];
  if (recentCustomer && !customers.some((c) => c.customer_id === recentCustomer.customer_id)) customers.push(recentCustomer);
  customers.sort((a, b) => a.name.localeCompare(b.name));
  const createCustomer = () => addCustomer.run(async () => {
    const result = await api<{ customer: Options["customers"][number]; created: boolean }>("customers.quick_create", { name: customerName });
    setRecentCustomer(result.customer);
    setV((current) => ({ ...current, customer_id: result.customer.customer_id }));
    setAddingCustomer(false);
    setCustomerName("");
    toast.success(result.created ? `${result.customer.name} added to Customers` : `${result.customer.name} already exists; selected`);
    await refresh();
  });
  const submit = () =>
    save.run(async () => {
      const body = { ...v, lines: lines.filter((l) => l.part_no || l.qty).map((l) => ({ ...l, line: l.line ?? undefined })) };
      if (order) {
        await api("orders.propose", { order_id: order.order_id, ...body });
        toast.success(amend ? "Amendment sent for approval" : "Saved");
        onSaved(order.order_id);
      } else {
        const r = await api<{ order_id: string }>("orders.create", body);
        toast.success(`${r.order_id} saved as a draft`);
        onSaved(r.order_id);
      }
    });
  return (
    <Modal
      open={open}
      onClose={() => { if (!addCustomer.busy) onClose(); }}
      wide
      title={order ? (amend ? `Amend ${order.order_id}` : `Edit ${order.order_id}`) : "New sales order"}
      footer={
        <>
          <Button tone="outline" disabled={addCustomer.busy} onClick={onClose}>Cancel</Button>
          <Button disabled={save.busy || addCustomer.busy || addingCustomer} onClick={() => void submit()}>{amend ? "Send for approval" : "Save draft"}</Button>
        </>
      }
    >
      <div className="space-y-3">
        <ErrorText>{optErr}</ErrorText>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-3 space-y-2">
            <div className="flex flex-wrap items-end gap-2">
              <Field label="Customer" className="min-w-[180px] flex-1">
            <Select value={v.customer_id} disabled={addCustomer.busy} onChange={(e) => { set("customer_id")(e); setAddingCustomer(false); }}>
              <option value="">Pick a customer…</option>
              {customers.map((c) => <option key={c.customer_id} value={c.customer_id}>{c.name} ({c.code}){c.status === "on_hold" ? " · on hold" : ""}</option>)}
              {v.customer_id && !customers.some((c) => c.customer_id === v.customer_id) && <option value={v.customer_id}>{v.customer_id}</option>}
            </Select>
              </Field>
              {can("customers.edit") && !addingCustomer && <Button type="button" tone="outline" disabled={save.busy || addCustomer.busy} onClick={() => { addCustomer.setError(undefined); setCustomerName(""); setAddingCustomer(true); }}>+ New customer</Button>}
            </div>
            {addingCustomer && (
              <div className="space-y-2 rounded-md border bg-muted/20 p-3">
                <Field label="New customer name" hint="A unique customer code will be generated. The customer is saved to the master list immediately.">
                  <Input autoFocus maxLength={120} value={customerName} disabled={addCustomer.busy} placeholder="Enter customer name" onChange={(e) => setCustomerName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (customerName.trim() && !addCustomer.busy) void createCustomer(); } }} />
                </Field>
                <ErrorText>{addCustomer.error}</ErrorText>
                <div className="flex flex-wrap justify-end gap-2">
                  <Button type="button" tone="ghost" disabled={addCustomer.busy} onClick={() => setAddingCustomer(false)}>Cancel new customer</Button>
                  <Button type="button" disabled={!customerName.trim() || addCustomer.busy} onClick={() => void createCustomer()}>{addCustomer.busy ? "Saving…" : "Save & select customer"}</Button>
                </div>
              </div>
            )}
          </div>
          <Field label="Customer PO number"><Input value={v.po_no} onChange={set("po_no")} placeholder="PO-4471" /></Field>
          <Field label="PO date"><Input type="date" value={v.po_date} onChange={set("po_date")} /></Field>
          <Field label="Notes" className="sm:col-span-3"><Textarea value={v.notes} onChange={set("notes")} /></Field>
        </div>

        <div className="flex items-center gap-2">
          <h3 className="flex-1 text-sm font-semibold">Lines</h3>
          {opts && (
            <span className="text-xs text-muted-foreground">
              {opts.partsState.connected ? `${opts.parts.length} approved part(s) from Product & Engineering` : "Product & Engineering isn't connected: type part numbers"}
              {opts.partsState.connected && (
                <Button size="sm" tone="ghost" disabled={sync.busy} onClick={() => void sync.run(async () => { await api("parts.sync"); await refresh(); })}>Refresh</Button>
              )}
            </span>
          )}
        </div>
        <datalist id="co-parts">{(opts?.parts ?? []).map((p) => <option key={p.part_no} value={p.part_no}>{p.description}</option>)}</datalist>
        <div className="space-y-2">
          {lines.map((l, i) => (
            <div key={i} className="grid grid-cols-2 items-end gap-2 rounded-md border p-2 sm:grid-cols-12">
              <span className="text-xs text-muted-foreground sm:col-span-1 sm:pb-2">{l.line ? `Line ${l.line}` : "New"}</span>
              <Field label="Part" className="sm:col-span-3" hint={l.part_no && opts?.partsState.connected && !known.has(l.part_no.trim().toUpperCase()) ? (opts.requirePartLink ? "Not an approved part" : "Typed: not in Product & Engineering") : undefined}>
                <Input list="co-parts" value={l.part_no} onChange={setLine(i, "part_no")} placeholder="PN-1001" />
              </Field>
              <Field label="Pieces" className="sm:col-span-2"><Input inputMode="numeric" value={l.qty} onChange={setLine(i, "qty")} /></Field>
              <Field label="Price / piece" className="sm:col-span-2"><Input inputMode="decimal" value={l.price} onChange={setLine(i, "price")} /></Field>
              <Field label="Due date" className="sm:col-span-2"><Input type="date" value={l.due_date} onChange={setLine(i, "due_date")} /></Field>
              <Field label="Priority" className="sm:col-span-1">
                <Select value={l.priority} onChange={setLine(i, "priority")}>
                  {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
                </Select>
              </Field>
              <Button size="sm" tone="ghost" className="sm:col-span-1" disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, j) => j !== i))} aria-label="Remove line">✕</Button>
            </div>
          ))}
          <Button size="sm" tone="outline" onClick={() => setLines([...lines, { ...blankLine(), due_date: lines[lines.length - 1]?.due_date ?? "" }])}>Add line</Button>
        </div>
        {order && (
          <Field label={amend ? "Why is the order amended?" : "Note (optional)"} hint={amend ? "Kept in the amendment history, e.g. customer PO amendment 2." : undefined}>
            <Input value={v.note} onChange={set("note")} />
          </Field>
        )}
        {amend && <p className="text-xs text-muted-foreground">The approved order stays as it is until someone approves this amendment.</p>}
        <ErrorText>{save.error}</ErrorText>
      </div>
    </Modal>
  );
}
