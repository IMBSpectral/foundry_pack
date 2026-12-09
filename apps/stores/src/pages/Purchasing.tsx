import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Button, Card, ErrorText, Field, fmtDate, Input, Modal, Select, Table, Textarea, useAction } from "@/kit/ui";
import { toCsv } from "@/lib/model";
import { download, poBadge, prBadge, qty, useOptions, type Batch, type GRN, type PO, type PoBal, type PR } from "./common";
import { BatchTable, GrnForm } from "./Receipts";

// ---- purchase request ----
export function PrForm({ open, onClose, onSaved, pr }: { open: boolean; onClose: () => void; onSaved: () => void; pr?: PR }) {
  const { opts, error: optErr } = useOptions(open);
  const [v, setV] = useState({ material_code: "", qty: "", needed_by: "", department: "", reason: "" });
  const save = useAction();
  useEffect(() => {
    if (!open) return;
    save.setError(undefined);
    setV(pr ? { material_code: pr.material_code, qty: String(pr.qty), needed_by: pr.needed_by, department: pr.department, reason: pr.reason } : { material_code: "", qty: "", needed_by: "", department: "", reason: "" });
  }, [open, pr]); // eslint-disable-line react-hooks/exhaustive-deps
  const m = opts?.materials.find((x) => x.code === v.material_code);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={pr ? `Edit ${pr.pr_id}` : "Raise a purchase request"}
      footer={
        <>
          <Button tone="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={save.busy} onClick={() => void save.run(async () => { const r = await api<{ pr_id: string }>("pr.save", { id: pr?.id, ...v }); toast.success(`${r.pr_id} saved`); onSaved(); })}>
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Material" className="sm:col-span-2">
          <Select value={v.material_code} onChange={(e) => setV({ ...v, material_code: e.target.value })}>
            <option value="">Pick…</option>
            {(opts?.materials ?? []).filter((x) => x.active).map((x) => (
              <option key={x.code} value={x.code}>{x.code} · {x.description}</option>
            ))}
          </Select>
        </Field>
        <Field label={`Quantity${m ? ` (${m.uom})` : ""}`}><Input inputMode="decimal" value={v.qty} onChange={(e) => setV({ ...v, qty: e.target.value })} /></Field>
        <Field label="Needed by"><Input type="date" value={v.needed_by} onChange={(e) => setV({ ...v, needed_by: e.target.value })} /></Field>
        <Field label="For department">
          <Select value={v.department} onChange={(e) => setV({ ...v, department: e.target.value })}>
            <option value="">—</option>
            {(opts?.departments ?? []).map((d) => (
              <option key={d}>{d}</option>
            ))}
          </Select>
        </Field>
        <Field label="Why" className="sm:col-span-2"><Textarea value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} /></Field>
      </div>
      <ErrorText>{optErr || save.error}</ErrorText>
    </Modal>
  );
}

// ---- purchase order ----
type LineIn = { material_code: string; qty: string; rate: string; pr_id: string };
const blankLine = (): LineIn => ({ material_code: "", qty: "", rate: "", pr_id: "" });
export function PoForm({ open, onClose, onSaved, po }: { open: boolean; onClose: () => void; onSaved: (id: string) => void; po?: PO }) {
  const { opts, error: optErr } = useOptions(open);
  const [prs, setPrs] = useState<PR[]>([]);
  const [v, setV] = useState({ supplier_code: "", expected_date: "", notes: "" });
  const [lines, setLines] = useState<LineIn[]>([blankLine()]);
  const save = useAction();
  useEffect(() => {
    if (!open) return;
    save.setError(undefined);
    setV(po ? { supplier_code: po.supplier_code, expected_date: po.expected_date, notes: po.notes } : { supplier_code: "", expected_date: "", notes: "" });
    setLines(po ? po.lines.map((l) => ({ material_code: l.material_code, qty: String(l.qty), rate: l.rate === null ? "" : String(l.rate), pr_id: l.pr_id ?? "" })) : [blankLine()]);
    void api<{ rows: PR[] }>("pr.list", { status: "approved" }).then((r) => setPrs(r.rows)).catch(() => setPrs([]));
  }, [open, po]); // eslint-disable-line react-hooks/exhaustive-deps
  const sup = opts?.suppliers.find((s) => s.code === v.supplier_code);
  const allowed = (opts?.materials ?? []).filter((m) => m.active && (!sup || !sup.materials.length || sup.materials.some((x) => x.toUpperCase() === m.code.toUpperCase())));
  const setLine = (i: number, p: Partial<LineIn>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...p } : l)));
  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={po ? `Edit ${po.po_id}` : "New purchase order"}
      footer={
        <>
          <Button tone="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={save.busy} onClick={() => void save.run(async () => { const r = await api<{ po_id: string }>("po.save", { po_id: po?.po_id, ...v, lines }); toast.success(`${r.po_id} saved. It needs approval before goods can be received.`); onSaved(r.po_id); })}>
            Save order
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Supplier" hint="Only approved suppliers.">
            <Select value={v.supplier_code} onChange={(e) => setV({ ...v, supplier_code: e.target.value })}>
              <option value="">Pick…</option>
              {(opts?.suppliers ?? []).filter((s) => s.approved && s.active).map((s) => (
                <option key={s.code} value={s.code}>{s.code} · {s.name}</option>
              ))}
            </Select>
          </Field>
          <Field label="Expected delivery"><Input type="date" value={v.expected_date} onChange={(e) => setV({ ...v, expected_date: e.target.value })} /></Field>
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="px-1 py-1.5">Material</th>
              <th className="px-1 py-1.5">Quantity</th>
              <th className="px-1 py-1.5">Rate</th>
              <th className="px-1 py-1.5">Against request</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i}>
                <td className="px-1 py-1">
                  <Select value={l.material_code} onChange={(e) => setLine(i, { material_code: e.target.value, pr_id: "" })}>
                    <option value="">Pick…</option>
                    {allowed.map((m) => (
                      <option key={m.code} value={m.code}>{m.code} · {m.description} ({m.uom})</option>
                    ))}
                  </Select>
                </td>
                <td className="px-1 py-1"><Input inputMode="decimal" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} className="w-28" /></td>
                <td className="px-1 py-1"><Input inputMode="decimal" value={l.rate} onChange={(e) => setLine(i, { rate: e.target.value })} className="w-24" /></td>
                <td className="px-1 py-1">
                  <Select
                    value={l.pr_id}
                    onChange={(e) => {
                      const pr = prs.find((p) => p.pr_id === e.target.value);
                      setLine(i, { pr_id: e.target.value, qty: l.qty || (pr ? String(pr.qty) : "") });
                    }}
                    className="w-40"
                  >
                    <option value="">—</option>
                    {prs.filter((p) => p.material_code.toUpperCase() === l.material_code.toUpperCase() || p.pr_id === l.pr_id).map((p) => (
                      <option key={p.pr_id} value={p.pr_id}>{p.pr_id} ({qty(p.qty)})</option>
                    ))}
                  </Select>
                </td>
                <td className="px-1 py-1">{lines.length > 1 && <Button size="sm" tone="ghost" onClick={() => setLines(lines.filter((_, j) => j !== i))}>✕</Button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <Button size="sm" tone="outline" onClick={() => setLines([...lines, blankLine()])}>Add line</Button>
        <Field label="Notes"><Textarea value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} /></Field>
        <ErrorText>{optErr || save.error}</ErrorText>
      </div>
    </Modal>
  );
}

/** Ask for a note, then move a request or order to a new status. */
function Decide({ target, onClose, onDone }: { target?: { kind: "pr" | "po"; id: string; to: string; label: string }; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState("");
  const act = useAction();
  useEffect(() => {
    setNote("");
    act.setError(undefined);
  }, [target]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Modal
      open={!!target}
      onClose={onClose}
      title={target?.label ?? ""}
      footer={
        <>
          <Button tone="outline" onClick={onClose}>Back</Button>
          <Button
            tone={target?.to === "approved" ? "primary" : "danger"}
            disabled={act.busy}
            onClick={() =>
              void act.run(async () => {
                await api(target!.kind === "pr" ? "pr.decide" : "po.decide", { [target!.kind === "pr" ? "pr_id" : "po_id"]: target!.id, to: target!.to, note });
                toast.success(`${target!.id} ${target!.to}`);
                onDone();
              })
            }
          >
            {target?.label}
          </Button>
        </>
      }
    >
      <Field label={target?.to === "approved" ? "Note (optional)" : "Reason"}><Textarea value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <ErrorText>{act.error}</ErrorText>
    </Modal>
  );
}

export function Purchasing() {
  const { can } = useSession();
  const nav = useNavigate();
  const [prStatus, setPrStatus] = useState("open");
  const [poStatus, setPoStatus] = useState("");
  const [prs, setPrs] = useState<PR[]>([]);
  const [pos, setPos] = useState<PO[]>([]);
  const [pr, setPr] = useState<PR>();
  const [modal, setModal] = useState<"pr" | "po" | null>(null);
  const [decide, setDecide] = useState<{ kind: "pr" | "po"; id: string; to: string; label: string }>();
  const load = useAction();
  const refresh = useCallback(
    () =>
      load.run(async () => {
        const [a, b] = await Promise.all([api<{ rows: PR[] }>("pr.list", { status: prStatus }), api<{ rows: PO[] }>("po.list", { status: poStatus })]);
        setPrs(a.rows);
        setPos(b.rows);
      }),
    [prStatus, poStatus], // eslint-disable-line react-hooks/exhaustive-deps
  );
  useEffect(() => void refresh(), [refresh]);
  const exportPos = () =>
    download(
      "purchase-orders.csv",
      toCsv(
        pos.flatMap((p) => p.lines.map((l) => ({ ...p, ...l }))),
        [
          { key: "po_id", label: "Order" },
          { key: "date", label: "Date" },
          { key: "status", label: "Status" },
          { key: "supplier_code", label: "Supplier" },
          { key: "supplier_name", label: "Supplier name" },
          { key: "expected_date", label: "Expected" },
          { key: "material_code", label: "Material" },
          { key: "qty", label: "Quantity" },
          { key: "rate", label: "Rate" },
          { key: "pr_id", label: "Request" },
          { key: "raised_by_name", label: "Raised by" },
          { key: "approved_by_name", label: "Approved by" },
        ],
      ),
    );
  return (
    <div className="space-y-4">
      <ErrorText>{load.error}</ErrorText>
      <Card
        title="Purchase requests"
        actions={
          <>
            <Select value={prStatus} onChange={(e) => setPrStatus(e.target.value)} className="h-8 w-36">
              <option value="open">Waiting</option>
              <option value="approved">Approved</option>
              <option value="ordered">Ordered</option>
              <option value="rejected">Rejected</option>
              <option value="closed">Closed</option>
              <option value="">This year (all)</option>
            </Select>
            {can("stores.edit") && <Button size="sm" onClick={() => { setPr(undefined); setModal("pr"); }}>Raise request</Button>}
          </>
        }
      >
        <Table
          rows={prs}
          rowKey="pr_id"
          empty="No requests."
          cols={[
            { key: "pr_id", label: "Request", render: (r) => <span className="font-medium">{r.pr_id}</span> },
            { key: "date", label: "Date" },
            { key: "material_code", label: "Material" },
            { key: "qty", label: "Qty", className: "text-right", render: (r) => qty(r.qty) },
            { key: "needed_by", label: "Needed by" },
            { key: "department", label: "For" },
            { key: "raised_by_name", label: "Raised by" },
            { key: "status", label: "Status", render: (r) => <span>{prBadge(r.status)} {r.po_id && <Link className="text-xs hover:underline" to={`/po/${encodeURIComponent(r.po_id)}`}>{r.po_id}</Link>}</span> },
            {
              key: "act",
              label: "",
              render: (r) => (
                <span className="flex justify-end gap-1">
                  {r.status === "open" && can("stores.edit") && <Button size="sm" tone="ghost" onClick={() => { setPr(r); setModal("pr"); }}>Edit</Button>}
                  {r.status === "open" && can("stores.approve") && (
                    <>
                      <Button size="sm" tone="outline" onClick={() => setDecide({ kind: "pr", id: r.pr_id, to: "approved", label: "Approve" })}>Approve</Button>
                      <Button size="sm" tone="ghost" onClick={() => setDecide({ kind: "pr", id: r.pr_id, to: "rejected", label: "Reject" })}>Reject</Button>
                    </>
                  )}
                  {(r.status === "approved" || r.status === "ordered") && can("stores.approve") && <Button size="sm" tone="ghost" onClick={() => setDecide({ kind: "pr", id: r.pr_id, to: "closed", label: "Close" })}>Close</Button>}
                </span>
              ),
            },
          ]}
        />
      </Card>
      <Card
        title="Purchase orders"
        actions={
          <>
            <Select value={poStatus} onChange={(e) => setPoStatus(e.target.value)} className="h-8 w-40">
              <option value="">All</option>
              <option value="draft">Awaiting approval</option>
              <option value="approved">Approved (open)</option>
              <option value="received">Received</option>
              <option value="closed">Closed</option>
              <option value="cancelled">Cancelled</option>
            </Select>
            <Button size="sm" tone="outline" disabled={!pos.length} onClick={exportPos}>Export CSV</Button>
            {can("stores.edit") && <Button size="sm" onClick={() => setModal("po")}>New order</Button>}
          </>
        }
      >
        <Table
          rows={pos}
          rowKey="po_id"
          empty="No orders."
          onRow={(p) => nav(`/po/${encodeURIComponent(p.po_id)}`)}
          cols={[
            { key: "po_id", label: "Order", render: (p) => <span className="font-medium">{p.po_id}</span> },
            { key: "date", label: "Date" },
            { key: "supplier_name", label: "Supplier", render: (p) => `${p.supplier_code} · ${p.supplier_name}` },
            { key: "lines", label: "Materials", render: (p) => <span className="text-xs">{p.lines.map((l) => `${l.material_code} ${qty(l.qty)}`).join(" · ")}</span> },
            { key: "expected_date", label: "Expected" },
            { key: "status", label: "Status", render: (p) => poBadge(p.status) },
          ]}
        />
      </Card>
      <PrForm open={modal === "pr"} pr={pr} onClose={() => setModal(null)} onSaved={() => { setModal(null); void refresh(); }} />
      <PoForm open={modal === "po"} onClose={() => setModal(null)} onSaved={(id) => { setModal(null); nav(`/po/${encodeURIComponent(id)}`); }} />
      <Decide target={decide} onClose={() => setDecide(undefined)} onDone={() => { setDecide(undefined); void refresh(); }} />
    </div>
  );
}

type PoRes = { po: PO & { balance: PoBal[] }; grns: GRN[]; batches: Batch[]; fourEyes: boolean };
export function PoDetail() {
  const { id = "" } = useParams();
  const { can, me } = useSession();
  const [d, setD] = useState<PoRes>();
  const [modal, setModal] = useState<"edit" | "grn" | null>(null);
  const [decide, setDecide] = useState<{ kind: "pr" | "po"; id: string; to: string; label: string }>();
  const load = useAction();
  const refresh = useCallback(() => load.run(async () => setD(await api<PoRes>("po.get", { po_id: id }))), [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);
  if (!d) return <ErrorText>{load.error}</ErrorText>;
  const p = d.po;
  const ownBlocked = d.fourEyes && p.raised_by === me?.uid;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Link to="/purchasing" className="text-sm text-muted-foreground hover:underline">Purchasing</Link>
        <span className="text-muted-foreground">/</span>
        <h1 className="text-xl font-semibold">{p.po_id}</h1>
        {poBadge(p.status)}
        <span className="flex-1" />
        {p.status === "draft" && can("stores.edit") && <Button size="sm" tone="outline" onClick={() => setModal("edit")}>Edit</Button>}
        {p.status === "draft" && can("stores.approve") && (
          <Button size="sm" disabled={ownBlocked} title={ownBlocked ? "Someone else must approve an order you raised (four-eyes rule)." : undefined} onClick={() => setDecide({ kind: "po", id: p.po_id, to: "approved", label: "Approve" })}>
            Approve
          </Button>
        )}
        {p.status === "approved" && can("stores.edit") && <Button size="sm" onClick={() => setModal("grn")}>Receive goods</Button>}
        {(p.status === "draft" || p.status === "approved") && can("stores.approve") && !d.grns.length && <Button size="sm" tone="ghost" onClick={() => setDecide({ kind: "po", id: p.po_id, to: "cancelled", label: "Cancel order" })}>Cancel order</Button>}
        {(p.status === "approved" || p.status === "received") && can("stores.approve") && <Button size="sm" tone="ghost" onClick={() => setDecide({ kind: "po", id: p.po_id, to: "closed", label: "Close order" })}>Close order</Button>}
      </div>
      {ownBlocked && p.status === "draft" && <p className="text-xs text-muted-foreground">You raised this order, so someone else must approve it (four-eyes rule in Settings).</p>}
      <Card title="Order">
        <dl className="grid gap-3 text-sm sm:grid-cols-3">
          <div><dt className="text-xs text-muted-foreground">Supplier</dt><dd>{p.supplier_code} · {p.supplier_name}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Date</dt><dd>{p.date}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Expected delivery</dt><dd>{p.expected_date || "—"}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Raised by</dt><dd>{p.raised_by_name}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Approved by</dt><dd>{p.approved_by_name ? `${p.approved_by_name}, ${fmtDate(p.approved_at)}` : "—"}</dd></div>
          {p.status_note && <div><dt className="text-xs text-muted-foreground">Last note</dt><dd>{p.status_note}</dd></div>}
          {p.notes && <div className="sm:col-span-3"><dt className="text-xs text-muted-foreground">Notes</dt><dd className="whitespace-pre-wrap">{p.notes}</dd></div>}
        </dl>
      </Card>
      <Card title="Lines">
        <Table
          rows={p.balance}
          rowKey="line"
          cols={[
            { key: "line", label: "#" },
            { key: "material_code", label: "Material", render: (l) => <span className="font-medium">{l.material_code}</span> },
            { key: "qty", label: "Ordered", className: "text-right", render: (l) => qty(l.qty) },
            { key: "rate", label: "Rate", className: "text-right", render: (l) => (l.rate === null ? "—" : l.rate.toLocaleString()) },
            { key: "received", label: "Received", className: "text-right", render: (l) => qty(l.received) },
            { key: "remaining", label: "Left", className: "text-right", render: (l) => qty(l.remaining) },
            { key: "pr_id", label: "Request" },
          ]}
        />
      </Card>
      <Card title="Receipts and batches">
        <div className="mb-2 flex flex-wrap gap-2 text-sm">
          {d.grns.map((g) => (
            <Link key={g.grn_id} to={`/grn/${encodeURIComponent(g.grn_id)}`} className="rounded-md border px-2 py-1 hover:bg-muted">{g.grn_id} · {g.date}</Link>
          ))}
        </div>
        <BatchTable rows={d.batches} />
      </Card>
      <PoForm open={modal === "edit"} po={p} onClose={() => setModal(null)} onSaved={() => { setModal(null); void refresh(); }} />
      <GrnForm open={modal === "grn"} poId={p.po_id} onClose={() => setModal(null)} onSaved={() => setModal(null)} />
      <Decide target={decide} onClose={() => setDecide(undefined)} onDone={() => { setDecide(undefined); void refresh(); }} />
    </div>
  );
}
