import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Button, ErrorText, Field, Input, Modal, Select, Textarea, useAction } from "@/kit/ui";
import { LinkState, useOptions, type Batch, type Box } from "./common";

const s = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v));
const withValue = (list: string[], v: string) => [...new Set([...list, ...(v ? [v] : [])])];

// ---- record / edit a core batch ----
type BatchValues = { date: string; shift: string; core_box: string; part_no: string; made: string; ok: string; rejects: { reason: string; qty: string }[]; sand_ref: string; operator: string; machine: string; curing_min: string; notes: string };

export function BatchForm({ open, onClose, onSaved, onDelete, date, batch }: { open: boolean; onClose: () => void; onSaved: (r: { batch_id: string }) => void; onDelete?: () => void; date: string; batch?: Batch }) {
  const { opts, error: optErr } = useOptions(open);
  const [v, setV] = useState<BatchValues>();
  const save = useAction();
  useEffect(() => {
    if (!open) return;
    save.setError(undefined);
    setV(
      batch
        ? { date: batch.date, shift: batch.shift, core_box: batch.core_box, part_no: batch.part_no, made: s(batch.made), ok: s(batch.ok), rejects: batch.rejects.map((r) => ({ reason: r.reason, qty: String(r.qty) })), sand_ref: batch.sand_ref, operator: batch.operator, machine: batch.machine, curing_min: s(batch.curing_min), notes: batch.notes }
        : { date, shift: "", core_box: "", part_no: "", made: "", ok: "", rejects: [], sand_ref: "", operator: "", machine: "", curing_min: "", notes: "" },
    );
  }, [open, batch]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!v) return null;
  const set = (k: keyof BatchValues) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const boxes = (opts?.boxes ?? []).filter((b) => b.status === "active");
  const box = opts?.boxes.find((b) => b.code === v.core_box);
  const rejected = v.rejects.reduce((t, r) => t + (Number(r.qty) || 0), 0);
  const left = (Number(v.made) || 0) - (Number(v.ok) || 0) - rejected;
  const setRej = (i: number, p: Partial<{ reason: string; qty: string }>) => setV({ ...v, rejects: v.rejects.map((r, j) => (j === i ? { ...r, ...p } : r)) });
  const submit = () =>
    save.run(async () => {
      const rejects = v.rejects.filter((r) => r.reason || r.qty);
      const body = { ...v, rejects, rejected: rejected, ...(batch ? { id: batch.id } : {}) };
      const r = await api<{ batch_id: string }>("batches.save", body);
      toast.success(batch ? `${r.batch_id} saved` : `${r.batch_id} recorded`);
      onSaved(r);
    });
  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={batch ? `Edit ${batch.batch_id}` : "Record core batch"}
      footer={
        <>
          {batch && onDelete && <Button tone="danger" className="mr-auto" onClick={onDelete}>Delete</Button>}
          <Button tone="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={save.busy} onClick={() => void submit()}>{batch ? "Save" : "Record batch"}</Button>
        </>
      }
    >
      <div className="space-y-3">
        <ErrorText>{optErr}</ErrorText>
        {batch ? (
          <p className="rounded-md border p-3 text-sm">
            {batch.date} · core box <span className="font-medium">{batch.core_box}</span> · part <span className="font-medium">{batch.part_no}</span>
            <span className="block text-xs text-muted-foreground">The core box and part are fixed. To change them, delete the batch and record it again.</span>
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Production date"><Input type="date" value={v.date} max={opts?.today} onChange={set("date")} /></Field>
            <Field label="Core box" hint={opts && !boxes.length ? "No core boxes yet. A manager adds them under Core boxes." : undefined}>
              <Select value={v.core_box} onChange={(e) => { const b = opts?.boxes.find((x) => x.code === e.target.value); setV({ ...v, core_box: e.target.value, part_no: b?.parts.length === 1 ? b.parts[0].part_no : "" }); }}>
                <option value="">Pick…</option>
                {boxes.map((b) => <option key={b.code} value={b.code}>{b.code} · {b.process}{b.description ? ` · ${b.description}` : ""}</option>)}
              </Select>
            </Field>
            <Field label="Part">
              <Select value={v.part_no} onChange={set("part_no")} disabled={!box}>
                <option value="">Pick…</option>
                {box?.parts.map((p) => <option key={p.part_no}>{p.part_no}</option>)}
              </Select>
            </Field>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Shift">
            {opts?.shifts.length ? (
              <Select value={v.shift} onChange={set("shift")}>
                <option value="">Pick…</option>
                {withValue(opts.shifts, v.shift).map((x) => <option key={x}>{x}</option>)}
              </Select>
            ) : (
              <Input value={v.shift} onChange={set("shift")} />
            )}
          </Field>
          <Field label="Cores made"><Input inputMode="numeric" value={v.made} onChange={set("made")} autoFocus /></Field>
          <Field label="OK cores" hint="Passed inspection."><Input inputMode="numeric" value={v.ok} onChange={set("ok")} /></Field>
        </div>
        <div className="space-y-2 rounded-md border p-3">
          <p className="text-xs font-medium">Rejected cores {rejected > 0 && <span className="text-red-700">· {rejected}</span>}</p>
          {v.rejects.map((r, i) => (
            <div key={i} className="flex gap-2">
              <Select value={r.reason} onChange={(e) => setRej(i, { reason: e.target.value })}>
                <option value="">Reason…</option>
                {withValue(opts?.reasons ?? [], r.reason).map((x) => <option key={x}>{x}</option>)}
              </Select>
              <Input value={r.qty} onChange={(e) => setRej(i, { qty: e.target.value })} inputMode="numeric" className="w-24" aria-label="Cores" placeholder="Cores" />
              <Button type="button" tone="ghost" size="sm" onClick={() => setV({ ...v, rejects: v.rejects.filter((_, j) => j !== i) })}>✕</Button>
            </div>
          ))}
          <Button type="button" tone="outline" size="sm" onClick={() => setV({ ...v, rejects: [...v.rejects, { reason: "", qty: "" }] })}>Add rejected cores</Button>
          {Number(v.made) > 0 && (
            <p className={`text-xs ${left < 0 ? "text-red-700" : "text-muted-foreground"}`}>
              {left < 0 ? `OK + rejected is ${-left} more than the cores made.` : left > 0 ? `${left} core(s) not yet passed or rejected (waiting for inspection).` : "Every core made is passed or rejected."}
            </p>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Sand mix / batch reference"><Input value={v.sand_ref} onChange={set("sand_ref")} placeholder="SM-0412" /></Field>
          <Field label="Operator"><Input value={v.operator} onChange={set("operator")} /></Field>
          <Field label="Curing time (minutes)"><Input inputMode="numeric" value={v.curing_min} onChange={set("curing_min")} /></Field>
          <Field label="Core shooter / machine">
            {opts?.machines.length ? (
              <Select value={v.machine} onChange={set("machine")}>
                <option value="">—</option>
                {withValue(opts.machines, v.machine).map((x) => <option key={x}>{x}</option>)}
              </Select>
            ) : (
              <Input value={v.machine} onChange={set("machine")} />
            )}
          </Field>
          <Field label="Notes" className="sm:col-span-2"><Input value={v.notes} onChange={set("notes")} /></Field>
        </div>
        <ErrorText>{save.error}</ErrorText>
      </div>
    </Modal>
  );
}

// ---- issue cores to moulding / scrap from stock ----
export function MoveForm({ open, onClose, onSaved, date, kind, preset }: { open: boolean; onClose: () => void; onSaved: () => void; date: string; kind: "issue" | "scrap"; preset?: { core_box: string; part_no: string; available?: number } }) {
  const { opts, error: optErr } = useOptions(open);
  const [v, setV] = useState({ date, core_box: "", part_no: "", qty: "", mould_ref: "", pattern_code: "", note: "" });
  const save = useAction();
  useEffect(() => {
    if (!open) return;
    save.setError(undefined);
    setV({ date, core_box: preset?.core_box ?? "", part_no: preset?.part_no ?? "", qty: "", mould_ref: "", pattern_code: "", note: "" });
  }, [open, preset]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const box = opts?.boxes.find((b) => b.code === v.core_box);
  const submit = () =>
    save.run(async () => {
      const r = await api<{ available: number }>("moves.save", { ...v, kind });
      toast.success(`${kind === "scrap" ? "Scrapped" : "Issued"} · ${r.available} left in stock`);
      onSaved();
    });
  return (
    <Modal open={open} onClose={onClose} wide title={kind === "scrap" ? "Scrap cores from stock" : "Issue cores to moulding"} footer={<><Button tone="outline" onClick={onClose}>Cancel</Button><Button tone={kind === "scrap" ? "danger" : "primary"} disabled={save.busy} onClick={() => void submit()}>{kind === "scrap" ? "Scrap" : "Issue"}</Button></>}>
      <div className="space-y-3">
        <ErrorText>{optErr}</ErrorText>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Production date"><Input type="date" value={v.date} max={opts?.today} onChange={set("date")} /></Field>
          <Field label="Core box">
            <Select value={v.core_box} onChange={(e) => { const b = opts?.boxes.find((x) => x.code === e.target.value); setV({ ...v, core_box: e.target.value, part_no: b?.parts.length === 1 ? b.parts[0].part_no : "" }); }}>
              <option value="">Pick…</option>
              {opts?.boxes.map((b) => <option key={b.code} value={b.code}>{b.code}{b.status === "retired" ? " (retired)" : ""}</option>)}
            </Select>
          </Field>
          <Field label="Part">
            <Select value={v.part_no} onChange={set("part_no")} disabled={!box}>
              <option value="">Pick…</option>
              {box?.parts.map((p) => <option key={p.part_no}>{p.part_no}</option>)}
            </Select>
          </Field>
          <Field label={kind === "scrap" ? "Cores scrapped" : "Cores issued"} hint={preset?.available !== undefined && preset.core_box === v.core_box && preset.part_no === v.part_no ? `${preset.available} in stock` : undefined}>
            <Input inputMode="numeric" value={v.qty} onChange={set("qty")} autoFocus />
          </Field>
          {kind === "issue" && (
            <>
              <Field label="Moulds reference"><Input value={v.mould_ref} onChange={set("mould_ref")} placeholder="Line 1, moulds 1–40" /></Field>
              <Field label="Pattern"><Input value={v.pattern_code} onChange={set("pattern_code")} placeholder="PT-201" /></Field>
            </>
          )}
          <Field label={kind === "scrap" ? "Why" : "Note (optional)"} className="sm:col-span-3"><Input value={v.note} onChange={set("note")} /></Field>
        </div>
        <ErrorText>{save.error}</ErrorText>
      </div>
    </Modal>
  );
}

// ---- core box ----
type BoxValues = { code: string; description: string; rev: string; parts: { part_no: string; cores_per_piece: string }[]; cores_per_box: string; core_weight_kg: string; process: string; box_life: string; shots_before: string; status: "active" | "retired"; notes: string };

export function BoxForm({ open, onClose, onSaved, box }: { open: boolean; onClose: () => void; onSaved: (code: string) => void; box?: Box }) {
  const { opts, error: optErr, refresh } = useOptions(open);
  const { can } = useSession();
  const [v, setV] = useState<BoxValues>();
  const save = useAction();
  const sync = useAction();
  useEffect(() => {
    if (!open) return;
    save.setError(undefined);
    setV(
      box
        ? { code: box.code, description: box.description, rev: box.rev, parts: box.parts.map((p) => ({ part_no: p.part_no, cores_per_piece: String(p.cores_per_piece) })), cores_per_box: String(box.cores_per_box), core_weight_kg: s(box.core_weight_kg), process: box.process, box_life: s(box.box_life), shots_before: String(box.shots_before), status: box.status, notes: box.notes }
        : { code: "", description: "", rev: "", parts: [{ part_no: "", cores_per_piece: "1" }], cores_per_box: "1", core_weight_kg: "", process: "", box_life: "", shots_before: "0", status: "active", notes: "" },
    );
  }, [open, box]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!v) return null;
  const set = (k: keyof BoxValues) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const setPart = (i: number, p: Partial<{ part_no: string; cores_per_piece: string }>) => setV({ ...v, parts: v.parts.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  const submit = () =>
    save.run(async () => {
      const r = await api<{ code: string }>("boxes.save", { ...v, id: box?.id, parts: v.parts.filter((p) => p.part_no.trim()).map((p) => ({ part_no: p.part_no.trim(), cores_per_piece: p.cores_per_piece })) });
      toast.success(`Core box ${r.code} saved`);
      onSaved(r.code);
    });
  return (
    <Modal open={open} onClose={onClose} wide title={box ? `Core box ${box.code}` : "New core box"} footer={<><Button tone="outline" onClick={onClose}>Cancel</Button><Button disabled={save.busy} onClick={() => void submit()}>Save</Button></>}>
      <div className="space-y-3">
        <ErrorText>{optErr}</ErrorText>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Core box code"><Input value={v.code} onChange={set("code")} disabled={!!box} placeholder="CBX-01" /></Field>
          <Field label="Revision"><Input value={v.rev} onChange={set("rev")} placeholder="A" /></Field>
          <Field label="Process">
            <Select value={v.process} onChange={set("process")}>
              <option value="">Pick…</option>
              {(opts?.processes ?? []).map((p) => <option key={p}>{p}</option>)}
            </Select>
          </Field>
          <Field label="Description" className="sm:col-span-3"><Input value={v.description} onChange={set("description")} /></Field>
        </div>
        <div className="space-y-2 rounded-md border p-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-medium">Parts this box makes cores for</span>
            <LinkState name="Product & Engineering" state={opts?.partsState} />
            <span className="flex-1" />
            {opts?.partsState.connected && can("cores.edit") && (
              <Button type="button" size="sm" tone="ghost" disabled={sync.busy} onClick={() => void sync.run(async () => { await api("parts.sync"); toast.success("Parts refreshed"); await refresh(); })}>Refresh parts</Button>
            )}
          </div>
          <datalist id="known-parts">{opts?.parts.map((p) => <option key={p.part_no} value={p.part_no}>{p.description}</option>)}</datalist>
          {v.parts.map((p, i) => (
            <div key={i} className="flex items-end gap-2">
              <Field label={i === 0 ? "Part number" : ""} className="flex-1"><Input value={p.part_no} onChange={(e) => setPart(i, { part_no: e.target.value })} list="known-parts" placeholder="PN-1001" /></Field>
              <Field label={i === 0 ? "Cores per casting" : ""} className="w-36"><Input value={p.cores_per_piece} onChange={(e) => setPart(i, { cores_per_piece: e.target.value })} inputMode="numeric" /></Field>
              {v.parts.length > 1 && <Button type="button" tone="ghost" size="sm" onClick={() => setV({ ...v, parts: v.parts.filter((_, j) => j !== i) })}>✕</Button>}
            </div>
          ))}
          {v.parts.length < 20 && <Button type="button" tone="outline" size="sm" onClick={() => setV({ ...v, parts: [...v.parts, { part_no: "", cores_per_piece: "1" }] })}>Add a part</Button>}
          <p className="text-[11px] text-muted-foreground">Cores per casting: how many of this box's cores go into one casting. Core readiness uses it.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Cores per box (per shot)"><Input inputMode="numeric" value={v.cores_per_box} onChange={set("cores_per_box")} /></Field>
          <Field label="Core weight, kg (optional)"><Input inputMode="decimal" value={v.core_weight_kg} onChange={set("core_weight_kg")} /></Field>
          <Field label="Status">
            <Select value={v.status} onChange={(e) => setV({ ...v, status: e.target.value as BoxValues["status"] })}>
              <option value="active">Active</option>
              <option value="retired">Retired</option>
            </Select>
          </Field>
          <Field label="Box life, shots (optional)"><Input inputMode="numeric" value={v.box_life} onChange={set("box_life")} /></Field>
          <Field label="Shots made before this app"><Input inputMode="numeric" value={v.shots_before} onChange={set("shots_before")} /></Field>
          <Field label="Notes" className="sm:col-span-3"><Textarea value={v.notes} onChange={set("notes")} /></Field>
        </div>
        <ErrorText>{save.error}</ErrorText>
      </div>
    </Modal>
  );
}

// ---- typed plan line ----
export type TypedLine = { id: string; part_no: string; pattern_code: string; moulds: number; pieces_per_mould: number; note: string };
export function PlanLineForm({ open, onClose, onSaved, date, line }: { open: boolean; onClose: () => void; onSaved: () => void; date: string; line?: TypedLine }) {
  const [v, setV] = useState({ part_no: "", pattern_code: "", moulds: "", pieces_per_mould: "1", note: "" });
  const save = useAction();
  useEffect(() => {
    if (!open) return;
    save.setError(undefined);
    setV(line ? { part_no: line.part_no, pattern_code: line.pattern_code, moulds: String(line.moulds), pieces_per_mould: String(line.pieces_per_mould), note: line.note } : { part_no: "", pattern_code: "", moulds: "", pieces_per_mould: "1", note: "" });
  }, [open, line]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  return (
    <Modal open={open} onClose={onClose} title={line ? `Plan: ${line.part_no}` : `Plan moulds for ${date}`} footer={<><Button tone="outline" onClick={onClose}>Cancel</Button><Button disabled={save.busy} onClick={() => void save.run(async () => { await api("plan.save", { ...v, date, id: line?.id }); toast.success("Saved"); onSaved(); })}>Save</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Part"><Input value={v.part_no} onChange={set("part_no")} placeholder="PN-1001" /></Field>
        <Field label="Pattern (optional)" hint="With a pattern from Pattern & Tooling, its cavities are used."><Input value={v.pattern_code} onChange={set("pattern_code")} placeholder="PT-201" /></Field>
        <Field label="Moulds planned"><Input inputMode="numeric" value={v.moulds} onChange={set("moulds")} /></Field>
        <Field label="Castings of this part per mould"><Input inputMode="numeric" value={v.pieces_per_mould} onChange={set("pieces_per_mould")} /></Field>
        <Field label="Note" className="sm:col-span-2"><Input value={v.note} onChange={set("note")} /></Field>
        <ErrorText>{save.error}</ErrorText>
      </div>
    </Modal>
  );
}

/** Ask for a reason (delete a batch or a stock entry). */
export function ReasonModal({ open, title, label, action, onClose, onDone, children }: { open: boolean; title: string; label: string; action: string; onClose: () => void; onDone: (note: string) => Promise<void>; children?: ReactNode }) {
  const [note, setNote] = useState("");
  const run = useAction();
  useEffect(() => {
    if (open) {
      setNote("");
      run.setError(undefined);
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Modal open={open} onClose={onClose} title={title} footer={<><Button tone="outline" onClick={onClose}>Cancel</Button><Button tone="danger" disabled={run.busy || !note.trim()} onClick={() => void run.run(() => onDone(note))}>{action}</Button></>}>
      <div className="space-y-3">
        {children}
        <Field label={label}><Textarea value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <ErrorText>{run.error}</ErrorText>
      </div>
    </Modal>
  );
}
