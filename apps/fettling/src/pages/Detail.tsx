import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, Table, useAction } from "@/kit/ui";
import { fmtLocal, lotLink, recLink, RecTable, usePlant } from "./Common";
import { RecordForm } from "./Forms";
import type { LotInfo, Rec } from "./types";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3 border-b py-1.5 text-sm last:border-0">
      <span className="w-44 shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0">{children}</span>
    </div>
  );
}

export function RecordDetail() {
  const { recordId = "" } = useParams();
  const { can } = useSession();
  const { tz } = usePlant();
  const nav = useNavigate();
  const [rec, setRec] = useState<Rec>();
  const [today, setToday] = useState("");
  const [edit, setEdit] = useState(false);
  const load = useAction();
  const act = useAction();
  const refresh = useCallback(
    () =>
      load.run(async () => {
        setRec((await api<{ record: Rec }>("records.get", { record_id: recordId })).record);
        setToday((await api<{ today: string }>("options")).today);
      }),
    [recordId], // eslint-disable-line react-hooks/exhaustive-deps
  );
  useEffect(() => void refresh(), [refresh]);
  if (!rec) return <div className="space-y-2"><ErrorText>{load.error}</ErrorText>{!load.error && <p className="text-sm text-muted-foreground">Loading…</p>}</div>;
  const changeable = can("fettling.edit") && (rec.date === today || can("fettling.approve"));
  const remove = () => {
    const note = prompt(`Why delete ${rec.record_id}? Its pieces go back to the lot.`) ?? "";
    if (!note.trim()) return;
    void act.run(async () => {
      await api("records.remove", { id: rec.id, note });
      toast.success("Record deleted");
      nav("/records");
    });
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Link to="/records" className="text-sm text-muted-foreground hover:underline">Records</Link>
        <span className="text-muted-foreground">/</span>
        <h1 className="text-xl font-semibold">{rec.record_id}</h1>
        {rec.typed && <Badge tone="warn">Typed lot</Badge>}
        {rec.in_work > 0 && <Badge tone="warn">{rec.in_work} still in work</Badge>}
        <span className="flex-1" />
        {changeable && <Button size="sm" onClick={() => setEdit(true)}>Edit</Button>}
        {changeable && <Button size="sm" tone="danger" disabled={act.busy} onClick={remove}>Delete</Button>}
      </div>
      <ErrorText>{act.error}</ErrorText>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Work">
          <Row label="Casting lot"><Link className="hover:underline" to={lotLink(rec)}>{rec.lot_id}</Link></Row>
          <Row label="Part">{rec.part_no}</Row>
          <Row label="Heat">{rec.heat_no || "—"}</Row>
          <Row label="Operations">{rec.operations.join(", ")}</Row>
          {rec.shot_machine && <Row label="Shot blasting">{rec.shot_machine}{rec.shot_cycle ? ` · ${rec.shot_cycle}` : ""}</Row>}
          <Row label="Operator">{rec.operator || "—"}{rec.workstation ? ` · ${rec.workstation}` : ""}</Row>
          <Row label="Time">{rec.start_at || rec.end_at ? `${fmtLocal(rec.start_at, tz) || "?"} – ${fmtLocal(rec.end_at, tz) || "?"}` : "—"}{rec.minutes !== null ? ` (${rec.minutes} min)` : ""}</Row>
          <Row label="Production date">{rec.date}</Row>
          {rec.notes && <Row label="Notes">{rec.notes}</Row>}
          <Row label="Last saved by">{rec.by}</Row>
        </Card>
        <Card title="Pieces">
          <Row label="Pieces in">{rec.pieces_in.toLocaleString()}</Row>
          <Row label="Cleaned"><span className="font-semibold text-emerald-700">{rec.cleaned_pieces.toLocaleString()}</span></Row>
          <Row label="Rejected">{rec.rejected_pieces.toLocaleString()}</Row>
          <Row label="Still in work">{rec.in_work.toLocaleString()}</Row>
          <div className="mt-3">
            <Table rows={rec.rejects} rowKey="reason" empty="Nothing rejected." cols={[{ key: "reason", label: "Reject reason" }, { key: "pieces", label: "Pieces", className: "text-right" }]} />
          </div>
        </Card>
      </div>
      <RecordForm open={edit} rec={rec} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); void refresh(); }} />
    </div>
  );
}

/** A casting lot: what Recovery says about it and all fettling against it. */
export function LotView() {
  const { lotId = "" } = useParams();
  const { tz } = usePlant();
  const nav = useNavigate();
  const [info, setInfo] = useState<LotInfo>();
  const load = useAction();
  useEffect(() => void load.run(async () => setInfo(await api<LotInfo>("lot.get", { lot_id: lotId }))), [lotId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!info) return <div className="space-y-2"><ErrorText>{load.error}</ErrorText>{!load.error && <p className="text-sm text-muted-foreground">Loading…</p>}</div>;
  const l = info.lot;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Link to="/" className="text-sm text-muted-foreground hover:underline">Today</Link>
        <span className="text-muted-foreground">/</span>
        <h1 className="text-xl font-semibold">Casting lot {l?.lot_id ?? lotId}</h1>
      </div>
      <Card title="From Shakeout & Recovery">
        {!info.connected ? (
          <p className="text-sm text-muted-foreground">Shakeout & Recovery isn't connected.</p>
        ) : info.error ? (
          <ErrorText>Shakeout & Recovery couldn't be reached ({info.error}).</ErrorText>
        ) : !l ? (
          <p className="text-sm text-muted-foreground">Shakeout & Recovery has no lot {lotId}{info.records.length ? "; the records below were typed." : "."}</p>
        ) : (
          <>
            <Row label="Part">{l.part_no}</Row>
            <Row label="Pour · heat · pattern">{l.pour_id} · {l.heat_no} · {l.pattern_code}</Row>
            <Row label="Shaken out">{l.date} {l.status === "closed" ? <Badge tone="good">Closed</Badge> : <Badge tone="info">Open</Badge>}</Row>
            <Row label="Estimated pieces">{l.estimated_pieces.toLocaleString()} (estimate)</Row>
            <Row label="Recovered pieces">{l.recovered_pieces.toLocaleString()}</Row>
            <Row label="Taken by fettling">{l.taken.toLocaleString()}</Row>
            <Row label="Waiting for fettling"><span className="font-semibold">{l.available.toLocaleString()}</span></Row>
          </>
        )}
      </Card>
      <Card title={`Fettling against this lot · ${info.cleaned_pieces.toLocaleString()} cleaned · ${info.rejected_pieces.toLocaleString()} rejected · ${info.in_work.toLocaleString()} in work`}>
        <RecTable rows={info.records} tz={tz} showDate onRow={(r) => nav(recLink(r))} empty="No fettling against this lot yet." />
      </Card>
    </div>
  );
}
