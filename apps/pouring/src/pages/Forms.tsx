import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { Button, ErrorText, Field, Input, Modal, Select, Textarea, useAction } from "@/kit/ui";
import { isoToLocal } from "@/lib/model";
import { emptyHeat, emptyPattern, EstimatePreview, heatBody, HeatFields, layoutText, patternBody, PatternFields, patternLayout, usePlant, useOptions, type HeatValue, type PatternValue } from "./Pickers";
import type { Alloc, Exc, Pour } from "./types";

type FixedHeat = { heat_no: string; date: string };
type Saved = { heat_no?: string; date?: string };

function HeatLine({ heat }: { heat: FixedHeat }) {
  return <p className="text-sm">Heat <span className="font-medium">{heat.heat_no}</span> · {heat.date}</p>;
}

// ---- record / edit a pour ----
type PourValues = { moulds_poured: string; moulds_scrapped: string; temp_c: string; ladle: string; operator: string; start: string; end: string; metal_kg: string; notes: string };
const blankPour = (): PourValues => ({ moulds_poured: "", moulds_scrapped: "0", temp_c: "", ladle: "", operator: "", start: "", end: "", metal_kg: "", notes: "" });
const s = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v));

export function PourForm({ open, onClose, onSaved, onDelete, date, heat, pour, known = [] }: { open: boolean; onClose: () => void; onSaved: (r: Saved) => void; onDelete?: () => void; date: string; heat?: FixedHeat; pour?: Pour; known?: string[] }) {
  const { tz } = usePlant();
  const { opts, error: optErr, refresh } = useOptions(heat?.date ?? date, open);
  const [h, setH] = useState<HeatValue>(emptyHeat());
  const [p, setP] = useState<PatternValue>(emptyPattern());
  const [v, setV] = useState<PourValues>(blankPour());
  const save = useAction();
  useEffect(() => {
    if (!open) return;
    save.setError(undefined);
    setH(emptyHeat());
    setP(emptyPattern());
    setV(
      pour
        ? { moulds_poured: s(pour.moulds_poured), moulds_scrapped: s(pour.moulds_scrapped), temp_c: s(pour.temp_c), ladle: pour.ladle, operator: pour.operator, start: isoToLocal(pour.start_at, tz), end: isoToLocal(pour.end_at, tz), metal_kg: s(pour.metal_kg), notes: pour.notes }
        : blankPour(),
    );
  }, [open, pour]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof PourValues) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const ladles = opts?.ladles ?? [];
  const layout = pour ? pour.layout : patternLayout(p, opts);
  const submit = () =>
    save.run(async () => {
      const body = pour ? { id: pour.id, pattern_code: pour.pattern_code, ...v } : { ...(heat ?? heatBody(h, date)), ...patternBody(p), ...v };
      const r = await api<Saved & { pour_id: string }>("pours.save", body);
      toast.success(pour ? `${r.pour_id} saved` : `${r.pour_id} recorded`);
      onSaved(r);
    });
  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={pour ? `Edit ${pour.pour_id}` : "Record pour"}
      footer={
        <>
          {pour && onDelete && <Button tone="danger" className="mr-auto" onClick={onDelete}>Delete</Button>}
          <Button tone="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={save.busy} onClick={() => void submit()}>{pour ? "Save" : "Record pour"}</Button>
        </>
      }
    >
      <div className="space-y-3">
        <ErrorText>{optErr}</ErrorText>
        {pour ? (
          <div className="space-y-1 rounded-md border p-3 text-sm">
            <HeatLine heat={pour} />
            <p>Pattern <span className="font-medium">{pour.pattern_code}</span> · {layoutText(pour.layout)}{!pour.from_pattern && <span className="text-amber-700"> · not from Pattern & Tooling</span>}</p>
            <p className="text-xs text-muted-foreground">The parts × cavities were copied when this pour was recorded. To change the heat or pattern, delete the line and record it again.</p>
          </div>
        ) : (
          <>
            {heat ? <HeatLine heat={heat} /> : <HeatFields opts={opts} value={h} onChange={setH} known={known} />}
            <PatternFields opts={opts} value={p} onChange={setP} onSynced={() => void refresh()} />
          </>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Moulds poured"><Input inputMode="numeric" value={v.moulds_poured} onChange={set("moulds_poured")} autoFocus /></Field>
          <Field label="Moulds scrapped at pouring" hint="Allocated but lost instead of poured."><Input inputMode="numeric" value={v.moulds_scrapped} onChange={set("moulds_scrapped")} /></Field>
          <Field label="Pouring temperature °C" hint="1000–1800, optional."><Input inputMode="numeric" value={v.temp_c} onChange={set("temp_c")} /></Field>
          <Field label="Ladle">
            {ladles.length ? (
              <Select value={v.ladle} onChange={set("ladle")}>
                <option value="">—</option>
                {[...new Set([...ladles, ...(v.ladle ? [v.ladle] : [])])].map((l) => <option key={l}>{l}</option>)}
              </Select>
            ) : (
              <Input value={v.ladle} onChange={set("ladle")} />
            )}
          </Field>
          <Field label="Operator / team" className="sm:col-span-2"><Input value={v.operator} onChange={set("operator")} placeholder="Team A" /></Field>
          <Field label="Start (plant time)"><Input type="datetime-local" value={v.start} onChange={set("start")} /></Field>
          <Field label="End (plant time)"><Input type="datetime-local" value={v.end} onChange={set("end")} /></Field>
          <Field label="Metal used, kg (optional)"><Input inputMode="numeric" value={v.metal_kg} onChange={set("metal_kg")} /></Field>
          <Field label="Notes" className="sm:col-span-3"><Textarea value={v.notes} onChange={set("notes")} /></Field>
        </div>
        <EstimatePreview moulds={v.moulds_poured} layout={layout} />
        <ErrorText>{save.error}</ErrorText>
      </div>
    </Modal>
  );
}

// ---- allocate moulds of a pattern to a heat ----
export function AllocForm({ open, onClose, onSaved, date, heat, alloc, known = [] }: { open: boolean; onClose: () => void; onSaved: (r: Saved) => void; date: string; heat?: FixedHeat; alloc?: Alloc; known?: string[] }) {
  const { opts, error: optErr, refresh } = useOptions(heat?.date ?? date, open && !alloc);
  const [h, setH] = useState<HeatValue>(emptyHeat());
  const [p, setP] = useState<PatternValue>(emptyPattern());
  const [moulds, setMoulds] = useState("");
  const [note, setNote] = useState("");
  const save = useAction();
  useEffect(() => {
    if (!open) return;
    save.setError(undefined);
    setH(emptyHeat());
    setP(emptyPattern());
    setMoulds(alloc ? String(alloc.moulds) : "");
    setNote(alloc?.note ?? "");
  }, [open, alloc]); // eslint-disable-line react-hooks/exhaustive-deps
  const submit = () =>
    save.run(async () => {
      const body = alloc ? { id: alloc.id, moulds, note } : { ...(heat ?? heatBody(h, date)), ...patternBody(p), moulds, note };
      const r = await api<Saved>("alloc.save", body);
      toast.success("Allocation saved");
      onSaved(r);
    });
  return (
    <Modal open={open} onClose={onClose} wide title={alloc ? `Allocation: ${alloc.pattern_code} on heat ${alloc.heat_no}` : "Allocate moulds to a heat"} footer={<><Button tone="outline" onClick={onClose}>Cancel</Button><Button disabled={save.busy} onClick={() => void submit()}>Save</Button></>}>
      <div className="space-y-3">
        <ErrorText>{optErr}</ErrorText>
        {alloc ? (
          <p className="text-sm">{alloc.pattern_code} · {layoutText(alloc.layout)}</p>
        ) : (
          <>
            {heat ? <HeatLine heat={heat} /> : <HeatFields opts={opts} value={h} onChange={setH} known={known} />}
            <PatternFields opts={opts} value={p} onChange={setP} onSynced={() => void refresh()} />
          </>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Moulds allocated"><Input inputMode="numeric" value={moulds} onChange={(e) => setMoulds(e.target.value)} /></Field>
          <Field label="Note (optional)" className="sm:col-span-2"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        </div>
        <ErrorText>{save.error}</ErrorText>
      </div>
    </Modal>
  );
}

// ---- pouring schedule line ----
export type SchedLine = { id: string; pattern_code: string; layout: { part_no: string; cavities: number }[]; moulds_planned: number; note: string };
export function ScheduleForm({ open, onClose, onSaved, date, line }: { open: boolean; onClose: () => void; onSaved: () => void; date: string; line?: SchedLine }) {
  const { opts, error: optErr, refresh } = useOptions(date, open && !line);
  const [p, setP] = useState<PatternValue>(emptyPattern());
  const [moulds, setMoulds] = useState("");
  const [note, setNote] = useState("");
  const save = useAction();
  useEffect(() => {
    if (!open) return;
    save.setError(undefined);
    setP(emptyPattern());
    setMoulds(line ? String(line.moulds_planned) : "");
    setNote(line?.note ?? "");
  }, [open, line]); // eslint-disable-line react-hooks/exhaustive-deps
  const submit = () =>
    save.run(async () => {
      await api("schedule.save", line ? { id: line.id, moulds_planned: moulds, note } : { date, ...patternBody(p), moulds_planned: moulds, note });
      toast.success("Schedule saved");
      onSaved();
    });
  return (
    <Modal open={open} onClose={onClose} wide title={line ? `Schedule: ${line.pattern_code}` : `Schedule moulds for ${date}`} footer={<><Button tone="outline" onClick={onClose}>Cancel</Button><Button disabled={save.busy} onClick={() => void submit()}>Save</Button></>}>
      <div className="space-y-3">
        <ErrorText>{optErr}</ErrorText>
        {line ? <p className="text-sm">{line.pattern_code} · {layoutText(line.layout)}</p> : <PatternFields opts={opts} value={p} onChange={setP} onSynced={() => void refresh()} />}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Moulds planned"><Input inputMode="numeric" value={moulds} onChange={(e) => setMoulds(e.target.value)} /></Field>
          <Field label="Note (optional)" className="sm:col-span-2"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        </div>
        <ErrorText>{save.error}</ErrorText>
      </div>
    </Modal>
  );
}

// ---- pouring exception ----
export function ExceptionForm({ open, onClose, onSaved, date, heat, exc, pours = [], known = [] }: { open: boolean; onClose: () => void; onSaved: (r: Saved) => void; date: string; heat?: FixedHeat; exc?: Exc; pours?: Pour[]; known?: string[] }) {
  const { opts, error: optErr } = useOptions(heat?.date ?? date, open);
  const [h, setH] = useState<HeatValue>(emptyHeat());
  const [v, setV] = useState({ reason: "", note: "", moulds_affected: "0", pour_id: "" });
  const save = useAction();
  useEffect(() => {
    if (!open) return;
    save.setError(undefined);
    setH(emptyHeat());
    setV(exc ? { reason: exc.reason, note: exc.note, moulds_affected: String(exc.moulds_affected), pour_id: exc.pour_id ?? "" } : { reason: "", note: "", moulds_affected: "0", pour_id: "" });
  }, [open, exc]); // eslint-disable-line react-hooks/exhaustive-deps
  const reasons = [...new Set([...(opts?.reasons ?? []), ...(v.reason ? [v.reason] : [])])];
  const fixed = exc ?? heat;
  const submit = () =>
    save.run(async () => {
      const body = exc ? { id: exc.id, ...v } : { ...(heat ?? heatBody(h, date)), ...v };
      const r = await api<Saved>("exceptions.save", body);
      toast.success("Exception recorded");
      onSaved(r);
    });
  return (
    <Modal open={open} onClose={onClose} title={exc ? "Edit pouring exception" : "Pouring exception"} wide footer={<><Button tone="outline" onClick={onClose}>Cancel</Button><Button disabled={save.busy} onClick={() => void submit()}>Save</Button></>}>
      <div className="space-y-3">
        <ErrorText>{optErr}</ErrorText>
        {fixed ? <HeatLine heat={fixed} /> : <HeatFields opts={opts} value={h} onChange={setH} known={known} />}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="What happened">
            <Select value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })}>
              <option value="">Pick…</option>
              {reasons.map((r) => <option key={r}>{r}</option>)}
            </Select>
          </Field>
          <Field label="Moulds affected"><Input inputMode="numeric" value={v.moulds_affected} onChange={(e) => setV({ ...v, moulds_affected: e.target.value })} /></Field>
          {fixed && pours.length > 0 && (
            <Field label="Pour line (optional)">
              <Select value={v.pour_id} onChange={(e) => setV({ ...v, pour_id: e.target.value })}>
                <option value="">The whole heat</option>
                {pours.map((p) => <option key={p.pour_id} value={p.pour_id}>{p.pour_id} · {p.pattern_code}</option>)}
              </Select>
            </Field>
          )}
          <Field label="Note" className="sm:col-span-3"><Textarea value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} placeholder="What happened and what was done" /></Field>
        </div>
        <ErrorText>{save.error}</ErrorText>
      </div>
    </Modal>
  );
}

/** Ask for a reason (delete a pour, reopen a heat, close with differences). */
export function ReasonModal({ open, title, label, action, onClose, onDone, required = true, children, danger }: { open: boolean; title: string; label: string; action: string; onClose: () => void; onDone: (note: string) => Promise<void>; required?: boolean; children?: ReactNode; danger?: boolean }) {
  const [note, setNote] = useState("");
  const run = useAction();
  useEffect(() => {
    if (open) {
      setNote("");
      run.setError(undefined);
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Modal open={open} onClose={onClose} title={title} footer={<><Button tone="outline" onClick={onClose}>Cancel</Button><Button tone={danger ? "danger" : "primary"} disabled={run.busy || (required && !note.trim())} onClick={() => void run.run(() => onDone(note))}>{action}</Button></>}>
      <div className="space-y-3">
        {children}
        <Field label={label}><Textarea value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <ErrorText>{run.error}</ErrorText>
      </div>
    </Modal>
  );
}
