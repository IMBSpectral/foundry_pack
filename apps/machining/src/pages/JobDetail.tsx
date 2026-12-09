import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, useAction } from "@/kit/ui";
import { BASIS_LABEL } from "@/lib/model";
import { dash, jobLink, JobTable, statusBadge } from "./common";
import { CompleteForm, JobForm, LotPanel, ReasonForm, ReceiveForm, SendForm, useOptions } from "./Forms";
import type { Job, LotCheck } from "./types";

type Detail = { job: Job; siblings: Job[]; needs_machining: boolean | null };

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2 border-b py-1.5 text-sm last:border-0">
      <span className="w-40 shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0 flex-1">{children}</span>
    </div>
  );
}

export function JobDetail() {
  const { jobId = "" } = useParams();
  const { can } = useSession();
  const nav = useNavigate();
  const [d, setD] = useState<Detail>();
  const [lot, setLot] = useState<LotCheck>();
  const [modal, setModal] = useState<"edit" | "send" | "receive" | "complete" | "reopen" | "remove" | "new" | null>(null);
  const { opts } = useOptions(true);
  const load = useAction();
  const lotLoad = useAction();
  const refresh = useCallback(
    () =>
      load.run(async () => {
        const r = await api<Detail>("jobs.get", { job_id: jobId });
        setD(r);
        void lotLoad.run(async () => setLot(await api<LotCheck>("lots.check", { lot_id: r.job.lot_id, part_no: r.job.part_no })));
      }),
    [jobId], // eslint-disable-line react-hooks/exhaustive-deps
  );
  useEffect(() => void refresh(), [refresh]);
  const done = () => {
    setModal(null);
    void refresh();
  };
  const edit = can("machining.edit");
  const approve = can("machining.approve");
  const j = d?.job;
  const today = opts?.today ?? "";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Link to="/jobs" className="text-sm text-muted-foreground hover:underline">Jobs</Link>
        <span className="text-muted-foreground">/</span>
        <h1 className="text-xl font-semibold">{jobId}</h1>
        {j && statusBadge(j.status, j.overdue)}
        {j && (j.mode === "outsourced" ? <Badge tone="info">Outsourced</Badge> : <Badge>In-house</Badge>)}
        <span className="flex-1" />
        {j && edit && (
          <>
            {j.status === "open" && <Button size="sm" tone="outline" onClick={() => setModal("edit")}>Change</Button>}
            {j.mode === "outsourced" && j.status === "open" && <Button size="sm" onClick={() => setModal("send")}>Send to vendor</Button>}
            {j.mode === "outsourced" && j.status === "sent" && <Button size="sm" tone="outline" onClick={() => setModal("send")}>Change challan / dates</Button>}
            {j.mode === "outsourced" && j.status === "sent" && <Button size="sm" onClick={() => setModal("receive")}>Receive back</Button>}
            {j.mode === "outsourced" && j.status === "received" && <Button size="sm" tone="outline" onClick={() => setModal("receive")}>Change receipt</Button>}
            {((j.mode === "inhouse" && j.status === "open") || j.status === "received") && <Button size="sm" onClick={() => setModal("complete")}>Finish job</Button>}
          </>
        )}
        {j && approve && j.status !== "open" && <Button size="sm" tone="ghost" onClick={() => setModal("reopen")}>Reopen</Button>}
        {j && approve && j.status === "open" && <Button size="sm" tone="ghost" onClick={() => setModal("remove")}>Remove</Button>}
      </div>
      <ErrorText>{load.error}</ErrorText>
      {j && (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Job">
              <Row label="Job date">{j.date}</Row>
              <Row label="Casting lot">{j.lot_id} {!j.from_lot && <Badge tone="warn">Typed lot</Badge>}</Row>
              <Row label="Part">{j.part_no} {d?.needs_machining === false && <Badge tone="warn">Route has no machining</Badge>}</Row>
              <Row label="Heat">{dash(j.heat_no)}</Row>
              {j.mode === "inhouse" ? (
                <>
                  <Row label="Machine">{j.machine}</Row>
                  <Row label="Operation">{j.operation}</Row>
                  <Row label="Operator">{dash(j.operator)}</Row>
                </>
              ) : (
                <>
                  <Row label="Vendor">{j.vendor}</Row>
                  {j.operation && <Row label="Operation">{j.operation}</Row>}
                  <Row label="Challan / document">{dash(j.challan_no)}</Row>
                  <Row label="Sent on">{dash(j.sent_date)}</Row>
                  <Row label="Expected back">{dash(j.expected_date)} {j.overdue && <Badge tone="bad">Overdue</Badge>}</Row>
                  <Row label="Received on">{dash(j.received_date)}</Row>
                </>
              )}
              <Row label="Pieces checked against">{j.basis ? BASIS_LABEL[j.basis] : <Badge tone="warn">Not checked: no stage had counted this lot</Badge>}</Row>
              {j.rate !== null && <Row label="Rate / cost">{j.rate} per piece · {j.cost?.toLocaleString()} for {j.pieces_in} pcs</Row>}
              {j.notes && <Row label="Notes"><span className="whitespace-pre-wrap">{j.notes}</span></Row>}
              <Row label="Last change by">{dash(j.by)}</Row>
            </Card>
            <Card title="Pieces">
              <Row label={j.mode === "outsourced" ? "Pieces sent" : "Pieces in"}>{j.pieces_in.toLocaleString()}</Row>
              {j.mode === "outsourced" && <Row label="Received back">{dash(j.pieces_received)} {j.not_returned > 0 && <Badge tone="warn">{j.not_returned} not returned</Badge>}</Row>}
              <Row label="Machined OK">{dash(j.machined_ok)}</Row>
              <Row label="Rejected">{dash(j.rejected)} {j.reject_reason && <span className="text-muted-foreground">({j.reject_reason})</span>}</Row>
              {j.status === "done" && <Row label="Finished on">{j.done_date}</Row>}
              {j.unaccounted > 0 && <Row label="Unaccounted"><Badge tone="warn">{j.unaccounted}</Badge></Row>}
              <div className="mt-3">
                <p className="mb-1 text-xs font-medium text-muted-foreground">The lot now</p>
                <ErrorText>{lotLoad.error}</ErrorText>
                {lot ? <LotPanel lot={lot} /> : !lotLoad.error && <p className="text-xs text-muted-foreground">Checking…</p>}
              </div>
            </Card>
          </div>
          <Card title={`Other jobs on lot ${j.lot_id}`} actions={edit ? <Button size="sm" tone="outline" onClick={() => setModal("new")}>New job on this lot</Button> : undefined}>
            <JobTable rows={d.siblings} onRow={(x) => nav(jobLink(x))} empty="No other jobs on this lot." />
          </Card>

          <JobForm open={modal === "edit"} onClose={() => setModal(null)} onSaved={done} job={j} />
          <JobForm open={modal === "new"} onClose={() => setModal(null)} onSaved={(id) => { setModal(null); nav(jobLink({ job_id: id })); }} lotId={j.lot_id} />
          {today && <SendForm open={modal === "send"} onClose={() => setModal(null)} onSaved={done} job={j} today={today} turnaround={opts?.turnaround ?? 7} />}
          {today && <ReceiveForm open={modal === "receive"} onClose={() => setModal(null)} onSaved={done} job={j} today={today} />}
          {today && <CompleteForm open={modal === "complete"} onClose={() => setModal(null)} onSaved={done} job={j} today={today} reasons={opts?.reasons ?? []} />}
          <ReasonForm open={modal === "reopen"} onClose={() => setModal(null)} onDone={done} title={`Reopen ${j.job_id} one step`} action="jobs.reopen" jobId={j.job_id} button="Reopen" />
          <ReasonForm open={modal === "remove"} onClose={() => setModal(null)} onDone={() => nav("/jobs")} title={`Remove ${j.job_id}`} action="jobs.remove" jobId={j.job_id} button="Remove" danger />
        </>
      )}
    </div>
  );
}
