import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Button, Card, ErrorText, Field, fmtDate, Input, Modal, Select, Table, Textarea, useAction } from "@/kit/ui";
import { addDays, round3, toCsv } from "@/lib/model";
import { download, inspBadge, KIND_LABEL, qty, RangeBar, type Batch, type GRN, type Move, type PO, type PoBal } from "./common";

// ---- receive goods against an approved order ----
type LineIn = { material_code: string; qty: string; supplier_lot: string; cert_ref: string };
export function GrnForm({ open, onClose, onSaved, poId }: { open: boolean; onClose: () => void; onSaved: () => void; poId?: string }) {
  const nav = useNavigate();
  const [pos, setPos] = useState<PO[]>([]);
  const [po, setPo] = useState<(PO & { balance: PoBal[] }) | undefined>();
  const [sel, setSel] = useState("");
  const [head, setHead] = useState({ date: "", vehicle: "", challan_no: "", invoice_no: "", notes: "" });
  const [lines, setLines] = useState<LineIn[]>([]);
  const save = useAction();
  const load = useAction();
  useEffect(() => {
    if (!open) return;
    save.setError(undefined);
    setHead({ date: "", vehicle: "", challan_no: "", invoice_no: "", notes: "" });
    setPo(undefined);
    setSel(poId ?? "");
    void load.run(async () => setPos((await api<{ rows: PO[] }>("po.list", { status: "approved" })).rows));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open || !sel) return setPo(undefined);
    void load.run(async () => {
      const r = await api<{ po: PO & { balance: PoBal[] } }>("po.get", { po_id: sel });
      setPo(r.po);
      setLines(r.po.balance.map((l) => ({ material_code: l.material_code, qty: l.remaining > 0 ? String(l.remaining) : "", supplier_lot: "", cert_ref: "" })));
    });
  }, [sel, open]); // eslint-disable-line react-hooks/exhaustive-deps
  const setLine = (i: number, k: keyof LineIn, v: string) => setLines(lines.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  const submit = () =>
    save.run(async () => {
      const r = await api<{ grn_id: string }>("grn.create", { po_id: sel, ...head, lines });
      toast.success(`${r.grn_id} received. Inspect the batches before they go into stock.`);
      onSaved();
      nav(`/grn/${encodeURIComponent(r.grn_id)}`);
    });
  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title="Receive goods (GRN)"
      footer={
        <>
          <Button tone="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={save.busy || !po} onClick={() => void submit()}>Save receipt</Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Purchase order" hint={pos.length ? undefined : "No approved orders waiting for goods."}>
            <Select value={sel} onChange={(e) => setSel(e.target.value)}>
              <option value="">Pick an approved order…</option>
              {pos.map((p) => (
                <option key={p.po_id} value={p.po_id}>{p.po_id} · {p.supplier_name}</option>
              ))}
            </Select>
          </Field>
          <Field label="Date received" hint="Leave empty for today's production date."><Input type="date" value={head.date} onChange={(e) => setHead({ ...head, date: e.target.value })} /></Field>
          <Field label="Vehicle"><Input value={head.vehicle} onChange={(e) => setHead({ ...head, vehicle: e.target.value })} /></Field>
          <Field label="Delivery challan"><Input value={head.challan_no} onChange={(e) => setHead({ ...head, challan_no: e.target.value })} /></Field>
          <Field label="Supplier invoice"><Input value={head.invoice_no} onChange={(e) => setHead({ ...head, invoice_no: e.target.value })} /></Field>
        </div>
        {po && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="px-2 py-2">Material</th>
                  <th className="px-2 py-2 text-right">Ordered</th>
                  <th className="px-2 py-2 text-right">Left</th>
                  <th className="px-2 py-2">Received now</th>
                  <th className="px-2 py-2">Supplier lot / heat</th>
                  <th className="px-2 py-2">Test cert.</th>
                </tr>
              </thead>
              <tbody>
                {po.balance.map((l, i) => (
                  <tr key={l.material_code} className="border-b last:border-0">
                    <td className="px-2 py-1.5 font-medium">{l.material_code}</td>
                    <td className="px-2 py-1.5 text-right">{qty(l.qty)}</td>
                    <td className="px-2 py-1.5 text-right">{qty(l.remaining)}</td>
                    <td className="px-2 py-1.5"><Input inputMode="decimal" value={lines[i]?.qty ?? ""} onChange={(e) => setLine(i, "qty", e.target.value)} className="w-28" /></td>
                    <td className="px-2 py-1.5"><Input value={lines[i]?.supplier_lot ?? ""} onChange={(e) => setLine(i, "supplier_lot", e.target.value)} className="w-36" /></td>
                    <td className="px-2 py-1.5"><Input value={lines[i]?.cert_ref ?? ""} onChange={(e) => setLine(i, "cert_ref", e.target.value)} className="w-28" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-1 text-[11px] text-muted-foreground">Leave a line empty if it didn't come. Each line becomes a material batch; it goes into stock only after incoming inspection.</p>
          </div>
        )}
        <Field label="Notes"><Textarea value={head.notes} onChange={(e) => setHead({ ...head, notes: e.target.value })} /></Field>
        <ErrorText>{load.error || save.error}</ErrorText>
      </div>
    </Modal>
  );
}

// ---- incoming inspection ----
export function InspectForm({ batch, onClose, onSaved }: { batch?: Batch; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState({ accepted: "", note: "", cert_ref: "" });
  const save = useAction();
  useEffect(() => {
    if (!batch) return;
    save.setError(undefined);
    setV({ accepted: String(batch.received_qty), note: "", cert_ref: batch.cert_ref });
  }, [batch]); // eslint-disable-line react-hooks/exhaustive-deps
  const acc = Number(v.accepted);
  const rejected = batch && v.accepted !== "" && Number.isFinite(acc) ? round3(batch.received_qty - acc) : null;
  return (
    <Modal
      open={!!batch}
      onClose={onClose}
      title={`Inspect ${batch?.batch_id ?? ""}`}
      footer={
        <>
          <Button tone="outline" onClick={onClose}>Cancel</Button>
          <Button
            disabled={save.busy}
            onClick={() =>
              void save.run(async () => {
                const r = await api<{ status: string; accepted: number }>("batches.inspect", { batch_id: batch!.batch_id, accepted: v.accepted, note: v.note, cert_ref: v.cert_ref });
                toast.success(`${batch!.batch_id}: ${r.status}. ${r.accepted} ${batch!.uom} into stock.`);
                onSaved();
              })
            }
          >
            Save inspection
          </Button>
        </>
      }
    >
      {batch && (
        <div className="space-y-3">
          <p className="text-sm">
            {batch.material_code} · supplier lot <span className="font-medium">{batch.supplier_lot || "—"}</span> · received <span className="font-medium">{qty(batch.received_qty, batch.uom)}</span>
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={`Accepted (${batch.uom})`} hint="Only this goes into stock."><Input inputMode="decimal" value={v.accepted} onChange={(e) => setV({ ...v, accepted: e.target.value })} /></Field>
            <Field label="Rejected"><Input disabled value={rejected === null ? "" : String(rejected)} /></Field>
            <Field label="Test certificate"><Input value={v.cert_ref} onChange={(e) => setV({ ...v, cert_ref: e.target.value })} /></Field>
          </div>
          <Field label="Inspection note" hint="Required when anything is rejected."><Textarea value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} /></Field>
          <ErrorText>{save.error}</ErrorText>
        </div>
      )}
    </Modal>
  );
}

export function BatchTable({ rows, onRow, showGrn, showBalance }: { rows: Batch[]; onRow?: (b: Batch) => void; showGrn?: boolean; showBalance?: boolean }) {
  return (
    <Table
      rows={rows}
      rowKey="batch_id"
      onRow={onRow}
      empty="No batches."
      cols={[
        { key: "batch_id", label: "Batch", render: (b) => <span className="font-medium">{b.batch_id}</span> },
        { key: "date", label: "Received" },
        ...(showGrn ? [{ key: "grn_id", label: "GRN", render: (b: Batch) => <Link className="hover:underline" to={`/grn/${encodeURIComponent(b.grn_id)}`} onClick={(e) => e.stopPropagation()}>{b.grn_id}</Link> }] : []),
        { key: "material_code", label: "Material" },
        { key: "supplier_code", label: "Supplier" },
        { key: "supplier_lot", label: "Supplier lot" },
        { key: "received_qty", label: "Received", className: "text-right", render: (b) => qty(b.received_qty, b.uom) },
        { key: "accepted_qty", label: "Accepted", className: "text-right", render: (b) => qty(b.accepted_qty) },
        { key: "rejected_qty", label: "Rejected", className: "text-right", render: (b) => qty(b.rejected_qty) },
        ...(showBalance ? [{ key: "balance", label: "Left in stock", className: "text-right", render: (b: Batch) => qty(b.balance, b.uom) }] : []),
        { key: "inspection", label: "Inspection", render: (b) => inspBadge(b.inspection) },
      ]}
    />
  );
}

// ---- the list ----
type ListRes = { from: string; to: string; grns: GRN[]; batches: Batch[] };
export function Receipts() {
  const { can } = useSession();
  const nav = useNavigate();
  const [f, setF] = useState({ from: "", to: "", supplier: "", material: "" });
  const [res, setRes] = useState<ListRes>();
  const [open, setOpen] = useState(false);
  const [inspect, setInspect] = useState<Batch>();
  const load = useAction();
  const search = useCallback(
    (x: typeof f) =>
      load.run(async () => {
        const r = await api<ListRes>("grn.list", x);
        setRes(r);
        setF((y) => ({ ...y, from: r.from, to: r.to }));
      }),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );
  useEffect(() => {
    void load.run(async () => {
      const today = (await api<ListRes>("grn.list", {})).to;
      await search({ from: addDays(today, -29), to: today, supplier: "", material: "" });
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const exportCsv = () =>
    res &&
    download(
      `receipts-${res.from}-to-${res.to}.csv`,
      toCsv(
        res.batches.map((b) => ({ ...b, grn: res.grns.find((g) => g.grn_id === b.grn_id) })),
        [
          { key: "grn_id", label: "GRN" },
          { key: "date", label: "Production date" },
          { key: "po_id", label: "Purchase order" },
          { key: "supplier_code", label: "Supplier" },
          { key: "batch_id", label: "Batch" },
          { key: "material_code", label: "Material" },
          { key: "uom", label: "Unit" },
          { key: "supplier_lot", label: "Supplier lot" },
          { key: "received_qty", label: "Received" },
          { key: "inspection", label: "Inspection" },
          { key: "accepted_qty", label: "Accepted" },
          { key: "rejected_qty", label: "Rejected" },
          { key: "cert_ref", label: "Test certificate" },
          { key: "vehicle", label: "Vehicle", value: (r) => r.grn?.vehicle ?? "" },
          { key: "invoice_no", label: "Invoice", value: (r) => r.grn?.invoice_no ?? "" },
        ],
      ),
    );
  return (
    <div className="space-y-4">
      <Card title="Goods receipts" actions={can("stores.edit") && <Button size="sm" onClick={() => setOpen(true)}>Receive goods</Button>}>
        <RangeBar from={f.from} to={f.to} onChange={(from, to) => setF({ ...f, from, to })} onShow={() => void search(f)} busy={load.busy}>
          <Field label="Supplier"><Input value={f.supplier} onChange={(e) => setF({ ...f, supplier: e.target.value })} placeholder="SUP-01" className="w-28" /></Field>
          <Field label="Material"><Input value={f.material} onChange={(e) => setF({ ...f, material: e.target.value })} placeholder="RM-SCR-01" className="w-32" /></Field>
          <span className="flex-1" />
          <Button tone="outline" disabled={!res?.batches.length} onClick={exportCsv}>Export CSV</Button>
        </RangeBar>
        <ErrorText>{load.error}</ErrorText>
        {res && <p className="mb-2 text-xs text-muted-foreground">{res.grns.length} receipt(s), {res.batches.length} batch(es) from {res.from} to {res.to}.</p>}
        <BatchTable rows={res?.batches ?? []} showGrn onRow={(b) => (b.inspection === "pending" && can("stores.edit") ? setInspect(b) : nav(`/grn/${encodeURIComponent(b.grn_id)}`))} />
      </Card>
      <GrnForm open={open} onClose={() => setOpen(false)} onSaved={() => setOpen(false)} />
      <InspectForm batch={inspect} onClose={() => setInspect(undefined)} onSaved={() => { setInspect(undefined); void search(f); }} />
    </div>
  );
}

// ---- one receipt ----
export function GrnDetail() {
  const { id = "" } = useParams();
  const { can } = useSession();
  const [d, setD] = useState<{ grn: GRN; batches: Batch[]; moves: Move[] }>();
  const [inspect, setInspect] = useState<Batch>();
  const load = useAction();
  const refresh = useCallback(() => load.run(async () => setD(await api("grn.get", { grn_id: id }))), [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);
  if (!d) return <ErrorText>{load.error}</ErrorText>;
  const g = d.grn;
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Link to="/receipts" className="text-sm text-muted-foreground hover:underline">Receipts</Link>
        <span className="text-muted-foreground">/</span>
        <h1 className="text-xl font-semibold">{g.grn_id}</h1>
      </div>
      <Card title="Receipt">
        <dl className="grid gap-3 text-sm sm:grid-cols-3">
          <div><dt className="text-xs text-muted-foreground">Production date</dt><dd>{g.date}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Purchase order</dt><dd><Link className="hover:underline" to={`/po/${encodeURIComponent(g.po_id)}`}>{g.po_id}</Link></dd></div>
          <div><dt className="text-xs text-muted-foreground">Supplier</dt><dd>{g.supplier_code} · {g.supplier_name}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Vehicle</dt><dd>{g.vehicle || "—"}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Challan / invoice</dt><dd>{g.challan_no || "—"} / {g.invoice_no || "—"}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Received by</dt><dd>{g.received_by}</dd></div>
          {g.notes && <div className="sm:col-span-3"><dt className="text-xs text-muted-foreground">Notes</dt><dd className="whitespace-pre-wrap">{g.notes}</dd></div>}
        </dl>
      </Card>
      <Card title="Batches">
        <BatchTable rows={d.batches} showBalance onRow={can("stores.edit") ? (b) => b.inspection === "pending" && setInspect(b) : undefined} />
        {d.batches.some((b) => b.inspection === "pending") && <p className="mt-2 text-xs text-muted-foreground">Click a batch waiting for inspection to inspect it.</p>}
        {d.batches.filter((b) => b.inspection_note).map((b) => (
          <p key={b.batch_id} className="mt-1 text-xs"><span className="font-medium">{b.batch_id}</span>: {b.inspection_note} ({b.inspected_by}, {fmtDate(b.inspected_at)})</p>
        ))}
      </Card>
      <Card title="Stock movements from this receipt">
        <Table
          rows={d.moves}
          empty="Nothing in stock yet (waiting for inspection)."
          cols={[
            { key: "at", label: "When", render: (m) => fmtDate(m.at) },
            { key: "kind", label: "Movement", render: (m) => KIND_LABEL[m.kind] ?? m.kind },
            { key: "batch_id", label: "Batch" },
            { key: "qty", label: "Qty", className: "text-right", render: (m) => qty(m.qty) },
            { key: "by", label: "By" },
          ]}
        />
      </Card>
      <InspectForm batch={inspect} onClose={() => setInspect(undefined)} onSaved={() => { setInspect(undefined); void refresh(); }} />
    </div>
  );
}
