import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, fmtDate, Table, useAction } from "@/kit/ui";
import { fmtLocal, needBadge, processLabel, Stat, statusBadge, usePlant } from "./Common";
import { BatchForm, CompleteForm, ReasonModal } from "./Forms";
import type { Batch, LotLine } from "./types";

export function BatchDetail() {
  const { batchId = "" } = useParams();
  const { can } = useSession();
  const { tz } = usePlant();
  const nav = useNavigate();
  const [b, setB] = useState<Batch>();
  const [modal, setModal] = useState<"edit" | "complete" | "reopen" | "remove" | null>(null);
  const load = useAction();
  const refresh = useCallback(() => load.run(async () => setB((await api<{ batch: Batch }>("batches.get", { batch_id: batchId })).batch)), [batchId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);
  if (!b) return load.error ? <div className="space-y-3"><Link to="/" className="text-sm text-muted-foreground hover:underline">← Today</Link><ErrorText>{load.error}</ErrorText></div> : <p className="text-sm text-muted-foreground">Loading…</p>;
  const loaded = b.status === "loaded";
  const done = async () => {
    setModal(null);
    await refresh();
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link to={`/?date=${b.date}`} className="text-sm text-muted-foreground hover:underline">← {b.date}</Link>
        <h1 className="text-xl font-semibold">{b.batch_id}</h1>
        {statusBadge(b.status)}
        <span className="text-sm text-muted-foreground">{b.furnace} · {b.cycle}</span>
        <span className="flex-1" />
        {loaded && can("treatment.edit") && <Button size="sm" tone="outline" onClick={() => setModal("edit")}>Edit</Button>}
        {loaded && can("treatment.approve") && <Button size="sm" tone="ghost" onClick={() => setModal("remove")}>Delete</Button>}
        {loaded && can("treatment.edit") && <Button size="sm" onClick={() => setModal("complete")}>Complete</Button>}
        {!loaded && can("treatment.approve") && <Button size="sm" tone="outline" onClick={() => setModal("reopen")}>Reopen</Button>}
      </div>
      {b.status === "failed" && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">Failed{b.result_note ? `: ${b.result_note}` : ""}. Its pieces are free again for another batch.</p>}
      {b.status === "done" && <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Done on {b.done_date} by {b.completed_by || "—"}{b.completed_at ? ` (${fmtDate(b.completed_at)})` : ""}{b.result_note ? `: ${b.result_note}` : ""}.</p>}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Pieces loaded" value={b.pieces} />
        <Stat label="Heat-treated pieces" value={b.treated_pieces} tone="text-emerald-700" hint={loaded ? "Counted when the batch is done." : undefined} />
        <Stat label="Weight" value={b.weight_kg === null ? "—" : `${b.weight_kg.toLocaleString()} kg`} />
        <Stat label="Lots" value={b.lots.length} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Cycle (set when loaded)">
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <dt className="text-muted-foreground">Recipe</dt><dd>{b.cycle}</dd>
            <dt className="text-muted-foreground">Process</dt><dd>{processLabel(b.process)}</dd>
            <dt className="text-muted-foreground">Temperature</dt><dd>{b.set_temp_c ?? "—"} °C</dd>
            <dt className="text-muted-foreground">Soak</dt><dd>{b.soak_min ?? "—"} min</dd>
            <dt className="text-muted-foreground">Cooling</dt><dd>{b.cooling || "—"}</dd>
          </dl>
        </Card>
        <Card title="What actually happened">
          {loaded ? (
            <p className="text-sm text-muted-foreground">Recorded when the batch is completed.</p>
          ) : (
            <dl className="grid grid-cols-2 gap-2 text-sm">
              <dt className="text-muted-foreground">Actual temperature</dt>
              <dd>{b.actual_temp_c ?? "—"} °C {b.temp_deviation ? <Badge tone={Math.abs(b.temp_deviation) > 20 ? "warn" : "muted"}>{b.temp_deviation > 0 ? "+" : ""}{b.temp_deviation} °C</Badge> : null}</dd>
              <dt className="text-muted-foreground">Actual soak</dt><dd>{b.actual_soak_min ?? "—"} min</dd>
              <dt className="text-muted-foreground">Cooling done</dt><dd>{b.cooling_actual || "—"}</dd>
              <dt className="text-muted-foreground">Start – end (plant time)</dt><dd>{fmtLocal(b.start_at, tz) || "—"} – {fmtLocal(b.end_at, tz) || "—"}</dd>
              <dt className="text-muted-foreground">Operator</dt><dd>{b.operator || "—"}</dd>
            </dl>
          )}
        </Card>
      </div>

      <Card title="Casting lots in this batch">
        <Table
          rows={b.lots}
          rowKey="lot_id"
          cols={[
            { key: "lot_id", label: "Lot", render: (r: LotLine) => <span className="font-medium">{r.lot_id} {!r.from_link && <Badge tone="warn">Typed</Badge>}</span> },
            { key: "part_no", label: "Part", render: (r: LotLine) => <span>{r.part_no || "—"} {needBadge(r.need)}</span> },
            { key: "pieces", label: "Pieces", className: "text-right" },
            { key: "weight_kg", label: "kg", className: "text-right", render: (r: LotLine) => (r.weight_kg ?? "—") },
            { key: "source", label: "Pieces the lot had when loaded", render: (r: LotLine) => (r.source_pieces === null ? <span className="text-xs text-muted-foreground">not known (typed lot)</span> : `${r.source_pieces} ${r.source_stage === "fettling" ? "cleaned" : "recovered"}`) },
          ]}
        />
        {b.notes && <p className="mt-2 text-sm text-muted-foreground">Note: {b.notes}</p>}
      </Card>

      <BatchForm open={modal === "edit"} onClose={() => setModal(null)} onSaved={() => void done()} date={b.date} batch={b} />
      <CompleteForm open={modal === "complete"} onClose={() => setModal(null)} onSaved={() => void done()} batch={b} />
      <ReasonModal open={modal === "reopen"} title={`Reopen ${b.batch_id}`} label="Why is it being reopened?" action="Reopen" onClose={() => setModal(null)} onDone={async (note) => { await api("batches.reopen", { batch_id: b.batch_id, note }); toast.success("Reopened"); await done(); }}>
        <p className="text-sm">The batch goes back to "in furnace" and its result is cleared.</p>
      </ReasonModal>
      <ReasonModal danger open={modal === "remove"} title={`Delete ${b.batch_id}`} label="Why is it being deleted?" action="Delete" onClose={() => setModal(null)} onDone={async (note) => { await api("batches.remove", { batch_id: b.batch_id, note }); toast.success("Deleted"); nav(`/?date=${b.date}`); }}>
        <p className="text-sm">Its pieces become free for other batches. The audit log keeps a record.</p>
      </ReasonModal>
    </div>
  );
}
