import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { toast } from "sonner";
import { brand } from "@/brand";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, Field, fmtDate, Input, Modal, Select, Table, useAction } from "@/kit/ui";
import { fifoPick } from "@/lib/model";
import { dnBadge, placeText, type Dn, type DnLine } from "./common";
import { DnHeaderForm } from "./DnHeaderForm";

type LotInfo = { fg_lot_id: string; date: string; inspection_id: string | null; casting_lot_id: string | null; location: string; bin: string };
type Detail = { dispatch: Dn; lots: LotInfo[] };

export function DispatchDetail() {
  const { dispatchId = "" } = useParams();
  const { can } = useSession();
  const [d, setD] = useState<Detail>();
  const [header, setHeader] = useState(false);
  const [line, setLine] = useState<DnLine | "new">();
  const [cancelling, setCancelling] = useState(false);
  const [why, setWhy] = useState("");
  const load = useAction();
  const act = useAction();
  const refresh = useCallback(() => load.run(async () => setD(await api<Detail>("dispatch.get", { dispatch_id: dispatchId }))), [dispatchId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);
  if (!d) return load.error ? <ErrorText>{load.error}</ErrorText> : <p className="text-sm text-muted-foreground">Loading…</p>;
  const dn = d.dispatch;
  const draft = dn.status === "draft";
  const edit = can("dispatch.edit");
  const lotInfo = new Map(d.lots.map((l) => [l.fg_lot_id, l]));
  const doit = (action: string, body: Record<string, unknown>, msg: string, after?: () => void) =>
    act.run(async () => {
      await api(action, { dispatch_id: dn.dispatch_id, ...body });
      toast.success(msg);
      after?.();
      await refresh();
    });
  return (
    <>
      <div className="no-print space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <Link to="/dispatches" className="text-sm text-muted-foreground hover:underline">← Dispatch notes</Link>
          <h1 className="text-xl font-semibold">{dn.dispatch_id}</h1>
          {dnBadge(dn.status)}
          <span className="flex-1" />
          {dn.status !== "cancelled" && dn.lines.length > 0 && <Button size="sm" tone="outline" onClick={() => window.print()}>Print packing list</Button>}
          {edit && dn.status !== "cancelled" && <Button size="sm" tone="outline" onClick={() => setHeader(true)}>{draft ? "Customer, vehicle, invoice" : "Transport & invoice"}</Button>}
          {edit && draft && <Button size="sm" tone="outline" onClick={() => setLine("new")}>Add line</Button>}
          {edit && draft && <Button size="sm" disabled={act.busy || !dn.lines.length} onClick={() => confirm(`Dispatch ${dn.pieces} piece(s) to ${dn.customer_name}? The picked lots leave FG stock.`) && void doit("dispatch.confirm", {}, "Dispatched")}>Dispatch</Button>}
          {((draft && edit) || (dn.status === "dispatched" && can("dispatch.approve"))) && <Button size="sm" tone="ghost" onClick={() => setCancelling(true)}>Cancel note</Button>}
        </div>
        <ErrorText>{act.error}</ErrorText>
        <div className="grid gap-4 lg:grid-cols-3">
          <Card title="Customer">
            <dl className="space-y-3 text-sm">
              <div><dt className="text-xs text-muted-foreground">Customer</dt><dd>{dn.customer_name} {dn.customer_id && <span className="text-xs text-muted-foreground">{dn.customer_id}</span>} {!dn.from_customer && <Badge tone="warn">Typed</Badge>}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Ship to</dt><dd className="whitespace-pre-wrap">{dn.ship_to || "—"}</dd></div>
              {dn.notes && <div><dt className="text-xs text-muted-foreground">Notes</dt><dd className="whitespace-pre-wrap">{dn.notes}</dd></div>}
            </dl>
          </Card>
          <Card title="Transport and invoice">
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div><dt className="text-xs text-muted-foreground">Vehicle</dt><dd>{dn.vehicle_no || "—"}</dd></div>
              <div><dt className="text-xs text-muted-foreground">LR number</dt><dd>{dn.lr_no || "—"}</dd></div>
              <div className="col-span-2"><dt className="text-xs text-muted-foreground">Transporter</dt><dd>{dn.transporter || "—"}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Invoice</dt><dd>{dn.invoice_no || "—"}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Invoice date</dt><dd>{dn.invoice_date || "—"}</dd></div>
            </dl>
          </Card>
          <Card title="Status">
            <dl className="space-y-3 text-sm">
              <div><dt className="text-xs text-muted-foreground">Date</dt><dd>{dn.date}{draft ? " (set to the day it's dispatched)" : ""}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Pieces</dt><dd className="text-lg font-semibold">{dn.pieces.toLocaleString()}</dd></div>
              {dn.dispatched_at && <div><dt className="text-xs text-muted-foreground">Dispatched</dt><dd>{dn.dispatched_by}, {fmtDate(dn.dispatched_at)}</dd></div>}
              {dn.status === "cancelled" && <div><dt className="text-xs text-muted-foreground">Cancelled</dt><dd>{dn.cancelled_by}, {fmtDate(dn.cancelled_at)} — {dn.cancel_note}</dd></div>}
            </dl>
          </Card>
        </div>
        <Card title="Lines">
          <Table
            rows={dn.lines.map((l) => ({ ...l, id: String(l.line_no) }))}
            onRow={edit && draft ? (l) => setLine(l) : undefined}
            empty="No lines yet. Add a line: the order line, the pieces and the FG lots they come from."
            cols={[
              { key: "line_no", label: "Line" },
              { key: "order", label: "Order / line", render: (l) => (l.order_id ? <span>{l.order_id}{l.order_line ? ` / ${l.order_line}` : ""} {!l.from_order && <Badge tone="warn">Typed</Badge>}</span> : <span className="text-muted-foreground">No order</span>) },
              { key: "part_no", label: "Part", render: (l) => <span className="font-medium">{l.part_no}</span> },
              { key: "pieces", label: "Pieces", className: "text-right" },
              { key: "picks", label: "FG lots", render: (l) => <span className="text-xs">{l.picks.map((p) => `${p.fg_lot_id} × ${p.pieces} (${placeText(lotInfo.get(p.fg_lot_id) ?? { location: "", bin: "" })})`).join(" · ")}</span> },
              ...(edit && draft
                ? [{ key: "x", label: "", render: (l: DnLine) => <Button size="sm" tone="ghost" disabled={act.busy} onClick={(e) => { e.stopPropagation(); if (confirm(`Remove line ${l.line_no}?`)) void doit("line.remove", { line_no: l.line_no }, "Line removed"); }}>✕</Button> }]
                : []),
            ]}
          />
        </Card>
      </div>

      <PackingList dn={dn} lots={lotInfo} />

      <DnHeaderForm open={header} dn={dn} onClose={() => setHeader(false)} onSaved={() => { setHeader(false); void refresh(); }} />
      <LineForm dn={dn} line={line} onClose={() => setLine(undefined)} onSaved={() => { setLine(undefined); void refresh(); }} />
      <Modal open={cancelling} title={`Cancel ${dn.dispatch_id}`} onClose={() => setCancelling(false)} footer={<Button tone="danger" disabled={act.busy || !why.trim()} onClick={() => void doit("dispatch.cancel", { note: why }, "Cancelled", () => setCancelling(false))}>Cancel note</Button>}>
        <div className="space-y-3">
          <p className="text-sm">{dn.status === "dispatched" ? "The pieces go back into FG stock and come off the customer's dispatched count." : "The picked lots are released."}</p>
          <Field label="Reason"><Input value={why} onChange={(e) => setWhy(e.target.value)} autoFocus /></Field>
          <ErrorText>{act.error}</ErrorText>
        </div>
      </Modal>
    </>
  );
}

/** The printed packing list (only shown when printing). */
function PackingList({ dn, lots }: { dn: Dn; lots: Map<string, LotInfo> }) {
  const rows = dn.lines.flatMap((l) => l.picks.map((p, i) => ({ l, p, first: i === 0, span: l.picks.length })));
  return (
    <div className="print-only packing-list text-[12px] text-black">
      <div className="mb-3 flex items-start justify-between border-b pb-2">
        <div>
          <p className="text-lg font-bold">{brand.company || brand.appName}</p>
          <p className="text-sm font-semibold">Packing list</p>
        </div>
        <div className="text-right">
          <p className="text-base font-bold">{dn.dispatch_id}</p>
          <p>Date {dn.date}{dn.status === "draft" ? " (draft, not dispatched yet)" : ""}</p>
        </div>
      </div>
      <div className="mb-3 grid grid-cols-2 gap-4">
        <div>
          <p className="font-semibold">Customer</p>
          <p>{dn.customer_name}{dn.customer_id ? ` (${dn.customer_id})` : ""}</p>
          <p className="whitespace-pre-wrap">{dn.ship_to}</p>
        </div>
        <div>
          <p>Vehicle: {dn.vehicle_no || "—"}</p>
          <p>Transporter: {dn.transporter || "—"} · LR: {dn.lr_no || "—"}</p>
          <p>Invoice: {dn.invoice_no || "—"}{dn.invoice_date ? ` dated ${dn.invoice_date}` : ""}</p>
        </div>
      </div>
      <table className="w-full border-collapse">
        <thead>
          <tr>
            {["#", "Order / line", "Part", "FG lot", "Inspection lot", "Pieces"].map((h) => <th key={h} className="border border-black px-1.5 py-1 text-left">{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ l, p, first, span }) => (
            <tr key={`${l.line_no}-${p.fg_lot_id}`}>
              {first && <td rowSpan={span} className="border border-black px-1.5 py-1 align-top">{l.line_no}</td>}
              {first && <td rowSpan={span} className="border border-black px-1.5 py-1 align-top">{l.order_id ? `${l.order_id}${l.order_line ? ` / ${l.order_line}` : ""}` : "—"}</td>}
              {first && <td rowSpan={span} className="border border-black px-1.5 py-1 align-top font-semibold">{l.part_no}</td>}
              <td className="border border-black px-1.5 py-1">{p.fg_lot_id}</td>
              <td className="border border-black px-1.5 py-1">{lots.get(p.fg_lot_id)?.inspection_id ?? "—"}</td>
              <td className="border border-black px-1.5 py-1 text-right">{p.pieces}</td>
            </tr>
          ))}
          <tr>
            <td colSpan={5} className="border border-black px-1.5 py-1 text-right font-semibold">Total pieces</td>
            <td className="border border-black px-1.5 py-1 text-right font-semibold">{dn.pieces}</td>
          </tr>
        </tbody>
      </table>
      {dn.notes && <p className="mt-2 whitespace-pre-wrap">Notes: {dn.notes}</p>}
      <div className="mt-10 grid grid-cols-3 gap-6 text-center">
        {["Packed by", "Checked by", "Received by (driver)"].map((s) => <p key={s} className="border-t border-black pt-1">{s}</p>)}
      </div>
    </div>
  );
}

type OrderOpt = { order_id: string; line: number; customer_id: string; customer_name: string; part_no: string; qty: number; due_date: string; dispatched: number | null; balance: number; room: number };
type LotOpt = { fg_lot_id: string; part_no: string; date: string; available: number; location: string; bin: string; inspection_id: string | null };
type LineOptions = { ordersState: { connected: boolean; error: string | null }; orders: OrderOpt[]; lots: LotOpt[] };

/** A dispatch line: the order line (or a typed part), pieces and the FG lots they come from (FIFO suggested). */
function LineForm({ dn, line, onClose, onSaved }: { dn: Dn; line?: DnLine | "new"; onClose: () => void; onSaved: () => void }) {
  const open = !!line;
  const ex = line && line !== "new" ? line : undefined;
  const [o, setO] = useState<LineOptions>();
  const [v, setV] = useState({ order_key: "", order_id: "", order_line: "", part_no: "", pieces: "", notes: "" });
  const [picks, setPicks] = useState<{ fg_lot_id: string; pieces: string }[]>([]);
  const save = useAction();
  useEffect(() => {
    if (!open) return;
    save.setError(undefined);
    setO(undefined);
    setV({ order_key: ex?.order_id && ex.from_order ? `${ex.order_id}|${ex.order_line}` : "", order_id: ex?.order_id ?? "", order_line: ex?.order_line ? String(ex.order_line) : "", part_no: ex?.part_no ?? "", pieces: ex ? String(ex.pieces) : "", notes: ex?.notes ?? "" });
    setPicks(ex ? ex.picks.map((p) => ({ fg_lot_id: p.fg_lot_id, pieces: String(p.pieces) })) : []);
    void api<LineOptions>("line.options", { dispatch_id: dn.dispatch_id, line_no: ex?.line_no }).then(setO, (e) => save.setError((e as Error).message));
  }, [open, ex]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!open) return null;
  const linked = o?.ordersState.connected;
  const order = o?.orders.find((x) => `${x.order_id}|${x.line}` === v.order_key);
  const part = linked && v.order_key ? (order?.part_no ?? v.part_no) : v.part_no;
  const lots = (o?.lots ?? []).filter((l) => part && l.part_no.trim().toUpperCase() === part.trim().toUpperCase());
  const picked = picks.reduce((s, p) => s + (Number(p.pieces) || 0), 0);
  const suggest = () => {
    const r = fifoPick(lots, part, Number(v.pieces) || 0);
    setPicks(r.picks.map((p) => ({ fg_lot_id: p.fg_lot_id, pieces: String(p.pieces) })));
    if (r.short) save.setError(`Only ${(Number(v.pieces) || 0) - r.short} piece(s) of ${part} are ready in FG.`);
    else save.setError(undefined);
  };
  const body = () => {
    const base = { dispatch_id: dn.dispatch_id, line_no: ex?.line_no, pieces: v.pieces, notes: v.notes, picks };
    if (linked && order) return { ...base, order_id: order.order_id, order_line: order.line };
    return { ...base, order_id: v.order_id, order_line: v.order_line, part_no: v.part_no };
  };
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={ex ? `${dn.dispatch_id} · line ${ex.line_no}` : `${dn.dispatch_id} · new line`}
      footer={
        <>
          <Button tone="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={save.busy || !o} onClick={() => void save.run(async () => { await api("line.save", body()); toast.success("Line saved"); onSaved(); })}>Save line</Button>
        </>
      }
    >
      <div className="space-y-3">
        {!o ? (
          <p className="text-sm text-muted-foreground">Loading orders and stock…</p>
        ) : linked ? (
          <>
            {o.ordersState.error && <ErrorText>Customer & Order couldn't be reached: {o.ordersState.error}</ErrorText>}
            <Field label={`Open order line of ${dn.customer_name}`}>
              <Select value={v.order_key} onChange={(e) => { const x = o.orders.find((y) => `${y.order_id}|${y.line}` === e.target.value); setV({ ...v, order_key: e.target.value, part_no: x?.part_no ?? "", pieces: x ? String(Math.max(0, x.room)) : v.pieces }); setPicks([]); }}>
                <option value="">Pick…</option>
                {o.orders.map((x) => <option key={`${x.order_id}|${x.line}`} value={`${x.order_id}|${x.line}`}>{x.order_id} / {x.line} · {x.part_no} · due {x.due_date} · {Math.max(0, x.room)} of {x.qty} still to send</option>)}
              </Select>
            </Field>
            {!o.orders.length && <p className="text-xs text-muted-foreground">This customer has no open order lines.</p>}
          </>
        ) : (
          <div className="grid gap-3 sm:grid-cols-3">
            <p className="text-xs text-muted-foreground sm:col-span-3">Customer & Order isn't connected: type the order (optional) and the part.</p>
            <Field label="Order (optional)"><Input value={v.order_id} onChange={(e) => setV({ ...v, order_id: e.target.value })} placeholder="SO-2026-0001" /></Field>
            <Field label="Order line (optional)"><Input inputMode="numeric" value={v.order_line} onChange={(e) => setV({ ...v, order_line: e.target.value })} /></Field>
            <Field label="Part"><Input value={v.part_no} onChange={(e) => { setV({ ...v, part_no: e.target.value }); setPicks([]); }} placeholder="PN-1001" /></Field>
          </div>
        )}
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Pieces to send"><Input inputMode="numeric" value={v.pieces} onChange={(e) => setV({ ...v, pieces: e.target.value })} className="w-32" /></Field>
          <Button tone="outline" disabled={!part || !v.pieces} onClick={suggest}>Suggest lots (oldest first)</Button>
          <span className="text-xs text-muted-foreground">{part ? `${lots.reduce((s, l) => s + l.available, 0).toLocaleString()} piece(s) of ${part} ready in ${lots.length} lot(s)` : ""}</span>
        </div>
        <div className="space-y-2">
          {picks.map((p, i) => {
            const lot = lots.find((l) => l.fg_lot_id === p.fg_lot_id);
            return (
              <div key={i} className="flex flex-wrap items-end gap-2">
                <Field label="FG lot">
                  <Select value={p.fg_lot_id} onChange={(e) => setPicks(picks.map((x, j) => (j === i ? { ...x, fg_lot_id: e.target.value } : x)))} className="w-80">
                    <option value="">Pick…</option>
                    {[...lots, ...(p.fg_lot_id && !lot ? [{ fg_lot_id: p.fg_lot_id, part_no: part, date: "", available: 0, location: "", bin: "", inspection_id: null }] : [])].map((l) => (
                      <option key={l.fg_lot_id} value={l.fg_lot_id}>{l.fg_lot_id} · {l.available} ready · {placeText(l)}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Pieces"><Input inputMode="numeric" value={p.pieces} onChange={(e) => setPicks(picks.map((x, j) => (j === i ? { ...x, pieces: e.target.value } : x)))} className="w-24" /></Field>
                <Button size="sm" tone="ghost" onClick={() => setPicks(picks.filter((_, j) => j !== i))} aria-label="Remove">✕</Button>
              </div>
            );
          })}
          <Button size="sm" tone="outline" disabled={!part} onClick={() => setPicks([...picks, { fg_lot_id: "", pieces: "" }])}>Add lot</Button>
          <p className={`text-xs ${picked !== (Number(v.pieces) || 0) ? "text-amber-700" : "text-muted-foreground"}`}>Picked {picked.toLocaleString()} of {(Number(v.pieces) || 0).toLocaleString()} piece(s).</p>
        </div>
        <Field label="Notes (optional)"><Input value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} /></Field>
        <ErrorText>{save.error}</ErrorText>
      </div>
    </Modal>
  );
}
