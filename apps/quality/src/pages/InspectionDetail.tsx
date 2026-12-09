import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, fmtDate, Table, useAction } from "@/kit/ui";
import { NDT_LABEL, STAGE_LABEL, type NdtMethod } from "@/lib/model";
import { dispBadge, sourceText, Stat, statusBadge } from "./Common";
import { InspectionForm, NoteModal } from "./Forms";
import type { Inspection, LinkState } from "./types";

type Got = { inspection: Inspection; fg: { eligible: boolean; dispatch: LinkState | null; taken: number | null }; releaseBlock: string | null };

export function InspectionDetail() {
  const { inspectionId = "" } = useParams();
  const { can } = useSession();
  const nav = useNavigate();
  const [g, setG] = useState<Got>();
  const [modal, setModal] = useState<"edit" | "release" | "reopen" | "remove" | null>(null);
  const load = useAction();
  const refresh = useCallback(() => load.run(async () => setG(await api<Got>("inspections.get", { inspection_id: inspectionId }))), [inspectionId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);
  if (!g) return load.error ? <div className="space-y-3"><Link to="/" className="text-sm text-muted-foreground hover:underline">← Today</Link><ErrorText>{load.error}</ErrorText></div> : <p className="text-sm text-muted-foreground">Loading…</p>;
  const i = g.inspection;
  const isOpen = i.status === "open";
  const done = async () => {
    setModal(null);
    await refresh();
  };
  const takenText = !g.fg.eligible ? "—" : !g.fg.dispatch?.connected ? "unknown (Dispatch not connected)" : g.fg.taken === null ? "unknown (Dispatch couldn't be reached)" : g.fg.taken.toLocaleString();
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link to={`/?date=${i.date}`} className="text-sm text-muted-foreground hover:underline">← {i.date}</Link>
        <h1 className="text-xl font-semibold">{i.inspection_id}</h1>
        {dispBadge(i.disposition)}
        {statusBadge(i.status)}
        <span className="text-sm text-muted-foreground">Lot {i.lot_id} · {i.part_no || "—"} · {STAGE_LABEL[i.stage]}</span>
        {!i.from_link && <Badge tone="warn">Typed lot</Badge>}
        <span className="flex-1" />
        {isOpen && can("quality.edit") && <Button size="sm" tone="outline" onClick={() => setModal("edit")}>Edit</Button>}
        {isOpen && can("quality.approve") && <Button size="sm" tone="ghost" onClick={() => setModal("remove")}>Delete</Button>}
        {isOpen && can("quality.approve") && <Button size="sm" disabled={!!g.releaseBlock} title={g.releaseBlock ?? undefined} onClick={() => setModal("release")}>Release</Button>}
        {!isOpen && can("quality.approve") && <Button size="sm" tone="outline" onClick={() => setModal("reopen")}>Reopen</Button>}
      </div>
      {isOpen && g.releaseBlock && can("quality.approve") && <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">{g.releaseBlock}</p>}
      {isOpen && <p className="rounded-md bg-muted px-3 py-2 text-sm">Not released yet: its accepted pieces don't count until a manager releases it.</p>}
      {!isOpen && (
        <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          Released by {i.released_by || "—"} on {i.released_date}{i.released_at ? ` (${fmtDate(i.released_at)})` : ""}{i.release_note ? `: ${i.release_note}` : ""}.
          {i.disposition === "hold" && " The disposition is hold, so its accepted pieces don't count."}
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Stat label="Inspected" value={i.pieces_inspected} hint={`Pieces the lot had: ${sourceText(i.source_pieces, i.source_from)}`} />
        <Stat label="Accepted" value={i.accepted} tone="text-emerald-700" />
        <Stat label="Rejected" value={i.rejected} tone={i.rejected ? "text-red-700" : ""} />
        <Stat label="Rework" value={i.rework} tone={i.rework ? "text-amber-700" : ""} hint="Comes back to be inspected again." />
        <Stat label="Moved to finished goods" value={takenText} hint={g.fg.eligible ? undefined : "Only released accepted pieces of the FG stages go to finished goods."} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Defects">
          <Table rows={i.defects} rowKey="code" empty="No defects recorded." cols={[{ key: "code", label: "Defect", render: (r) => <span className="font-medium">{r.code}</span> }, { key: "count", label: "Pieces", className: "text-right" }]} />
        </Card>
        <Card title="Tests">
          <Table
            rows={i.ndt.map((t, k) => ({ ...t, k }))}
            rowKey="k"
            empty="No tests recorded."
            cols={[
              { key: "method", label: "Test", render: (r) => NDT_LABEL[r.method as NdtMethod] ?? r.method },
              { key: "result", label: "Result", render: (r) => <Badge tone={r.result === "pass" ? "good" : r.result === "fail" ? "bad" : "muted"}>{r.result}</Badge> },
              { key: "value", label: "Reading" },
              { key: "report_no", label: "Report no." },
            ]}
          />
        </Card>
      </div>
      <Card title="Record">
        <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
          <dt className="text-muted-foreground">Inspector</dt><dd>{i.inspector || "—"}</dd>
          <dt className="text-muted-foreground">Recorded by</dt><dd>{i.created_by_name || "—"}{i.created_at ? ` · ${fmtDate(i.created_at)}` : ""}</dd>
          <dt className="text-muted-foreground">Last changed by</dt><dd>{i.updated_by || "—"}{i.updated_at ? ` · ${fmtDate(i.updated_at)}` : ""}</dd>
          <dt className="text-muted-foreground">Notes</dt><dd>{i.notes || "—"}</dd>
        </dl>
      </Card>

      <InspectionForm open={modal === "edit"} onClose={() => setModal(null)} onSaved={() => void done()} date={i.date} inspection={i} />
      <NoteModal open={modal === "release"} required={false} title={`Release ${i.inspection_id}`} label="Note (optional)" action="Release" onClose={() => setModal(null)} onDone={async (note) => { await api("inspections.release", { inspection_id: i.inspection_id, note }); toast.success("Released"); await done(); }}>
        <p className="text-sm">Approve the disposition <span className="font-medium">{i.disposition}</span>: {i.accepted} accepted, {i.rejected} rejected, {i.rework} rework.</p>
      </NoteModal>
      <NoteModal open={modal === "reopen"} title={`Reopen ${i.inspection_id}`} label="Why is it being reopened?" action="Reopen" onClose={() => setModal(null)} onDone={async (note) => { await api("inspections.reopen", { inspection_id: i.inspection_id, note }); toast.success("Reopened"); await done(); }}>
        <p className="text-sm">Its pieces stop counting as accepted until it is released again.</p>
      </NoteModal>
      <NoteModal danger open={modal === "remove"} title={`Delete ${i.inspection_id}`} label="Why is it being deleted?" action="Delete" onClose={() => setModal(null)} onDone={async (note) => { await api("inspections.remove", { inspection_id: i.inspection_id, note }); toast.success("Deleted"); nav(`/?date=${i.date}`); }}>
        <p className="text-sm">The audit log keeps a record.</p>
      </NoteModal>
    </div>
  );
}
