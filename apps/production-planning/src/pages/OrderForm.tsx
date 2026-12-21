import { useEffect, useRef, useState } from "react";
import { api } from "@/kit/cloud";
import { Badge, Button, ErrorText, Field, Input, Modal, Select, Textarea, useAction } from "@/kit/ui";
import { mouldsNeeded, PRIORITIES, PRIORITY_LABEL, ROUTE_LABELS } from "@/lib/model";
import { LinkNote, type LinkState } from "./common";

type Layout = { pattern_code: string; description: string; cavities: number; total_cavities: number | null; pair_group_id: string | null; condition: string };
type Part = { part_no: string; description: string; rev: string; material_code: string | null; gross_wt: number | null; route: { op: string; outsourced: boolean; note: string }[] };
export type Options = { part: Part | null; layouts: Layout[]; parts: { part_no: string; description: string }[]; partsState: LinkState; patternsState: LinkState };
export type OrderDraft = { order_id?: string; demand_id?: string; customer: string; part_no: string; qty: string; due_date: string; priority: string; pattern_code: string; cavities: string; note: string };

export const emptyOrder = (): OrderDraft => ({ customer: "", part_no: "", qty: "", due_date: "", priority: "normal", pattern_code: "", cavities: "", note: "" });

/** The part's process route from Product & Engineering, read only. */
export function RouteView({ part, state }: { part: Part | null; state?: LinkState }) {
  if (state && !state.connected) return <p className="text-xs text-muted-foreground">Product & Engineering isn't connected, so the route can't be shown.</p>;
  if (!part) return <p className="text-xs text-muted-foreground">Not an approved part in Product & Engineering, so there's no route.</p>;
  if (!part.route.length) return <p className="text-xs text-muted-foreground">No route set in Product & Engineering.</p>;
  return (
    <ol className="flex flex-wrap items-center gap-1 text-xs">
      {part.route.map((s, i) => (
        <li key={i} className="flex items-center gap-1">
          {i > 0 && <span className="text-muted-foreground">→</span>}
          <span className="rounded border px-1.5 py-0.5" title={s.note || undefined}>
            {ROUTE_LABELS[s.op] ?? s.op}
            {s.outsourced && <span className="text-muted-foreground"> (outside)</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function OrderForm({ open, initial, onClose, onSaved }: { open: boolean; initial: OrderDraft | null; onClose: () => void; onSaved: (orderId: string) => void }) {
  const [v, setV] = useState<OrderDraft>(emptyOrder());
  const [opts, setOpts] = useState<Options>();
  const save = useAction();
  const editing = !!initial?.order_id;
  const patternChoice=useRef(false);

  useEffect(() => {
    if (open) {patternChoice.current=!!initial?.pattern_code;setOpts(undefined);setV(initial ?? emptyOrder());}
  }, [open, initial]);

  useEffect(() => {
    if (!open) return;
    let current=true;
    const partNo=v.part_no.trim();
    const t = setTimeout(() => {
      api<Options>("part.options", { part_no: partNo })
        .then(next=>{
          if(!current)return;setOpts(next);
          const eligible=next.layouts.filter(l=>l.condition==="available"||l.condition==="in_use");
          if(!editing&&!patternChoice.current&&next.patternsState.connected&&!next.patternsState.error&&eligible.length===1){
            setV(prev=>prev.part_no.trim()===partNo&&!prev.pattern_code?{...prev,pattern_code:eligible[0].pattern_code}:prev);
          }
        })
        .catch(() => {if(current)setOpts(undefined);});
    }, 300);
    return () => {current=false;clearTimeout(t);};
  }, [open, v.part_no]);

  const patternLinked = !!opts?.patternsState.connected;
  const chosen = opts?.layouts.find((l) => l.pattern_code.toUpperCase() === v.pattern_code.toUpperCase());
  const cav = patternLinked ? (chosen?.cavities ?? 0) : Number(v.cavities) || 0;
  const qty = Number(v.qty) || 0;
  const moulds = mouldsNeeded(qty, cav);

  return (
    <Modal
      open={open}
      wide
      title={editing ? `Edit ${initial?.order_id}` : initial?.demand_id ? "Production order from demand" : "New production order"}
      onClose={onClose}
      footer={
        <>
          <Button tone="outline" onClick={onClose}>Cancel</Button>
          <Button
            disabled={save.busy}
            onClick={() =>
              void save.run(async () => {
                const body = { customer: v.customer, part_no: v.part_no, qty: v.qty, due_date: v.due_date, priority: v.priority, pattern_code: v.pattern_code, cavities: patternLinked ? undefined : v.cavities, note: v.note };
                if (editing) {
                  await api("orders.update", { order_id: v.order_id, ...body });
                  onSaved(v.order_id!);
                } else {
                  const r = await api<{ order_id: string }>("orders.create", { ...body, demand_id: v.demand_id });
                  onSaved(r.order_id);
                }
              })
            }
          >
            {editing ? "Save" : "Create order"}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Part number">
          <Input list="pp-parts" value={v.part_no} disabled={editing} onChange={(e) => {patternChoice.current=false;setOpts(undefined);setV({ ...v, part_no: e.target.value, pattern_code: "" });}} placeholder="e.g. PN-100" />
          <datalist id="pp-parts">{opts?.parts.map((p) => <option key={p.part_no} value={p.part_no}>{p.description}</option>)}</datalist>
        </Field>
        <Field label="Customer"><Input value={v.customer} onChange={(e) => setV({ ...v, customer: e.target.value })} /></Field>
        <Field label="Quantity (pieces)"><Input inputMode="numeric" value={v.qty} onChange={(e) => setV({ ...v, qty: e.target.value })} /></Field>
        <Field label="Due date"><Input type="date" value={v.due_date} onChange={(e) => setV({ ...v, due_date: e.target.value })} /></Field>
        <Field label="Priority">
          <Select value={v.priority} onChange={(e) => setV({ ...v, priority: e.target.value })}>
            {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
          </Select>
        </Field>
        {patternLinked ? (
          <Field label="Pattern" hint={opts?.layouts.length ? "Approved layouts for this part. A single available layout is preselected; confirm it before saving." : v.part_no ? "No approved layout in Pattern & Tooling makes this part." : "Enter the part first."}>
            <Select value={v.pattern_code} onChange={(e) => {patternChoice.current=true;setV({ ...v, pattern_code: e.target.value });}}>
              <option value="">Choose later</option>
              {opts?.layouts.map((l) => (
                <option key={l.pattern_code} value={l.pattern_code}>
                  {l.pattern_code} · {l.cavities} cav. for this part{l.pair_group_id ? ` (pair ${l.total_cavities} total)` : ""}{l.condition && l.condition !== "available" && l.condition !== "in_use" ? ` · ${l.condition}` : ""}
                </option>
              ))}
            </Select>
          </Field>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <Field label="Pattern" hint="Pattern & Tooling isn't connected: type it in."><Input value={v.pattern_code} onChange={(e) => {patternChoice.current=true;setV({ ...v, pattern_code: e.target.value });}} /></Field>
            <Field label="Cavities for this part"><Input inputMode="numeric" value={v.cavities} onChange={(e) => setV({ ...v, cavities: e.target.value })} /></Field>
          </div>
        )}
        <div className="rounded-md bg-muted/50 p-3 text-sm sm:col-span-2">
          {cav && qty ? (
            <span>
              <span className="font-semibold">{qty.toLocaleString()} pieces</span> ÷ {cav} cavities = <span className="font-semibold">{moulds.toLocaleString()} moulds</span>
              {moulds * cav > qty && <span className="text-muted-foreground"> ({(moulds * cav - qty).toLocaleString()} extra piece(s) in the last mould)</span>}
            </span>
          ) : (
            <span className="text-muted-foreground">Moulds needed shows once the quantity and pattern are set.</span>
          )}
          {chosen?.pair_group_id && <Badge tone="info">Pair group {chosen.pair_group_id}</Badge>}
        </div>
        <div className="space-y-1 sm:col-span-2">
          <span className="text-xs font-medium text-muted-foreground">Route (from Product & Engineering)</span>
          <RouteView part={opts?.part ?? null} state={opts?.partsState} />
          <LinkNote name="Product & Engineering" state={opts?.partsState?.connected ? opts.partsState : undefined} what="" />
          <LinkNote name="Pattern & Tooling" state={opts?.patternsState?.connected ? opts.patternsState : undefined} what="" />
        </div>
        <Field label="Note" className="sm:col-span-2"><Textarea value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} /></Field>
      </div>
      <div className="mt-3"><ErrorText>{save.error}</ErrorText></div>
    </Modal>
  );
}
