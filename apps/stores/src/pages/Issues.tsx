import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, Field, Input, Modal, Select, Table, Textarea, useAction } from "@/kit/ui";
import { addDays, round3, toCsv } from "@/lib/model";
import { download, qty, RangeBar, useOptions, type Issue, type Material } from "./common";

type BatchStock = { batch_id: string; received_date: string; balance: number; supplier_lot: string; supplier_code: string };
type Suggest = { material: Material; available: number; batches: BatchStock[]; draws: { batch_id: string; qty: number }[]; error: string | null };

/** Issue material to a department. The batches are suggested oldest first (FIFO); stock can never go negative. */
export function IssueForm({ open, onClose, onSaved, material }: { open: boolean; onClose: () => void; onSaved: () => void; material?: string }) {
  const { opts, error: optErr } = useOptions(open);
  const [v, setV] = useState({ material_code: "", qty: "", issued_to: "", ref: "", notes: "", date: "" });
  const [sug, setSug] = useState<Suggest>();
  const [draws, setDraws] = useState<Record<string, string>>({});
  const save = useAction();
  const look = useAction();
  useEffect(() => {
    if (!open) return;
    save.setError(undefined);
    setV({ material_code: material ?? "", qty: "", issued_to: "", ref: "", notes: "", date: "" });
    setSug(undefined);
    setDraws({});
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  // Ask for the FIFO suggestion whenever material or quantity change.
  useEffect(() => {
    if (!open || !v.material_code) return setSug(undefined);
    const t = setTimeout(
      () =>
        void look.run(async () => {
          const r = await api<Suggest>("issues.suggest", { material_code: v.material_code, qty: Number(v.qty) > 0 ? v.qty : "" });
          setSug(r);
          setDraws(Object.fromEntries(r.draws.map((d) => [d.batch_id, String(d.qty)])));
        }),
      250,
    );
    return () => clearTimeout(t);
  }, [open, v.material_code, v.qty]); // eslint-disable-line react-hooks/exhaustive-deps
  const picked = round3(Object.values(draws).reduce((s, x) => s + (Number(x) || 0), 0));
  const mats = (opts?.materials ?? []).filter((m) => m.active);
  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title="Issue material"
      footer={
        <>
          <Button tone="outline" onClick={onClose}>Cancel</Button>
          <Button
            disabled={save.busy}
            onClick={() =>
              void save.run(async () => {
                const list = Object.entries(draws).filter(([, q]) => Number(q) > 0).map(([batch_id, q]) => ({ batch_id, qty: q }));
                const r = await api<{ issue_id: string }>("issues.create", { ...v, draws: list });
                toast.success(`${r.issue_id} issued`);
                onSaved();
              })
            }
          >
            Issue
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Material">
            <Select value={v.material_code} onChange={(e) => setV({ ...v, material_code: e.target.value })}>
              <option value="">Pick…</option>
              {mats.map((m) => (
                <option key={m.code} value={m.code}>{m.code} · {m.description}</option>
              ))}
            </Select>
          </Field>
          <Field label={`Quantity${sug ? ` (${sug.material.uom})` : ""}`} hint={sug ? `${qty(sug.available, sug.material.uom)} in stock` : undefined}>
            <Input inputMode="decimal" value={v.qty} onChange={(e) => setV({ ...v, qty: e.target.value })} />
          </Field>
          <Field label="Issued to (department)">
            <Select value={v.issued_to} onChange={(e) => setV({ ...v, issued_to: e.target.value })}>
              <option value="">Pick…</option>
              {(opts?.departments ?? []).map((d) => (
                <option key={d}>{d}</option>
              ))}
            </Select>
          </Field>
          <Field label="Reference" hint="Heat number, work order, job…"><Input value={v.ref} onChange={(e) => setV({ ...v, ref: e.target.value })} placeholder="H-4001" /></Field>
          <Field label="Date" hint="Leave empty for today's production date."><Input type="date" value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} /></Field>
        </div>
        {sug && (
          <div>
            <p className="mb-1 text-xs font-medium text-muted-foreground">Batches (oldest first; the FIFO suggestion is filled in, change it if needed)</p>
            {sug.batches.length === 0 ? (
              <p className="text-sm text-red-700">No stock of {sug.material.code}.</p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th className="px-2 py-1.5">Batch</th>
                    <th className="px-2 py-1.5">Received</th>
                    <th className="px-2 py-1.5">Supplier lot</th>
                    <th className="px-2 py-1.5 text-right">Left</th>
                    <th className="px-2 py-1.5">Take</th>
                  </tr>
                </thead>
                <tbody>
                  {sug.batches.map((b) => (
                    <tr key={b.batch_id} className="border-b last:border-0">
                      <td className="px-2 py-1 font-medium">{b.batch_id}</td>
                      <td className="px-2 py-1">{b.received_date}</td>
                      <td className="px-2 py-1">{b.supplier_lot}</td>
                      <td className="px-2 py-1 text-right">{qty(b.balance)}</td>
                      <td className="px-2 py-1"><Input inputMode="decimal" value={draws[b.batch_id] ?? ""} onChange={(e) => setDraws({ ...draws, [b.batch_id]: e.target.value })} className="h-8 w-28" /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {sug.error && <p className="mt-1 text-sm text-red-700">{sug.error}</p>}
            {Number(v.qty) > 0 && Math.abs(picked - Number(v.qty)) > 1e-9 && <p className="mt-1 text-xs text-amber-700">The batches add up to {picked}; the issue is for {v.qty}.</p>}
          </div>
        )}
        <Field label="Notes"><Textarea value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} /></Field>
        <ErrorText>{optErr || look.error || save.error}</ErrorText>
      </div>
    </Modal>
  );
}

type ListRes = { from: string; to: string; rows: Issue[]; departments: string[] };
export function Issues() {
  const { can } = useSession();
  const [f, setF] = useState({ from: "", to: "", material: "", issued_to: "", ref: "" });
  const [res, setRes] = useState<ListRes>();
  const [open, setOpen] = useState(false);
  const [cancel, setCancel] = useState<Issue>();
  const [note, setNote] = useState("");
  const load = useAction();
  const act = useAction();
  const search = useCallback(
    (x: typeof f) =>
      load.run(async () => {
        const r = await api<ListRes>("issues.list", x);
        setRes(r);
        setF((y) => ({ ...y, from: r.from, to: r.to }));
      }),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );
  useEffect(() => {
    void load.run(async () => {
      const today = (await api<ListRes>("issues.list", {})).to;
      await search({ from: addDays(today, -6), to: today, material: "", issued_to: "", ref: "" });
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const live = res?.rows.filter((r) => r.status === "issued") ?? [];
  // Totals per material and unit (quantities of different materials are never added together).
  const totals = new Map<string, { material_code: string; uom: string; qty: number; count: number }>();
  for (const r of live) {
    const k = `${r.material_code}|${r.uom}`;
    const t = totals.get(k) ?? { material_code: r.material_code, uom: r.uom, qty: 0, count: 0 };
    t.qty = round3(t.qty + r.qty);
    t.count++;
    totals.set(k, t);
  }
  const exportCsv = () =>
    res &&
    download(
      `issues-${res.from}-to-${res.to}.csv`,
      toCsv(
        res.rows.flatMap((r) => r.draws.map((d) => ({ ...r, batch_id: d.batch_id, batch_qty: d.qty }))),
        [
          { key: "issue_id", label: "Issue" },
          { key: "date", label: "Production date" },
          { key: "status", label: "Status" },
          { key: "material_code", label: "Material" },
          { key: "qty", label: "Issue qty" },
          { key: "uom", label: "Unit" },
          { key: "batch_id", label: "Batch" },
          { key: "batch_qty", label: "Qty from batch" },
          { key: "issued_to", label: "Issued to" },
          { key: "ref", label: "Reference" },
          { key: "issued_by", label: "Issued by" },
          { key: "notes", label: "Notes" },
        ],
      ),
    );
  return (
    <div className="space-y-4">
      <Card title="Material issues" actions={can("stores.edit") && <Button size="sm" onClick={() => setOpen(true)}>Issue material</Button>}>
        <RangeBar from={f.from} to={f.to} onChange={(from, to) => setF({ ...f, from, to })} onShow={() => void search(f)} busy={load.busy}>
          <Field label="Material"><Input value={f.material} onChange={(e) => setF({ ...f, material: e.target.value })} placeholder="RM-SCR-01" className="w-32" /></Field>
          <Field label="Department">
            <Select value={f.issued_to} onChange={(e) => setF({ ...f, issued_to: e.target.value })} className="w-36">
              <option value="">All</option>
              {(res?.departments ?? []).map((d) => (
                <option key={d}>{d}</option>
              ))}
            </Select>
          </Field>
          <Field label="Reference"><Input value={f.ref} onChange={(e) => setF({ ...f, ref: e.target.value })} placeholder="H-4001" className="w-28" /></Field>
          <span className="flex-1" />
          <Button tone="outline" disabled={!res?.rows.length} onClick={exportCsv}>Export CSV</Button>
        </RangeBar>
        <ErrorText>{load.error || act.error}</ErrorText>
        <Table
          rows={res?.rows ?? []}
          rowKey="issue_id"
          empty="No issues in this range."
          onRow={can("stores.approve") ? (r) => r.status === "issued" && (setNote(""), setCancel(r)) : undefined}
          cols={[
            { key: "issue_id", label: "Issue", render: (r) => <span className="font-medium">{r.issue_id}</span> },
            { key: "date", label: "Date" },
            { key: "material_code", label: "Material" },
            { key: "qty", label: "Qty", className: "text-right", render: (r) => qty(r.qty, r.uom) },
            { key: "issued_to", label: "To" },
            { key: "ref", label: "Reference" },
            { key: "draws", label: "Batches", render: (r) => <span className="text-xs">{r.draws.map((d) => `${d.batch_id} (${qty(d.qty)})`).join(" · ")}</span> },
            { key: "issued_by", label: "By" },
            { key: "status", label: "", render: (r) => (r.status === "cancelled" ? <Badge tone="bad">Cancelled</Badge> : null) },
          ]}
        />
      </Card>
      {totals.size > 0 && (
        <Card title="Issued per material (cancelled issues left out)">
          <Table
            rows={[...totals.values()]}
            rowKey="material_code"
            cols={[
              { key: "material_code", label: "Material", render: (r) => <span className="font-medium">{r.material_code}</span> },
              { key: "count", label: "Issues", className: "text-right" },
              { key: "qty", label: "Quantity", className: "text-right", render: (r) => qty(r.qty, r.uom) },
            ]}
          />
        </Card>
      )}
      <IssueForm open={open} onClose={() => setOpen(false)} onSaved={() => { setOpen(false); void search(f); }} />
      <Modal
        open={!!cancel}
        onClose={() => setCancel(undefined)}
        title={`Cancel ${cancel?.issue_id ?? ""}`}
        footer={
          <>
            <Button tone="outline" onClick={() => setCancel(undefined)}>Keep</Button>
            <Button tone="danger" disabled={act.busy} onClick={() => void act.run(async () => { await api("issues.cancel", { issue_id: cancel!.issue_id, note }); toast.success("Issue cancelled; stock returned to its batches"); setCancel(undefined); await search(f); })}>
              Cancel issue
            </Button>
          </>
        }
      >
        <p className="mb-2 text-sm">{cancel && `${qty(cancel.qty, cancel.uom)} of ${cancel.material_code} goes back into the batches it came from.`}</p>
        <Field label="Reason"><Textarea value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <ErrorText>{act.error}</ErrorText>
      </Modal>
    </div>
  );
}
