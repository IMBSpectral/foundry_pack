import { useEffect, useState } from "react";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { Badge, Button, ErrorText, Field, Input, Modal, Select, Textarea, useAction } from "@/kit/ui";
import { addDays } from "@/lib/model";
import type { Job, LotCheck, Options } from "./types";

/** Settings lists and links. Loaded when a form opens. */
export function useOptions(open: boolean) {
  const [opts, setOpts] = useState<Options>();
  const load = useAction();
  useEffect(() => {
    if (open && !opts) void load.run(async () => setOpts(await api<Options>("options")));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return { opts, error: load.error };
}

function Pick({ value, list, onChange, placeholder }: { value: string; list: string[]; onChange: (v: string) => void; placeholder: string }) {
  if (!list.length) return <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />;
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{placeholder}</option>
      {[...new Set([...list, ...(value && !list.includes(value) ? [value] : [])])].map((x) => (
        <option key={x} value={x}>{x}</option>
      ))}
    </Select>
  );
}

const srcText = (label: string, s: { connected: boolean; error: string | null; value: number | null }) =>
  !s.connected ? `${label}: not connected` : s.error ? `${label}: couldn't be reached` : s.value === null ? `${label}: no record` : `${label}: ${s.value.toLocaleString()}`;

/** What a lot has left for machining, from Recovery, Fettling, Treatment and Quality. */
export function LotPanel({ lot }: { lot: LotCheck }) {
  return (
    <div className="space-y-1 rounded-md border bg-muted/40 p-3 text-xs">
      <p className="text-sm">
        <span className="font-medium">{lot.lot_id}</span>{" "}
        {lot.found ? (
          <span className="text-muted-foreground">
            {lot.part_no} · heat {lot.heat_no || "—"} · pour {lot.pour_id || "—"} · {lot.date}
          </span>
        ) : (
          <Badge tone="warn">{lot.sources.recovery.connected ? "Not found in Shakeout & Recovery" : "Shakeout & Recovery not connected"}</Badge>
        )}{" "}
        {lot.needs_machining === false && <Badge tone="warn">Part route has no machining</Badge>}
        {lot.needs_machining === true && <Badge tone="good">Part needs machining</Badge>}
      </p>
      <p className="text-muted-foreground">
        {srcText("Recovered", lot.sources.recovery)} · {srcText("Cleaned", lot.sources.fettling)} · {srcText("Heat-treated", lot.sources.treatment)} · {srcText("Accepted", lot.sources.quality)}
      </p>
      {lot.errors.length > 0 && <p className="text-red-700">Couldn't check: {lot.errors.join("; ")}</p>}
      {lot.output ? (
        <p>
          <span className="font-medium">{lot.available?.toLocaleString()} piece(s) available</span> = {lot.output.pieces.toLocaleString()} {lot.output_label} − {lot.in_other_jobs.toLocaleString()} in other jobs
          {lot.other_jobs.length > 0 && <span className="text-muted-foreground"> ({lot.other_jobs.map((j) => `${j.job_id} ${j.pieces_in}`).join(", ")})</span>}
        </p>
      ) : (
        <p className="text-amber-700">No stage has counted pieces for this lot, so the pieces in can't be checked. The job will be marked "not checked".</p>
      )}
    </div>
  );
}

type JobFormValue = { date: string; lot_id: string; part_no: string; mode: "inhouse" | "outsourced"; machine: string; operation: string; operator: string; vendor: string; pieces_in: string; rate: string; notes: string };
const fromJob = (j?: Job, lotId = ""): JobFormValue => ({
  date: j?.date ?? "",
  lot_id: j?.lot_id ?? lotId,
  part_no: j?.part_no ?? "",
  mode: j?.mode ?? "inhouse",
  machine: j?.machine ?? "",
  operation: j?.operation ?? "",
  operator: j?.operator ?? "",
  vendor: j?.vendor ?? "",
  pieces_in: j ? String(j.pieces_in) : "",
  rate: j?.rate === null || j?.rate === undefined ? "" : String(j.rate),
  notes: j?.notes ?? "",
});

/** New job, or change an open one. */
export function JobForm({ open, onClose, onSaved, job, lotId }: { open: boolean; onClose: () => void; onSaved: (jobId: string) => void; job?: Job; lotId?: string }) {
  const { opts, error: optsError } = useOptions(open);
  const [v, setV] = useState<JobFormValue>(fromJob(job, lotId));
  const [lot, setLot] = useState<LotCheck>();
  const check = useAction();
  const save = useAction();
  useEffect(() => {
    if (!open) return;
    setV({ ...fromJob(job, lotId), date: job?.date ?? "" });
    setLot(undefined);
    save.setError(undefined);
    check.setError(undefined);
    if (job) void checkLot(job.lot_id);
    else if (lotId) void checkLot(lotId);
  }, [open, job, lotId]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (p: Partial<JobFormValue>) => setV((x) => ({ ...x, ...p }));
  const checkLot = (id: string) =>
    check.run(async () => {
      const r = await api<LotCheck>("lots.check", { lot_id: id, job_id: job?.job_id });
      setLot(r);
      if (r.found) set({ part_no: r.part_no, lot_id: r.lot_id });
    });
  const needPart = !job && lot && !lot.found;
  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={job ? `Change ${job.job_id}` : "New machining job"}
      footer={
        <>
          <Button tone="ghost" onClick={onClose}>Cancel</Button>
          <Button
            disabled={save.busy || (!job && !lot)}
            onClick={() =>
              void save.run(async () => {
                if (job) {
                  await api("jobs.update", { job_id: job.job_id, ...v });
                  toast.success(`${job.job_id} saved`);
                  onSaved(job.job_id);
                } else {
                  const r = await api<{ job_id: string }>("jobs.create", { ...v, date: v.date || undefined });
                  toast.success(`${r.job_id} created`);
                  onSaved(r.job_id);
                }
              })
            }
          >
            {job ? "Save" : "Create job"}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <ErrorText>{optsError}</ErrorText>
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Casting lot" className="flex-1">
            <Input value={v.lot_id} disabled={!!job} onChange={(e) => { set({ lot_id: e.target.value }); setLot(undefined); }} placeholder="CL-20261209-001" />
          </Field>
          {!job && <Button tone="outline" disabled={check.busy || !v.lot_id.trim()} onClick={() => void checkLot(v.lot_id)}>Check lot</Button>}
        </div>
        <ErrorText>{check.error}</ErrorText>
        {lot && <LotPanel lot={lot} />}
        {(lot || job) && (
          <>
            {needPart && (
              <Field label="Part number" hint={opts?.requireLotLink ? "Settings say lots must come from Shakeout & Recovery." : "The lot isn't known, so type its part."}>
                <Input value={v.part_no} onChange={(e) => set({ part_no: e.target.value })} placeholder="PN-1001" />
              </Field>
            )}
            <div className="flex gap-4 text-sm">
              <label className="flex items-center gap-1.5"><input type="radio" checked={v.mode === "inhouse"} onChange={() => set({ mode: "inhouse" })} /> In-house</label>
              <label className="flex items-center gap-1.5"><input type="radio" checked={v.mode === "outsourced"} onChange={() => set({ mode: "outsourced" })} /> Outsourced to a vendor</label>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              {v.mode === "inhouse" ? (
                <>
                  <Field label="Machine"><Pick value={v.machine} list={opts?.machines ?? []} onChange={(x) => set({ machine: x })} placeholder="Pick a machine…" /></Field>
                  <Field label="Operation"><Pick value={v.operation} list={opts?.operations ?? []} onChange={(x) => set({ operation: x })} placeholder="Pick an operation…" /></Field>
                  <Field label="Operator"><Input value={v.operator} onChange={(e) => set({ operator: e.target.value })} /></Field>
                </>
              ) : (
                <>
                  <Field label="Vendor" hint={opts && !opts.vendors.length ? "Add vendors in Admin → Settings." : undefined}><Pick value={v.vendor} list={opts?.vendors ?? []} onChange={(x) => set({ vendor: x })} placeholder="Pick a vendor…" /></Field>
                  <Field label="Operation (optional)"><Pick value={v.operation} list={opts?.operations ?? []} onChange={(x) => set({ operation: x })} placeholder="Any" /></Field>
                </>
              )}
              <Field label={v.mode === "outsourced" ? "Pieces to send" : "Pieces in"} hint={lot?.available !== null && lot?.available !== undefined ? `At most ${lot.available}` : undefined}>
                <Input inputMode="numeric" value={v.pieces_in} onChange={(e) => set({ pieces_in: e.target.value })} />
              </Field>
              <Field label="Rate per piece (optional)" hint="For machining cost per piece."><Input inputMode="decimal" value={v.rate} onChange={(e) => set({ rate: e.target.value })} /></Field>
              {!job && <Field label="Job date" hint="Leave empty for today."><Input type="date" value={v.date} onChange={(e) => set({ date: e.target.value })} /></Field>}
            </div>
            <Field label="Notes"><Textarea value={v.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>
          </>
        )}
        <ErrorText>{save.error}</ErrorText>
      </div>
    </Modal>
  );
}

/** Outsourced: send to the vendor with a challan. */
export function SendForm({ open, onClose, onSaved, job, today, turnaround }: { open: boolean; onClose: () => void; onSaved: () => void; job: Job; today: string; turnaround: number }) {
  const [v, setV] = useState({ challan_no: "", sent_date: "", expected_date: "" });
  const save = useAction();
  useEffect(() => {
    if (open) setV({ challan_no: job.challan_no, sent_date: job.sent_date ?? today, expected_date: job.expected_date ?? addDays(job.sent_date ?? today, turnaround) });
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Send ${job.job_id} to ${job.vendor}`}
      footer={<><Button tone="ghost" onClick={onClose}>Cancel</Button><Button disabled={save.busy} onClick={() => void save.run(async () => { await api("jobs.send", { job_id: job.job_id, ...v }); toast.success("Sent to vendor"); onSaved(); })}>Save</Button></>}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Challan / document number" className="sm:col-span-2"><Input value={v.challan_no} onChange={(e) => setV({ ...v, challan_no: e.target.value })} /></Field>
        <Field label="Sent on"><Input type="date" value={v.sent_date} onChange={(e) => setV({ ...v, sent_date: e.target.value })} /></Field>
        <Field label="Expected back"><Input type="date" value={v.expected_date} onChange={(e) => setV({ ...v, expected_date: e.target.value })} /></Field>
        <p className="text-xs text-muted-foreground sm:col-span-2">{job.pieces_in} piece(s) of lot {job.lot_id} ({job.part_no}).</p>
      </div>
      <ErrorText>{save.error}</ErrorText>
    </Modal>
  );
}

/** Outsourced: pieces come back from the vendor. */
export function ReceiveForm({ open, onClose, onSaved, job, today }: { open: boolean; onClose: () => void; onSaved: () => void; job: Job; today: string }) {
  const [v, setV] = useState({ received_date: "", pieces_received: "" });
  const save = useAction();
  useEffect(() => {
    if (open) setV({ received_date: job.received_date ?? today, pieces_received: job.pieces_received === null ? String(job.pieces_in) : String(job.pieces_received) });
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const back = Number(v.pieces_received);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Receive ${job.job_id} from ${job.vendor}`}
      footer={<><Button tone="ghost" onClick={onClose}>Cancel</Button><Button disabled={save.busy} onClick={() => void save.run(async () => { await api("jobs.receive", { job_id: job.job_id, ...v }); toast.success("Received back"); onSaved(); })}>Save</Button></>}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Received on"><Input type="date" value={v.received_date} onChange={(e) => setV({ ...v, received_date: e.target.value })} /></Field>
        <Field label="Pieces received back" hint={`${job.pieces_in} were sent (challan ${job.challan_no}).`}><Input inputMode="numeric" value={v.pieces_received} onChange={(e) => setV({ ...v, pieces_received: e.target.value })} /></Field>
        {Number.isInteger(back) && back < job.pieces_in && <p className="text-xs text-amber-700 sm:col-span-2">{job.pieces_in - back} piece(s) not returned by the vendor.</p>}
      </div>
      <ErrorText>{save.error}</ErrorText>
    </Modal>
  );
}

/** Finish: machined OK and rejected after the post-machining check. */
export function CompleteForm({ open, onClose, onSaved, job, today, reasons }: { open: boolean; onClose: () => void; onSaved: () => void; job: Job; today: string; reasons: string[] }) {
  const base = job.mode === "outsourced" ? job.pieces_received ?? 0 : job.pieces_in;
  const [v, setV] = useState({ machined_ok: "", rejected: "", reject_reason: "", done_date: "", notes: "" });
  const save = useAction();
  useEffect(() => {
    if (open) setV({ machined_ok: String(base), rejected: "0", reject_reason: "", done_date: today, notes: job.notes });
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const left = base - (Number(v.machined_ok) || 0) - (Number(v.rejected) || 0);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Finish ${job.job_id}`}
      footer={<><Button tone="ghost" onClick={onClose}>Cancel</Button><Button disabled={save.busy} onClick={() => void save.run(async () => { await api("jobs.complete", { job_id: job.job_id, ...v }); toast.success("Job done"); onSaved(); })}>Mark done</Button></>}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <p className="text-xs text-muted-foreground sm:col-span-2">{base} piece(s) {job.mode === "outsourced" ? "received back" : "in"}. Machined OK + rejected can't be more.</p>
        <Field label="Machined OK"><Input inputMode="numeric" value={v.machined_ok} onChange={(e) => setV({ ...v, machined_ok: e.target.value })} /></Field>
        <Field label="Rejected"><Input inputMode="numeric" value={v.rejected} onChange={(e) => setV({ ...v, rejected: e.target.value })} /></Field>
        {Number(v.rejected) > 0 && (
          <Field label="Rejection reason">
            <Select value={v.reject_reason} onChange={(e) => setV({ ...v, reject_reason: e.target.value })}>
              <option value="">Pick a reason…</option>
              {reasons.map((r) => <option key={r} value={r}>{r}</option>)}
            </Select>
          </Field>
        )}
        <Field label="Finished on"><Input type="date" value={v.done_date} onChange={(e) => setV({ ...v, done_date: e.target.value })} /></Field>
        <Field label="Notes" className="sm:col-span-2"><Textarea value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} /></Field>
        {left > 0 && <p className="text-xs text-amber-700 sm:col-span-2">{left} piece(s) will show as unaccounted.</p>}
        {left < 0 && <p className="text-xs text-red-700 sm:col-span-2">That's {-left} more than came in.</p>}
      </div>
      <ErrorText>{save.error}</ErrorText>
    </Modal>
  );
}

/** A reason, then a call: reopen one step, or remove an open job. */
export function ReasonForm({ open, onClose, onDone, title, action, jobId, button, danger }: { open: boolean; onClose: () => void; onDone: () => void; title: string; action: string; jobId: string; button: string; danger?: boolean }) {
  const [note, setNote] = useState("");
  const save = useAction();
  useEffect(() => {
    if (open) setNote("");
  }, [open]);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      footer={<><Button tone="ghost" onClick={onClose}>Cancel</Button><Button tone={danger ? "danger" : "primary"} disabled={save.busy} onClick={() => void save.run(async () => { await api(action, { job_id: jobId, note }); toast.success("Done"); onDone(); })}>{button}</Button></>}
    >
      <Field label="Reason"><Textarea value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <ErrorText>{save.error}</ErrorText>
    </Modal>
  );
}
