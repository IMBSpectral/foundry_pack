import { useEffect, useState } from "react";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { Button, ErrorText, Field, Input, Modal, Select, Textarea, useAction } from "@/kit/ui";
import { PRIORITIES, PRIORITY_LABEL, type OrderLine } from "@/lib/model";
import { useOptions, type Order } from "./common";

type LineValue = { line: number | null; part_no: string; qty: string; price: string; due_date: string; priority: string };
const blankLine = (): LineValue => ({ line: null, part_no: "", qty: "", price: "", due_date: "", priority: "normal" });
const s = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v));

/** New order, edit a draft, or propose an amendment to an approved order. */
export function OrderForm({ open, order, initial, customerId, onClose, onSaved }: { open: boolean; order?: Order; initial?: Partial<Order> & { lines?: OrderLine[] }; customerId?: string; onClose: () => void; onSaved: (orderId: string) => void }) {
  const { opts, error: optErr, refresh } = useOptions(open);
  const [v, setV] = useState({ customer_id: "", po_no: "", po_date: "", notes: "", note: "" });
  const [lines, setLines] = useState<LineValue[]>([blankLine()]);
  const save = useAction();
  const sync = useAction();
  useEffect(() => {
    if (!open) return;
    save.setError(undefined);
    const src = initial ?? order;
    setV({ customer_id: src?.customer_id ?? customerId ?? "", po_no: src?.po_no ?? "", po_date: src?.po_date ?? "", notes: src?.notes ?? "", note: "" });
    setLines(src?.lines?.length ? src.lines.map((l) => ({ line: l.line, part_no: l.part_no, qty: s(l.qty), price: s(l.price), due_date: l.due_date, priority: l.priority })) : [blankLine()]);
  }, [open, order, initial, customerId]); // eslint-disable-line react-hooks/exhaustive-deps
  const amend = order?.status === "approved";
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const setLine = (i: number, k: keyof LineValue) => (e: { target: { value: string } }) => setLines(lines.map((l, j) => (j === i ? { ...l, [k]: e.target.value } : l)));
  const known = new Set((opts?.parts ?? []).map((p) => p.part_no.toUpperCase()));
  const customers = opts?.customers ?? [];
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
      onClose={onClose}
      wide
      title={order ? (amend ? `Amend ${order.order_id}` : `Edit ${order.order_id}`) : "New sales order"}
      footer={
        <>
          <Button tone="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={save.busy} onClick={() => void submit()}>{amend ? "Send for approval" : "Save draft"}</Button>
        </>
      }
    >
      <div className="space-y-3">
        <ErrorText>{optErr}</ErrorText>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Customer" className="sm:col-span-3">
            <Select value={v.customer_id} onChange={set("customer_id")}>
              <option value="">Pick a customer…</option>
              {customers.map((c) => <option key={c.customer_id} value={c.customer_id}>{c.name} ({c.code}){c.status === "on_hold" ? " · on hold" : ""}</option>)}
              {v.customer_id && !customers.some((c) => c.customer_id === v.customer_id) && <option value={v.customer_id}>{v.customer_id}</option>}
            </Select>
          </Field>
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
