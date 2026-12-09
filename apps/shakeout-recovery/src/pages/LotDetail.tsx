import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, Table, useAction } from "@/kit/ui";
import { fmtLocal, pctText, statusBadge, usePlant } from "./Common";
import { LotEditForm } from "./Forms";
import type { Lot } from "./types";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3 border-b py-1.5 text-sm last:border-0">
      <span className="w-48 shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0">{children}</span>
    </div>
  );
}

export function LotDetail() {
  const { lotId = "" } = useParams();
  const { can } = useSession();
  const { tz } = usePlant();
  const nav = useNavigate();
  const [lot, setLot] = useState<Lot>();
  const [edit, setEdit] = useState(false);
  const load = useAction();
  const act = useAction();
  const refresh = useCallback(() => load.run(async () => setLot((await api<{ lot: Lot }>("lots.get", { lot_id: lotId })).lot)), [lotId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);

  const run = (action: string, ask: string | null, done: string, needNote = false) => {
    if (!lot) return;
    let note = "";
    if (needNote) {
      note = prompt(ask ?? "Why?") ?? "";
      if (!note.trim()) return;
    } else if (ask && !confirm(ask)) return;
    void act.run(async () => {
      await api(action, { id: lot.id, note });
      toast.success(done);
      if (action === "lots.remove") nav("/lots");
      else await refresh();
    });
  };

  if (!lot) return <div className="space-y-2"><ErrorText>{load.error}</ErrorText>{!load.error && <p className="text-sm text-muted-foreground">Loading…</p>}</div>;
  const open = lot.status === "open";
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Link to="/lots" className="text-sm text-muted-foreground hover:underline">Casting lots</Link>
        <span className="text-muted-foreground">/</span>
        <h1 className="text-xl font-semibold">{lot.lot_id}</h1>
        {statusBadge(lot)}
        {lot.typed && <Badge tone="warn">Typed</Badge>}
        {lot.low && <Badge tone="warn">Under {pctText(lot.recovery_pct)} recovery</Badge>}
        <span className="flex-1" />
        {open && can("lots.edit") && <Button size="sm" onClick={() => setEdit(true)}>Correct counts</Button>}
        {open && can("lots.approve") && <Button size="sm" tone="outline" disabled={act.busy} onClick={() => run("lots.close", `Close ${lot.lot_id}? Its counts become final.`, "Lot closed")}>Close lot</Button>}
        {!open && can("lots.approve") && <Button size="sm" tone="outline" disabled={act.busy} onClick={() => run("lots.reopen", "Why reopen this lot?", "Lot reopened", true)}>Reopen</Button>}
        {open && can("lots.approve") && <Button size="sm" tone="danger" disabled={act.busy} onClick={() => run("lots.remove", "Later stages may already use this lot. Why delete it?", "Lot deleted", true)}>Delete</Button>}
      </div>
      <ErrorText>{act.error}</ErrorText>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Where it came from">
          <Row label="Part">{lot.part_no}</Row>
          <Row label="Pour record">{lot.pour_id}{lot.pour_date ? ` · poured ${lot.pour_date}` : ""}</Row>
          <Row label="Heat">{lot.heat_no}</Row>
          <Row label="Pattern">{lot.pattern_code} {lot.pair_group_id && <Badge tone="info">Pair {lot.pair_group_id}</Badge>}</Row>
          <Row label="Moulds poured">{lot.mould_count ?? "—"}{lot.cavities ? ` × ${lot.cavities} cavities` : ""}</Row>
          <Row label="Source">{lot.typed ? "Typed (not from Pouring)" : "Pouring"}</Row>
          <Row label="Shakeout">{lot.date}{lot.shakeout_at ? ` · ${fmtLocal(lot.shakeout_at, tz)}` : ""}{lot.operator ? ` · ${lot.operator}` : ""}</Row>
        </Card>
        <Card title="Counts">
          <Row label="Estimated pieces">{lot.estimated_pieces.toLocaleString()} <span className="text-xs text-muted-foreground">(estimate)</span></Row>
          <Row label="Recovered pieces"><span className="font-semibold">{lot.recovered_pieces.toLocaleString()}</span></Row>
          <Row label="Rejected pieces">{lot.rejected_pieces.toLocaleString()}</Row>
          <Row label="Not found">{lot.unaccounted.toLocaleString()}</Row>
          <Row label="Recovery">{pctText(lot.recovery_pct)}</Row>
          <Row label="Most the moulds can hold">{lot.cap ?? "—"}</Row>
          <Row label="Sand recovered">{lot.sand_kg === null ? "—" : `${lot.sand_kg.toLocaleString()} kg`}</Row>
          {lot.override_reason && <Row label="Allowed over the limit"><span className="text-red-700">{lot.override_reason}</span> <span className="text-xs text-muted-foreground">by {lot.override_by}</span></Row>}
          {lot.status === "closed" && <Row label="Closed">{lot.closed_by} · {fmtLocal(lot.closed_at, tz)}</Row>}
          {lot.notes && <Row label="Notes">{lot.notes}</Row>}
        </Card>
      </div>
      <Card title="Rejected pieces by reason">
        <Table rows={lot.rejects} rowKey="reason" empty="Nothing rejected at shakeout." cols={[{ key: "reason", label: "Reason" }, { key: "pieces", label: "Pieces", className: "text-right" }]} />
      </Card>
      <LotEditForm open={edit} lot={lot} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); void refresh(); }} />
    </div>
  );
}
