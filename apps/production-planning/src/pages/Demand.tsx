import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, Field, Input, Modal, Select, Table, Textarea, useAction } from "@/kit/ui";
import type { DemandInput } from "@/lib/model";
import { fmtDay } from "./common";

export type DemandRow = { id: string; customer: string; part_no: string; qty: number; due_date: string; note: string; status: string; order_id: string | null; source: string; overdue: boolean };
type Edit = { id?: string; customer: string; part_no: string; qty: string; due_date: string; note: string };

function ImportCsv({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [csv, setCsv] = useState("");
  const [preview, setPreview] = useState<{ rows: DemandInput[]; errors: { line: number; message: string }[] }>();
  const act = useAction();
  useEffect(() => {
    if (open) {
      setCsv("");
      setPreview(undefined);
    }
  }, [open]);
  const check = () => void act.run(async () => setPreview(await api("demand.import", { csv, dry: true })));
  return (
    <Modal
      open={open}
      wide
      title="Import demand from CSV"
      onClose={onClose}
      footer={
        <>
          <Button tone="outline" onClick={onClose}>Cancel</Button>
          {!preview ? (
            <Button disabled={act.busy || !csv.trim()} onClick={check}>Check</Button>
          ) : (
            <Button
              disabled={act.busy || !preview.rows.length}
              onClick={() =>
                void act.run(async () => {
                  const r = await api<{ added: number; skipped: number }>("demand.import", { csv, skipErrors: true });
                  toast.success(`${r.added} demand line(s) imported${r.skipped ? `, ${r.skipped} skipped` : ""}`);
                  onDone();
                })
              }
            >
              Import {preview.rows.length} row(s){preview.errors.length ? `, skip ${preview.errors.length}` : ""}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">
          The first row names the columns: <code>customer</code>, <code>part_no</code>, <code>qty</code> (pieces), <code>due_date</code> and optionally <code>note</code>. Dates as YYYY-MM-DD or DD-MM-YYYY. Comma, semicolon or tab separated.
        </p>
        <input
          type="file"
          accept=".csv,.txt,text/csv"
          className="text-sm"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            if (f.size > 1_000_000) return act.setError("The file is too big (1 MB at most).");
            void f.text().then((t) => {
              setCsv(t);
              setPreview(undefined);
            });
          }}
        />
        <Textarea className="min-h-[140px] font-mono text-xs" value={csv} placeholder={"customer,part_no,qty,due_date\nSample Customer A,PN-100,500,2027-01-15"} onChange={(e) => { setCsv(e.target.value); setPreview(undefined); }} />
        <ErrorText>{act.error}</ErrorText>
        {preview && (
          <>
            {preview.errors.length > 0 && (
              <div className="rounded-md bg-amber-50 p-3 text-xs text-amber-800">
                {preview.errors.slice(0, 20).map((e) => <p key={e.line}>Line {e.line}: {e.message}</p>)}
                {preview.errors.length > 20 && <p>…and {preview.errors.length - 20} more.</p>}
              </div>
            )}
            <Table
              rows={preview.rows.slice(0, 50).map((r, i) => ({ ...r, id: i }))}
              empty="No good rows."
              cols={[
                { key: "customer", label: "Customer" },
                { key: "part_no", label: "Part" },
                { key: "qty", label: "Pieces", className: "text-right", render: (r) => r.qty.toLocaleString() },
                { key: "due_date", label: "Due" },
                { key: "note", label: "Note" },
              ]}
            />
            {preview.rows.length > 50 && <p className="text-xs text-muted-foreground">Showing 50 of {preview.rows.length}.</p>}
          </>
        )}
      </div>
    </Modal>
  );
}

type SalesLine = { id:string; order_id:string; line:number; customer:string; part_no:string; qty:number; due_date:string; priority:string; note:string; state:"ready"|"imported"|"review"; reason:string };
type SalesPreview = { lines:SalesLine[]; prior:{id:string;status:string;note:string;reason:string}[] };
function ImportSales({ open, onClose, onDone }: {open:boolean;onClose:()=>void;onDone:()=>void}) {
  const [data,setData]=useState<SalesPreview>(); const [selected,setSelected]=useState<string[]>([]); const act=useAction();
  const refresh=()=>void act.run(async()=>{
    const r=await api<SalesPreview>("demand.sales_preview");
    setData(r);setSelected(r.lines.filter(l=>l.state==="ready").slice(0,200).map(l=>l.id));
  });
  useEffect(()=>{if(open){setData(undefined);setSelected([]);refresh();}},[open]);
  return <Modal open={open} wide title="Bring in approved sales orders" onClose={onClose}
    footer={<><Button tone="outline" onClick={onClose}>Cancel</Button>
      <Button disabled={act.busy||!selected.length} onClick={()=>void act.run(async()=>{
        const r=await api<{added:number;skipped:number}>("demand.sales_import",{ids:selected});
        toast.success(`${r.added} demand line(s) added. ${r.skipped} skipped.`);onDone();
      })}>Import {selected.length} selected</Button></>}>
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">Customer, part, outstanding quantity and due date come from approved sales order lines. Existing demand is never overwritten. Review any changed or potentially duplicated line before planning.</p>
      <ErrorText>{act.error}</ErrorText>
      {act.busy&&!data&&<p className="text-sm">Checking current order and dispatch balances…</p>}
      {data&&<><div className="flex flex-wrap gap-2 items-center"><Badge>{data.lines.filter(l=>l.state==="ready").length} ready</Badge><Badge>{data.lines.filter(l=>l.state==="imported").length} already imported</Badge><Badge tone="warn">{data.lines.filter(l=>l.state==="review").length+data.prior.length} need review</Badge><Button size="sm" tone="outline" disabled={act.busy} onClick={refresh}>Refresh</Button></div>
      <Table rows={data.lines} empty="No outstanding approved order lines." cols={[
        {key:"select",label:"Import",render:l=><input type="checkbox" aria-label={`Import ${l.order_id} line ${l.line}`} disabled={l.state!=="ready"||act.busy} checked={selected.includes(l.id)} onChange={e=>setSelected(x=>e.target.checked?[...x,l.id].slice(0,200):x.filter(id=>id!==l.id))}/>},
        {key:"order",label:"Sales order",render:l=><span className="font-medium">{l.order_id} / {l.line}</span>},
        {key:"customer",label:"Customer"}, {key:"part_no",label:"Part"}, {key:"qty",label:"Outstanding pcs"}, {key:"due_date",label:"Due"},
        {key:"state",label:"Status",render:l=><div className="text-xs"><Badge tone={l.state==="review"?"warn":undefined}>{l.state==="ready"?"Ready":l.state==="review"?"Review":"Imported"}</Badge>{l.reason&&<p className="mt-1">{l.reason}</p>}</div>}
      ]}/>
      {data.prior.length>0&&<div className="rounded border p-3"><p className="font-medium text-sm">Previously imported lines to review</p>{data.prior.slice(0,50).map(l=><p key={l.id} className="text-xs mt-2">{l.note||l.id}: {l.reason}</p>)}</div>}</>}
    </div>
  </Modal>
}

/** Customer demand from approved sales, manual entry or CSV. */
export function Demand({ onMakeOrder }: { onMakeOrder: (d: DemandRow) => void }) {
  const { can } = useSession();
  const [rows, setRows] = useState<DemandRow[]>([]);
  const [status, setStatus] = useState("open");
  const [edit, setEdit] = useState<Edit>();
  const [importing, setImporting] = useState(false);
  const [params,setParams]=useSearchParams();
  const [salesImport, setSalesImport] = useState(params.get("sales")==="1" && can("demand.edit"));
  const closeSales=()=>{setSalesImport(false);if(params.has("sales")){const next=new URLSearchParams(params);next.delete("sales");setParams(next,{replace:true});}};
  const [cancelling, setCancelling] = useState<DemandRow>();
  const [why, setWhy] = useState("");
  const load = useAction();
  const act = useAction();
  const refresh = useCallback(() => load.run(async () => setRows((await api<{ demand: DemandRow[] }>("demand.list", { status })).demand)), [status]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);
  const editable = can("demand.edit");

  return (
    <Card
      title="Customer demand"
      actions={
        editable && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => setSalesImport(true)}>Import approved sales</Button>
            <Button size="sm" tone="outline" onClick={() => setImporting(true)}>Import CSV</Button>
            <Button size="sm" onClick={() => setEdit({ customer: "", part_no: "", qty: "", due_date: "", note: "" })}>Add demand</Button>
          </div>
        )
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-44">
          <option value="open">Waiting for an order</option>
          <option value="ordered">Ordered</option>
          <option value="cancelled">Cancelled</option>
          <option value="all">All</option>
        </Select>
        <span className="text-xs text-muted-foreground">Use approved sales lines first. Manual entry and CSV are available for independent requirements.</span>
      </div>
      <ErrorText>{load.error}</ErrorText>
      <ErrorText>{act.error}</ErrorText>
      <Table
        rows={rows}
        empty={status === "open" ? "No demand waiting for an order." : "Nothing here."}
        cols={[
          { key: "customer", label: "Customer", render: (r) => <span className="font-medium">{r.customer}</span> },
          { key: "part_no", label: "Part" },
          { key: "qty", label: "Pieces", className: "text-right", render: (r) => r.qty.toLocaleString() },
          { key: "due_date", label: "Due", className: "whitespace-nowrap", render: (r) => <span className={r.overdue ? "font-medium text-red-700" : ""}>{fmtDay(r.due_date)}{r.overdue && <> <Badge tone="bad">Overdue</Badge></>}</span> },
          { key: "note", label: "Note", render: (r) => <span className="text-xs">{r.note}</span> },
          { key: "source", label: "From", render: (r) => <Badge>{r.source === "sales" ? "Sales order" : r.source === "csv" ? "CSV" : "Manual"}</Badge> },
          {
            key: "act",
            label: "",
            className: "text-right whitespace-nowrap",
            render: (r) =>
              r.status === "ordered" && r.order_id ? (
                <Link className="text-sm underline" to={`/orders/${encodeURIComponent(r.order_id)}`}>{r.order_id}</Link>
              ) : r.status === "open" ? (
                <span className="inline-flex gap-1">
                  {can("orders.edit") && <Button size="sm" onClick={() => onMakeOrder(r)}>Make order</Button>}
                  {editable && <Button size="sm" tone="ghost" onClick={() => setEdit({ id: r.id, customer: r.customer, part_no: r.part_no, qty: String(r.qty), due_date: r.due_date, note: r.note })}>Edit</Button>}
                  {editable && <Button size="sm" tone="ghost" onClick={() => { setCancelling(r); setWhy(""); }}>Cancel</Button>}
                </span>
              ) : null,
          },
        ]}
      />

      <Modal
        open={!!edit}
        title={edit?.id ? "Edit demand" : "Add demand"}
        onClose={() => setEdit(undefined)}
        footer={
          <Button
            disabled={act.busy}
            onClick={() =>
              void act.run(async () => {
                await api(edit!.id ? "demand.update" : "demand.create", { ...edit });
                setEdit(undefined);
                toast.success("Saved");
                await refresh();
              })
            }
          >
            Save
          </Button>
        }
      >
        {edit && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Customer" className="sm:col-span-2"><Input value={edit.customer} onChange={(e) => setEdit({ ...edit, customer: e.target.value })} /></Field>
            <Field label="Part number"><Input value={edit.part_no} onChange={(e) => setEdit({ ...edit, part_no: e.target.value })} /></Field>
            <Field label="Quantity (pieces)"><Input inputMode="numeric" value={edit.qty} onChange={(e) => setEdit({ ...edit, qty: e.target.value })} /></Field>
            <Field label="Due date"><Input type="date" value={edit.due_date} onChange={(e) => setEdit({ ...edit, due_date: e.target.value })} /></Field>
            <Field label="Note (e.g. customer PO)"><Input value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} /></Field>
            <div className="sm:col-span-2"><ErrorText>{act.error}</ErrorText></div>
          </div>
        )}
      </Modal>

      <Modal
        open={!!cancelling}
        title="Cancel demand"
        onClose={() => setCancelling(undefined)}
        footer={<Button tone="danger" disabled={act.busy || !why.trim()} onClick={() => void act.run(async () => { await api("demand.cancel", { id: cancelling!.id, note: why }); setCancelling(undefined); await refresh(); })}>Cancel demand</Button>}
      >
        <p className="mb-3 text-sm">{cancelling?.customer} · {cancelling?.part_no} · {cancelling?.qty.toLocaleString()} pcs</p>
        <Field label="Reason"><Input value={why} onChange={(e) => setWhy(e.target.value)} autoFocus /></Field>
      </Modal>

      <ImportSales open={salesImport} onClose={closeSales} onDone={() => { closeSales(); void refresh(); }} />
      <ImportCsv open={importing} onClose={() => setImporting(false)} onDone={() => { setImporting(false); void refresh(); }} />
    </Card>
  );
}
