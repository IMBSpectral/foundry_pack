import { useCallback, useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, ErrorText, Field, Input, Modal, Select, Textarea, useAction } from "@/kit/ui";
import { isoToLocal } from "@/lib/model";
import { LinkNote, needBadge, processLabel, usePlant } from "./Common";
import type { Batch, Options } from "./types";

/** Furnaces, cycles and recent casting lots. Loaded when a form opens. */
export function useOptions(open: boolean) {
  const [opts, setOpts] = useState<Options>();
  const load = useAction();
  const refresh = useCallback(() => load.run(async () => setOpts(await api<Options>("options"))), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (open) void refresh();
  }, [open, refresh]);
  return { opts, error: load.error, refresh };
}

type Line = { lot_id: string; part_no: string; pieces: string; weight_kg: string };
const blankLine = (): Line => ({ lot_id: "", part_no: "", pieces: "", weight_kg: "" });

// ---- load / edit a batch ----
export function BatchForm({ open, onClose, onSaved, date, batch }: { open: boolean; onClose: () => void; onSaved: (batchId: string) => void; date: string; batch?: Batch }) {
  const { opts, error: optErr, refresh } = useOptions(open);
  const { can } = useSession();
  const [v, setV] = useState({ date, furnace: "", cycle: "", notes: "" });
  const [lines, setLines] = useState<Line[]>([blankLine()]);
  const save = useAction();
  const sync = useAction();
  useEffect(() => {
    if (!open) return;
    save.setError(undefined);
    setV(batch ? { date: batch.date, furnace: batch.furnace, cycle: batch.cycle, notes: batch.notes } : { date, furnace: "", cycle: "", notes: "" });
    setLines(batch ? batch.lots.map((l) => ({ lot_id: l.lot_id, part_no: l.part_no, pieces: String(l.pieces), weight_kg: l.weight_kg === null ? "" : String(l.weight_kg) })) : [blankLine()]);
  }, [open, batch, date]); // eslint-disable-line react-hooks/exhaustive-deps
  const setLine = (i: number, p: Partial<Line>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const cycle = opts?.cycles.find((c) => c.name === v.cycle);
  const lotOf = (id: string) => opts?.lots.find((l) => l.lot_id.toUpperCase() === id.trim().toUpperCase());
  // Pieces this batch already holds count as free again while it's being edited.
  const own = (id: string) => batch?.lots.find((l) => l.lot_id.toUpperCase() === id.trim().toUpperCase() && l.from_link)?.pieces ?? 0;
  const furnaces = [...new Set([...(opts?.furnaces ?? []), ...(batch ? [batch.furnace] : [])])];
  const cycles = opts?.cycles.map((c) => c.name) ?? [];
  const total = lines.reduce((s, l) => s + (Number(l.pieces) || 0), 0);
  const submit = () =>
    save.run(async () => {
      const body = {
        ...(batch ? { batch_id: batch.batch_id } : { date: v.date }),
        furnace: v.furnace,
        cycle: v.cycle,
        notes: v.notes,
        lots: lines.filter((l) => l.lot_id.trim()).map((l) => ({ lot_id: l.lot_id.trim(), part_no: l.part_no.trim(), pieces: l.pieces, weight_kg: l.weight_kg })),
      };
      const r = await api<{ batch_id: string }>("batches.save", body);
      toast.success(batch ? `${r.batch_id} saved` : `${r.batch_id} loaded`);
      onSaved(r.batch_id);
    });
  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={batch ? `Edit ${batch.batch_id}` : "Load a treatment batch"}
      footer={
        <>
          <Button tone="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={save.busy} onClick={() => void submit()}>{batch ? "Save" : "Load batch"}</Button>
        </>
      }
    >
      <div className="space-y-3">
        <ErrorText>{optErr}</ErrorText>
        <div className="grid gap-3 sm:grid-cols-3">
          {!batch && <Field label="Production date"><Input type="date" value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} /></Field>}
          <Field label="Furnace">
            <Select value={v.furnace} onChange={(e) => setV({ ...v, furnace: e.target.value })}>
              <option value="">Pick…</option>
              {furnaces.map((f) => <option key={f}>{f}</option>)}
            </Select>
          </Field>
          <Field label="Cycle recipe">
            <Select value={v.cycle} onChange={(e) => setV({ ...v, cycle: e.target.value })}>
              <option value="">Pick…</option>
              {[...new Set([...cycles, ...(batch ? [batch.cycle] : [])])].map((c) => <option key={c}>{c}</option>)}
            </Select>
          </Field>
        </div>
        {cycle && (
          <p className="rounded-md bg-muted px-3 py-2 text-xs">
            <span className="font-medium">{processLabel(cycle.process)}</span> · {cycle.temp_c} °C · soak {cycle.soak_min} min · {cycle.cooling}
          </p>
        )}

        <div className="space-y-2 rounded-md border p-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-medium">Casting lots</span>
            <LinkNote name="Shakeout & Recovery" s={opts?.recovery} />
            <LinkNote name="Fettling" s={opts?.fettling} />
            <span className="flex-1" />
            {opts?.parts.connected && can("treatment.edit") && (
              <Button type="button" size="sm" tone="ghost" disabled={sync.busy} onClick={() => void sync.run(async () => { await api("parts.sync"); toast.success("Part routes refreshed"); await refresh(); })}>Refresh parts</Button>
            )}
          </div>
          {opts && !opts.recovery.connected && <p className="text-xs text-muted-foreground">{opts.requireLotLink ? "Settings say lots must come from Shakeout & Recovery, so nothing can be loaded until it's connected." : "Type each lot ID, its part number and pieces."}</p>}
          <datalist id="lot-ids">{opts?.lots.filter((l) => (l.available ?? 1) > 0 || own(l.lot_id)).map((l) => <option key={l.lot_id} value={l.lot_id}>{`${l.part_no} · ${l.available === null ? "?" : l.available + own(l.lot_id)} free`}</option>)}</datalist>
          {lines.map((l, i) => {
            const o = lotOf(l.lot_id);
            const free = o && o.available !== null ? o.available + own(l.lot_id) : null;
            const over = free !== null && Number(l.pieces) > free;
            return (
              <div key={i} className="space-y-1 rounded border p-2">
                <div className="flex flex-wrap gap-2">
                  <Input value={l.lot_id} onChange={(e) => setLine(i, { lot_id: e.target.value })} list="lot-ids" placeholder="Lot ID (CL-20261210-001)" className="w-56" />
                  {o ? (
                    <span className="self-center text-sm">{o.part_no || "—"}</span>
                  ) : (
                    <Input value={l.part_no} onChange={(e) => setLine(i, { part_no: e.target.value })} placeholder="Part no. (PN-1001)" className="w-36" />
                  )}
                  <Input value={l.pieces} onChange={(e) => setLine(i, { pieces: e.target.value })} inputMode="numeric" placeholder="Pieces" className="w-24" />
                  <Input value={l.weight_kg} onChange={(e) => setLine(i, { weight_kg: e.target.value })} inputMode="numeric" placeholder="kg (optional)" className="w-28" />
                  {lines.length > 1 && <Button type="button" tone="ghost" size="sm" onClick={() => setLines(lines.filter((_, j) => j !== i))}>✕</Button>}
                </div>
                {o ? (
                  <p className={`text-xs ${over ? "text-red-700" : "text-muted-foreground"}`}>
                    {o.source_pieces === null ? "Pieces couldn't be worked out (Fettling couldn't be reached)." : `${o.source_pieces} ${o.source_stage === "fettling" ? "cleaned" : "recovered"} · ${o.taken - own(l.lot_id)} in other batches · ${free} free`}
                    {" "}
                    {needBadge(o.need)}
                  </p>
                ) : (
                  l.lot_id.trim() && (
                    <p className="text-xs text-muted-foreground">
                      {opts?.recovery.connected && !opts.recovery.error ? `Not among the recent lots offered here. If Shakeout & Recovery has it, its part and pieces are taken from there when you save; otherwise it is saved as a typed lot.` : <Badge tone="warn">Typed lot</Badge>}
                    </p>
                  )
                )}
              </div>
            );
          })}
          {lines.length < 50 && <Button type="button" tone="outline" size="sm" onClick={() => setLines([...lines, blankLine()])}>Add a lot</Button>}
          <p className="text-xs text-muted-foreground">{total.toLocaleString()} piece(s) in this batch.</p>
        </div>
        <Field label="Notes (optional)"><Textarea value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} /></Field>
        <ErrorText>{save.error}</ErrorText>
      </div>
    </Modal>
  );
}

// ---- complete a batch: done or failed ----
export function CompleteForm({ open, onClose, onSaved, batch }: { open: boolean; onClose: () => void; onSaved: () => void; batch: Batch }) {
  const { tz } = usePlant();
  const { me } = useSession();
  const [v, setV] = useState({ status: "done", actual_temp_c: "", actual_soak_min: "", cooling_actual: "", start: "", end: "", operator: "", note: "" });
  const save = useAction();
  useEffect(() => {
    if (!open) return;
    save.setError(undefined);
    const nowLocal = isoToLocal(new Date().toISOString(), tz);
    setV({ status: "done", actual_temp_c: "", actual_soak_min: batch.soak_min === null ? "" : String(batch.soak_min), cooling_actual: batch.cooling, start: isoToLocal(batch.start_at, tz), end: nowLocal, operator: batch.operator || me?.name || "", note: "" });
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const failed = v.status === "failed";
  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={`Complete ${batch.batch_id}`}
      footer={
        <>
          <Button tone="outline" onClick={onClose}>Cancel</Button>
          <Button tone={failed ? "danger" : "primary"} disabled={save.busy} onClick={() => void save.run(async () => { await api("batches.complete", { batch_id: batch.batch_id, ...v }); toast.success(failed ? "Batch marked failed" : "Batch done"); onSaved(); })}>
            {failed ? "Mark failed" : "Mark done"}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-sm">{batch.furnace} · {batch.cycle} ({processLabel(batch.process)} · {batch.set_temp_c ?? "—"} °C · {batch.soak_min ?? "—"} min · {batch.cooling}) · {batch.pieces.toLocaleString()} pieces</p>
        <div className="flex gap-4 text-sm">
          <label className="flex items-center gap-1"><input type="radio" checked={!failed} onChange={() => setV({ ...v, status: "done" })} /> Done: the pieces are heat-treated</label>
          <label className="flex items-center gap-1"><input type="radio" checked={failed} onChange={() => setV({ ...v, status: "failed" })} /> Failed: the pieces go back for re-treatment</label>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={failed ? "Actual temperature °C (optional)" : "Actual temperature °C"}><Input inputMode="numeric" value={v.actual_temp_c} onChange={set("actual_temp_c")} autoFocus /></Field>
          <Field label="Actual soak, minutes (optional)"><Input inputMode="numeric" value={v.actual_soak_min} onChange={set("actual_soak_min")} /></Field>
          <Field label="Cooling done (optional)"><Input value={v.cooling_actual} onChange={set("cooling_actual")} /></Field>
          <Field label="Start (plant time)"><Input type="datetime-local" value={v.start} onChange={set("start")} /></Field>
          <Field label="End (plant time)"><Input type="datetime-local" value={v.end} onChange={set("end")} /></Field>
          <Field label="Operator"><Input value={v.operator} onChange={set("operator")} /></Field>
          <Field label={failed ? "Why did it fail?" : "Note (optional)"} className="sm:col-span-3"><Textarea value={v.note} onChange={set("note")} /></Field>
        </div>
        <ErrorText>{save.error}</ErrorText>
      </div>
    </Modal>
  );
}

/** Ask for a reason (delete or reopen a batch). */
export function ReasonModal({ open, title, label, action, onClose, onDone, children, danger }: { open: boolean; title: string; label: string; action: string; onClose: () => void; onDone: (note: string) => Promise<void>; children?: ReactNode; danger?: boolean }) {
  const [note, setNote] = useState("");
  const run = useAction();
  useEffect(() => {
    if (open) {
      setNote("");
      run.setError(undefined);
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Modal open={open} onClose={onClose} title={title} footer={<><Button tone="outline" onClick={onClose}>Cancel</Button><Button tone={danger ? "danger" : "primary"} disabled={run.busy || !note.trim()} onClick={() => void run.run(() => onDone(note))}>{action}</Button></>}>
      <div className="space-y-3">
        {children}
        <Field label={label}><Textarea value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <ErrorText>{run.error}</ErrorText>
      </div>
    </Modal>
  );
}
