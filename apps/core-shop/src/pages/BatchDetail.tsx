import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, fmtDate, Table, useAction } from "@/kit/ui";
import { boxLink, type Batch } from "./common";
import { BatchForm, ReasonModal } from "./Forms";

export function BatchDetail() {
  const { batchId = "" } = useParams();
  const nav = useNavigate();
  const { can } = useSession();
  const [d, setD] = useState<{ batch: Batch; available: number }>();
  const [modal, setModal] = useState<"edit" | "delete" | null>(null);
  const load = useAction();
  const refresh = useCallback(() => load.run(async () => setD(await api("batches.get", { batch_id: batchId }))), [batchId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);
  const b = d?.batch;
  const row = (label: string, value: ReactNode) => (
    <div className="flex justify-between gap-4 border-b py-1.5 text-sm last:border-0">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right">{value}</span>
    </div>
  );
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Button size="sm" tone="ghost" onClick={() => nav(-1)}>←</Button>
        <h1 className="flex-1 text-xl font-semibold">Core batch {batchId}</h1>
        {b && can("cores.edit") && <Button size="sm" onClick={() => setModal("edit")}>Edit</Button>}
      </div>
      <ErrorText>{load.error}</ErrorText>
      {b && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Batch">
            {row("Production date", <Link className="hover:underline" to={`/?date=${b.date}`}>{b.date}</Link>)}
            {row("Shift", b.shift || "—")}
            {row("Core box", <Link className="hover:underline" to={boxLink(b.core_box)}>{b.core_box}</Link>)}
            {row("Part", b.part_no)}
            {row("Sand mix / batch", b.sand_ref || "—")}
            {row("Operator", b.operator || "—")}
            {row("Core shooter / machine", b.machine || "—")}
            {row("Curing time", b.curing_min === null ? "—" : `${b.curing_min} min`)}
            {row("Notes", b.notes || "—")}
            {row("Last saved", `${b.by} · ${fmtDate(b.updated_at)}`)}
          </Card>
          <Card title="Cores">
            {row("Made", b.made.toLocaleString())}
            {row("OK", <span className="text-emerald-700">{b.ok.toLocaleString()}</span>)}
            {row("Rejected", <span className={b.rejected ? "text-red-700" : ""}>{b.rejected.toLocaleString()}</span>)}
            {row("Not yet inspected", b.awaiting ? <Badge tone="warn">{b.awaiting}</Badge> : "0")}
            {row(`${b.part_no} cores of ${b.core_box} in stock now`, d!.available.toLocaleString())}
            {b.rejects.length > 0 && (
              <div className="mt-3">
                <Table rows={b.rejects} rowKey="reason" cols={[{ key: "reason", label: "Reject reason" }, { key: "qty", label: "Cores", className: "text-right" }]} />
              </div>
            )}
          </Card>
        </div>
      )}
      {b && (
        <>
          <BatchForm open={modal === "edit"} onClose={() => setModal(null)} onSaved={() => { setModal(null); void refresh(); }} onDelete={can("cores.approve") ? () => setModal("delete") : undefined} date={b.date} batch={b} />
          <ReasonModal
            open={modal === "delete"}
            title={`Delete ${b.batch_id}`}
            label="Why is it deleted?"
            action="Delete"
            onClose={() => setModal(null)}
            onDone={async (note) => {
              await api("batches.remove", { id: b.id, note });
              toast.success("Deleted");
              nav("/batches");
            }}
          />
        </>
      )}
    </div>
  );
}
