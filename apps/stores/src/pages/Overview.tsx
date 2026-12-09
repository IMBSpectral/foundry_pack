import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, Table, useAction } from "@/kit/ui";
import { inspBadge, qty, Stat, type Batch, type GRN, type Issue, type PO, type PR, type StockRow } from "./common";
import { IssueForm } from "./Issues";
import { PrForm } from "./Purchasing";
import { GrnForm, InspectForm } from "./Receipts";

type Data = {
  today: string;
  below: StockRow[];
  pending: Batch[];
  prs: PR[];
  pos: PO[];
  grns: GRN[];
  issues: Issue[];
  stats: { below_reorder: number; pending_inspection: number; prs_open: number; pos_draft: number; grns_today: number; issues_today: number; materials: number };
};

export function Overview() {
  const { can } = useSession();
  const nav = useNavigate();
  const [d, setD] = useState<Data>();
  const [modal, setModal] = useState<"grn" | "issue" | "pr" | null>(null);
  const [inspect, setInspect] = useState<Batch>();
  const load = useAction();
  const refresh = useCallback(() => load.run(async () => setD(await api<Data>("overview"))), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);
  const done = () => {
    setModal(null);
    setInspect(undefined);
    void refresh();
  };
  const edit = can("stores.edit");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">Today</h1>
        {d && <span className="text-sm text-muted-foreground">Production date {d.today}</span>}
        <span className="flex-1" />
        {edit && (
          <>
            <Button size="sm" tone="outline" onClick={() => setModal("pr")}>Raise request</Button>
            <Button size="sm" tone="outline" onClick={() => setModal("grn")}>Receive goods</Button>
            <Button size="sm" onClick={() => setModal("issue")}>Issue material</Button>
          </>
        )}
      </div>
      <ErrorText>{load.error}</ErrorText>
      {!d ? (
        !load.error && <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
            <Stat label="Below reorder level" value={d.stats.below_reorder} tone={d.stats.below_reorder ? "text-amber-700" : ""} hint={`of ${d.stats.materials} materials`} />
            <Stat label="Awaiting inspection" value={d.stats.pending_inspection} tone={d.stats.pending_inspection ? "text-amber-700" : ""} hint="batches not in stock yet" />
            <Stat label="Receipts today" value={d.stats.grns_today} />
            <Stat label="Issues today" value={d.stats.issues_today} />
            <Stat label="Requests to approve" value={d.stats.prs_open} />
            <Stat label="Orders to approve" value={d.stats.pos_draft} />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="At or below reorder level">
              <Table
                rows={d.below}
                rowKey="material_code"
                empty="Every material is above its reorder level."
                onRow={(r) => nav(`/materials/${encodeURIComponent(r.material_code)}`)}
                cols={[
                  { key: "material_code", label: "Material", render: (r) => <span><span className="font-medium">{r.material_code}</span><span className="block text-xs text-muted-foreground">{r.description}</span></span> },
                  { key: "on_hand", label: "On hand", className: "text-right", render: (r) => <span className={r.on_hand <= 0 ? "font-medium text-red-700" : ""}>{qty(r.on_hand, r.uom)}</span> },
                  { key: "reorder_level", label: "Reorder level", className: "text-right", render: (r) => qty(r.reorder_level, r.uom) },
                ]}
              />
            </Card>
            <Card title="Waiting for incoming inspection">
              <Table
                rows={d.pending}
                rowKey="batch_id"
                empty="Nothing waiting."
                onRow={edit ? (b) => setInspect(b) : undefined}
                cols={[
                  { key: "batch_id", label: "Batch", render: (b) => <span className="font-medium">{b.batch_id}</span> },
                  { key: "material_code", label: "Material" },
                  { key: "supplier_lot", label: "Supplier lot" },
                  { key: "received_qty", label: "Received", className: "text-right", render: (b) => qty(b.received_qty, b.uom) },
                  { key: "inspection", label: "", render: (b) => inspBadge(b.inspection) },
                ]}
              />
            </Card>
            <Card title="Issued today">
              <Table
                rows={d.issues}
                rowKey="issue_id"
                empty="Nothing issued yet today."
                cols={[
                  { key: "issue_id", label: "Issue", render: (i) => <span className="font-medium">{i.issue_id}</span> },
                  { key: "material_code", label: "Material" },
                  { key: "qty", label: "Qty", className: "text-right", render: (i) => qty(i.qty, i.uom) },
                  { key: "issued_to", label: "To" },
                  { key: "ref", label: "Reference" },
                ]}
              />
            </Card>
            <Card title="Received today">
              <Table
                rows={d.grns}
                rowKey="grn_id"
                empty="Nothing received yet today."
                onRow={(g) => nav(`/grn/${encodeURIComponent(g.grn_id)}`)}
                cols={[
                  { key: "grn_id", label: "GRN", render: (g) => <span className="font-medium">{g.grn_id}</span> },
                  { key: "po_id", label: "Order" },
                  { key: "supplier_name", label: "Supplier" },
                  { key: "vehicle", label: "Vehicle" },
                ]}
              />
            </Card>
            {(d.prs.length > 0 || d.pos.length > 0) && (
              <Card title="Waiting for approval" className="lg:col-span-2">
                <div className="flex flex-wrap gap-2 text-sm">
                  {d.prs.map((p) => (
                    <Link key={p.pr_id} to="/purchasing" className="rounded-md border px-2 py-1 hover:bg-muted">
                      {p.pr_id} · {p.material_code} {qty(p.qty)} <Badge tone="warn">Request</Badge>
                    </Link>
                  ))}
                  {d.pos.map((p) => (
                    <Link key={p.po_id} to={`/po/${encodeURIComponent(p.po_id)}`} className="rounded-md border px-2 py-1 hover:bg-muted">
                      {p.po_id} · {p.supplier_name} <Badge tone="warn">Order</Badge>
                    </Link>
                  ))}
                </div>
              </Card>
            )}
          </div>
        </>
      )}
      <GrnForm open={modal === "grn"} onClose={() => setModal(null)} onSaved={done} />
      <IssueForm open={modal === "issue"} onClose={() => setModal(null)} onSaved={done} />
      <PrForm open={modal === "pr"} onClose={() => setModal(null)} onSaved={done} />
      <InspectForm batch={inspect} onClose={() => setInspect(undefined)} onSaved={done} />
    </div>
  );
}
