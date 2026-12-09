import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, Field, fmtDate, Input, Modal, Search, Select, Table, Textarea, useAction } from "@/kit/ui";
import { addDays, CATEGORIES, toCsv } from "@/lib/model";
import { catLabel, download, KIND_LABEL, qty, RangeBar, Stat, type Batch, type Issue, type Material, type Move, type StockRow } from "./common";
import { IssueForm } from "./Issues";
import { BatchTable } from "./Receipts";

type StockRes = { rows: Required<StockRow>[]; batches: Batch[] };

export function Stock() {
  const nav = useNavigate();
  const [d, setD] = useState<StockRes>();
  const [s, setS] = useState("");
  const [cat, setCat] = useState("");
  const [onlyLow, setOnlyLow] = useState(false);
  const load = useAction();
  useEffect(() => void load.run(async () => setD(await api<StockRes>("stock.list"))), []); // eslint-disable-line react-hooks/exhaustive-deps
  const needle = s.trim().toUpperCase();
  const rows = (d?.rows ?? []).filter((r) => (!cat || r.category === cat) && (!onlyLow || r.below_reorder) && (!needle || `${r.material_code} ${r.description}`.toUpperCase().includes(needle)));
  const exportCsv = () =>
    d &&
    download(
      "stock-by-batch.csv",
      toCsv(
        d.batches.map((b) => ({ ...b, m: d.rows.find((r) => r.material_code.toUpperCase() === b.material_code.toUpperCase()) })),
        [
          { key: "material_code", label: "Material" },
          { key: "description", label: "Description", value: (r) => r.m?.description ?? "" },
          { key: "category", label: "Category", value: (r) => catLabel(r.m?.category ?? "") },
          { key: "batch_id", label: "Batch" },
          { key: "date", label: "Received" },
          { key: "supplier_code", label: "Supplier" },
          { key: "supplier_lot", label: "Supplier lot" },
          { key: "balance", label: "On hand" },
          { key: "uom", label: "Unit" },
        ],
      ),
    );
  return (
    <div className="space-y-4">
      {d && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Materials" value={d.rows.length} />
          <Stat label="At or below reorder" value={d.rows.filter((r) => r.below_reorder).length} tone={d.rows.some((r) => r.below_reorder) ? "text-amber-700" : ""} />
          <Stat label="Out of stock" value={d.rows.filter((r) => r.on_hand <= 0).length} />
          <Stat label="Batches in stock" value={d.batches.length} />
        </div>
      )}
      <Card title="Stock by material" actions={<Button size="sm" tone="outline" disabled={!d?.batches.length} onClick={exportCsv}>Export CSV (by batch)</Button>}>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Search value={s} onChange={setS} placeholder="Search code or description" />
          <Select value={cat} onChange={(e) => setCat(e.target.value)} className="w-40">
            <option value="">All categories</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>{catLabel(c)}</option>
            ))}
          </Select>
          <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={onlyLow} onChange={(e) => setOnlyLow(e.target.checked)} /> Only at or below reorder</label>
        </div>
        <ErrorText>{load.error}</ErrorText>
        <Table
          rows={rows}
          rowKey="material_code"
          onRow={(r) => nav(`/materials/${encodeURIComponent(r.material_code)}`)}
          empty={d ? "No materials match." : "Loading…"}
          cols={[
            { key: "material_code", label: "Material", render: (r) => <span><span className="font-medium">{r.material_code}</span><span className="block text-xs text-muted-foreground">{r.description}</span></span> },
            { key: "category", label: "Category", render: (r) => catLabel(r.category) },
            { key: "grade_code", label: "Grade" },
            { key: "on_hand", label: "On hand", className: "text-right", render: (r) => <span className={r.on_hand <= 0 ? "text-red-700" : ""}>{qty(r.on_hand, r.uom)}</span> },
            { key: "reorder_level", label: "Reorder level", className: "text-right", render: (r) => (r.reorder_level ? qty(r.reorder_level, r.uom) : "—") },
            { key: "awaiting_inspection", label: "Awaiting inspection", className: "text-right", render: (r) => (r.awaiting_inspection ? qty(r.awaiting_inspection, r.uom) : "—") },
            { key: "batches", label: "Batches", className: "text-right" },
            { key: "below_reorder", label: "", render: (r) => (r.below_reorder ? <Badge tone="warn">Reorder</Badge> : null) },
          ]}
        />
      </Card>
    </div>
  );
}

type Detail = { material: Material; on_hand: number; below_reorder: boolean; batches: Batch[]; moves: Move[]; issues: Issue[] };
export function MaterialDetail() {
  const { code = "" } = useParams();
  const { can } = useSession();
  const [d, setD] = useState<Detail>();
  const [adjust, setAdjust] = useState<Batch>();
  const [issue, setIssue] = useState(false);
  const [v, setV] = useState({ counted: "", note: "" });
  const load = useAction();
  const act = useAction();
  const refresh = useCallback(() => load.run(async () => setD(await api<Detail>("materials.get", { code }))), [code]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);
  if (!d) return <ErrorText>{load.error}</ErrorText>;
  const m = d.material;
  const inStock = d.batches.filter((b) => b.balance > 0);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Link to="/stock" className="text-sm text-muted-foreground hover:underline">Stock</Link>
        <span className="text-muted-foreground">/</span>
        <h1 className="text-xl font-semibold">{m.code}</h1>
        <span className="text-sm text-muted-foreground">{m.description}</span>
        {!m.active && <Badge>Inactive</Badge>}
        {d.below_reorder && <Badge tone="warn">At or below reorder level</Badge>}
        <span className="flex-1" />
        {can("stores.edit") && m.active && <Button size="sm" onClick={() => setIssue(true)}>Issue</Button>}
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="On hand" value={qty(d.on_hand, m.uom)} />
        <Stat label="Reorder level" value={m.reorder_level ? qty(m.reorder_level, m.uom) : "—"} />
        <Stat label="Category" value={catLabel(m.category)} />
        <Stat label="Grade" value={m.grade_code || "—"} />
      </div>
      <Card title="Batches in stock">
        <BatchTable rows={inStock} showGrn showBalance onRow={can("stores.approve") ? (b) => (setV({ counted: String(b.balance), note: "" }), setAdjust(b)) : undefined} />
        {can("stores.approve") && inStock.length > 0 && <p className="mt-2 text-xs text-muted-foreground">Click a batch to enter a physical stock count.</p>}
      </Card>
      <Card title="All batches">
        <BatchTable rows={d.batches} showGrn showBalance onRow={can("stores.approve") ? (b) => b.inspection !== "pending" && (setV({ counted: String(b.balance), note: "" }), setAdjust(b)) : undefined} />
      </Card>
      <Card title="Stock ledger (latest 300)">
        <MoveTable rows={d.moves} />
      </Card>
      <IssueForm open={issue} material={m.code} onClose={() => setIssue(false)} onSaved={() => { setIssue(false); void refresh(); }} />
      <Modal
        open={!!adjust}
        onClose={() => setAdjust(undefined)}
        title={`Stock count: ${adjust?.batch_id ?? ""}`}
        footer={
          <>
            <Button tone="outline" onClick={() => setAdjust(undefined)}>Cancel</Button>
            <Button
              disabled={act.busy}
              onClick={() =>
                void act.run(async () => {
                  const r = await api<{ diff: number }>("stock.adjust", { batch_id: adjust!.batch_id, ...v });
                  toast.success(r.diff ? `Stock corrected by ${r.diff}` : "Count matches; nothing changed");
                  setAdjust(undefined);
                  await refresh();
                })
              }
            >
              Save count
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm">System stock: <span className="font-medium">{qty(adjust?.balance, adjust?.uom)}</span>. The difference is written to the ledger as a stock count.</p>
          <Field label={`Physical count (${adjust?.uom ?? ""})`}><Input inputMode="decimal" value={v.counted} onChange={(e) => setV({ ...v, counted: e.target.value })} /></Field>
          <Field label="Reason"><Textarea value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} /></Field>
          <ErrorText>{act.error}</ErrorText>
        </div>
      </Modal>
    </div>
  );
}

function MoveTable({ rows }: { rows: Move[] }) {
  return (
    <Table
      rows={rows}
      empty="No movements."
      cols={[
        { key: "at", label: "When", render: (m) => fmtDate(m.at) },
        { key: "date", label: "Production date" },
        { key: "kind", label: "Movement", render: (m) => KIND_LABEL[m.kind] ?? m.kind },
        { key: "material_code", label: "Material" },
        { key: "batch_id", label: "Batch" },
        { key: "qty", label: "Qty", className: "text-right", render: (m) => <span className={m.qty < 0 ? "text-red-700" : "text-emerald-700"}>{m.qty > 0 ? "+" : ""}{qty(m.qty)}</span> },
        { key: "ref", label: "Reference" },
        { key: "note", label: "Note" },
        { key: "by", label: "By" },
      ]}
    />
  );
}

export function Ledger() {
  const [f, setF] = useState({ from: "", to: "", material: "" });
  const [res, setRes] = useState<{ from: string; to: string; rows: Move[] }>();
  const load = useAction();
  const search = useCallback(
    (x: typeof f) =>
      load.run(async () => {
        const r = await api<{ from: string; to: string; rows: Move[] }>("ledger.list", x);
        setRes(r);
        setF((y) => ({ ...y, from: r.from, to: r.to }));
      }),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );
  useEffect(() => {
    void load.run(async () => {
      const today = (await api<{ to: string }>("ledger.list", {})).to;
      await search({ from: addDays(today, -6), to: today, material: "" });
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const exportCsv = () =>
    res &&
    download(
      `stock-ledger-${res.from}-to-${res.to}.csv`,
      toCsv(res.rows, [
        { key: "at", label: "When (UTC)" },
        { key: "date", label: "Production date" },
        { key: "kind", label: "Movement", value: (r) => KIND_LABEL[r.kind] ?? r.kind },
        { key: "material_code", label: "Material" },
        { key: "batch_id", label: "Batch" },
        { key: "qty", label: "Quantity (+ in, - out)" },
        { key: "ref", label: "Reference" },
        { key: "note", label: "Note" },
        { key: "by", label: "By" },
      ]),
    );
  return (
    <Card title="Stock ledger">
      <RangeBar from={f.from} to={f.to} onChange={(from, to) => setF({ ...f, from, to })} onShow={() => void search(f)} busy={load.busy}>
        <Field label="Material"><Input value={f.material} onChange={(e) => setF({ ...f, material: e.target.value })} placeholder="RM-SCR-01" className="w-32" /></Field>
        <span className="flex-1" />
        <Button tone="outline" disabled={!res?.rows.length} onClick={exportCsv}>Export CSV</Button>
      </RangeBar>
      <ErrorText>{load.error}</ErrorText>
      <p className="mb-2 text-xs text-muted-foreground">Every movement in and out of stock. Receipts enter only after incoming inspection, for the accepted quantity.</p>
      <MoveTable rows={res?.rows ?? []} />
    </Card>
  );
}
