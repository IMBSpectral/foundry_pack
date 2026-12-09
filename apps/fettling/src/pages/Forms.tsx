import { useEffect, useState } from "react";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { Badge, Button, ErrorText, Field, Input, Modal, Select, Textarea, useAction } from "@/kit/ui";
import { isoToLocal, isShotBlast } from "@/lib/model";
import { useOptions, usePlant } from "./Common";
import type { CastingLot, LotInfo, Rec } from "./types";

type RejectLine = { reason: string; pieces: string };
type Values = {
  pieces_in: string;
  operations: string[];
  shot_machine: string;
  shot_cycle: string;
  cleaned_pieces: string;
  rejects: RejectLine[];
  operator: string;
  workstation: string;
  start: string;
  end: string;
  notes: string;
};
const blank = (): Values => ({ pieces_in: "", operations: [], shot_machine: "", shot_cycle: "", cleaned_pieces: "", rejects: [], operator: "", workstation: "", start: "", end: "", notes: "" });
const n = (v: string) => (Number.isInteger(Number(v)) && v.trim() !== "" ? Number(v) : 0);

export function RecordForm({ open, onClose, onSaved, lot: given, rec }: { open: boolean; onClose: () => void; onSaved: (id: string) => void; lot?: CastingLot; rec?: Rec }) {
  const { tz } = usePlant();
  const { opts, error: optErr } = useOptions(open);
  const [mode, setMode] = useState<"recovery" | "typed">("recovery");
  const [lot, setLot] = useState<CastingLot | null>(null);
  const [find, setFind] = useState("");
  const [typed, setTyped] = useState({ lot_id: "", part_no: "", heat_no: "" });
  const [v, setV] = useState<Values>(blank());
  const save = useAction();
  const look = useAction();
  const canType = !!opts && !opts.requireLotLink;

  useEffect(() => {
    if (!open) return;
    save.setError(undefined);
    look.setError(undefined);
    setFind("");
    setMode("recovery");
    setLot(given ?? null);
    setTyped({ lot_id: rec?.lot_id ?? "", part_no: rec?.part_no ?? "", heat_no: rec?.heat_no ?? "" });
    setV(
      rec
        ? {
            pieces_in: String(rec.pieces_in),
            operations: rec.operations,
            shot_machine: rec.shot_machine,
            shot_cycle: rec.shot_cycle,
            cleaned_pieces: String(rec.cleaned_pieces),
            rejects: rec.rejects.map((r) => ({ reason: r.reason, pieces: String(r.pieces) })),
            operator: rec.operator,
            workstation: rec.workstation,
            start: isoToLocal(rec.start_at, tz),
            end: isoToLocal(rec.end_at, tz),
            notes: rec.notes,
          }
        : { ...blank(), pieces_in: given ? String(given.available) : "" },
    );
  }, [open, given, rec]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (open && !given && !rec && opts && !opts.recoveryConnected && canType) setMode("typed");
  }, [open, given, rec, opts, canType]);

  const set = (k: keyof Values) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const setRej = (i: number, p: Partial<RejectLine>) => setV({ ...v, rejects: v.rejects.map((r, j) => (j === i ? { ...r, ...p } : r)) });
  const toggleOp = (op: string, on: boolean) => setV({ ...v, operations: on ? [...v.operations, op] : v.operations.filter((o) => o !== op) });
  const shot = v.operations.some(isShotBlast);
  const rejected = v.rejects.reduce((s, r) => s + n(r.pieces), 0);
  const inWork = n(v.pieces_in) - n(v.cleaned_pieces) - rejected;
  const ops = [...new Set([...(opts?.operations ?? []), ...v.operations])];
  const machines = [...new Set([...(opts?.machines ?? []), ...(v.shot_machine ? [v.shot_machine] : [])])];
  const reasons = opts?.reasons ?? [];

  const lookUp = () =>
    look.run(async () => {
      const r = await api<LotInfo>("lot.get", { lot_id: find });
      if (!r.connected) throw new Error("Shakeout & Recovery isn't connected. Type the lot instead.");
      if (r.error) throw new Error(`Shakeout & Recovery couldn't be reached (${r.error}). Try again or type the lot.`);
      if (!r.lot) throw new Error(`Shakeout & Recovery has no casting lot ${find}.`);
      setLot(r.lot);
      setV((x) => ({ ...x, pieces_in: x.pieces_in || String(r.lot!.available) }));
    });

  const submit = () =>
    save.run(async () => {
      const body = { ...v, rejects: v.rejects.filter((r) => r.reason || r.pieces.trim()) };
      if (rec) {
        const r = await api<{ record_id: string }>("records.update", { id: rec.id, ...body, ...(rec.typed ? { part_no: typed.part_no, heat_no: typed.heat_no } : {}) });
        toast.success(`${r.record_id} saved`);
        onSaved(r.record_id);
        return;
      }
      if (mode === "recovery" && !lot) throw new Error("Find the casting lot first.");
      const r = await api<{ record_id: string }>("records.create", mode === "recovery" ? { mode, lot_id: lot!.lot_id, ...body } : { mode, ...typed, ...body });
      toast.success(`${r.record_id} recorded`);
      onSaved(r.record_id);
    });

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={rec ? `Edit ${rec.record_id}` : "Record fettling"}
      footer={
        <>
          <Button tone="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={save.busy} onClick={() => void submit()}>{rec ? "Save" : "Record"}</Button>
        </>
      }
    >
      <div className="space-y-3">
        <ErrorText>{optErr}</ErrorText>
        {rec ? (
          <div className="space-y-2 rounded-md border p-3 text-sm">
            <p>Casting lot <span className="font-medium">{rec.lot_id}</span> {rec.typed && <Badge tone="warn">Typed</Badge>} · part {rec.part_no}</p>
            {rec.typed && (
              <div className="grid gap-2 sm:grid-cols-2">
                <Field label="Part number"><Input value={typed.part_no} onChange={(e) => setTyped({ ...typed, part_no: e.target.value })} /></Field>
                <Field label="Heat (optional)"><Input value={typed.heat_no} onChange={(e) => setTyped({ ...typed, heat_no: e.target.value })} /></Field>
              </div>
            )}
          </div>
        ) : (
          <>
            {!given && (
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <label className="flex items-center gap-1"><input type="radio" checked={mode === "recovery"} disabled={!opts?.recoveryConnected} onChange={() => setMode("recovery")} /> Lot from Shakeout & Recovery</label>
                {canType && <label className="flex items-center gap-1"><input type="radio" checked={mode === "typed"} onChange={() => setMode("typed")} /> Type the lot</label>}
                {opts && !opts.recoveryConnected && <span className="text-muted-foreground">Shakeout & Recovery isn't connected{canType ? "; type the lot, part and pieces in." : ", and Settings say lots must come from it."}</span>}
              </div>
            )}
            {mode === "recovery" ? (
              <>
                {!given && (
                  <div className="flex items-end gap-2">
                    <Field label="Casting lot ID" className="flex-1"><Input value={find} onChange={(e) => setFind(e.target.value)} placeholder="CL-20261210-001" /></Field>
                    <Button tone="outline" disabled={look.busy || !find.trim()} onClick={() => void lookUp()}>Find</Button>
                  </div>
                )}
                <ErrorText>{look.error}</ErrorText>
                {lot && (
                  <div className="rounded-md border p-3 text-sm">
                    <p><span className="font-medium">{lot.lot_id}</span> · part <span className="font-medium">{lot.part_no}</span> · heat {lot.heat_no} · pour {lot.pour_id}</p>
                    <p className="text-xs text-muted-foreground">Recovered {lot.recovered_pieces} · already taken by fettling {lot.taken} · <span className="font-medium text-foreground">{lot.available} left</span></p>
                  </div>
                )}
              </>
            ) : (
              <>
                <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">Typed: not checked against Shakeout & Recovery. The record is marked "typed".</p>
                <div className="grid gap-2 sm:grid-cols-3">
                  <Field label="Casting lot ID"><Input value={typed.lot_id} onChange={(e) => setTyped({ ...typed, lot_id: e.target.value })} placeholder="CL-20261210-001" /></Field>
                  <Field label="Part number"><Input value={typed.part_no} onChange={(e) => setTyped({ ...typed, part_no: e.target.value })} placeholder="PN-1001" /></Field>
                  <Field label="Heat (optional)"><Input value={typed.heat_no} onChange={(e) => setTyped({ ...typed, heat_no: e.target.value })} placeholder="H-4001" /></Field>
                </div>
              </>
            )}
          </>
        )}

        <div className="rounded-md border p-3">
          <p className="mb-1 text-xs font-medium text-muted-foreground">Operations done</p>
          <div className="flex flex-wrap gap-3 text-sm">
            {ops.map((op) => (
              <label key={op} className="flex items-center gap-1"><input type="checkbox" checked={v.operations.includes(op)} onChange={(e) => toggleOp(op, e.target.checked)} /> {op}</label>
            ))}
          </div>
          {shot && (
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <Field label="Shot-blast machine">
                {machines.length ? (
                  <Select value={v.shot_machine} onChange={set("shot_machine")}>
                    <option value="">Pick…</option>
                    {machines.map((m) => <option key={m}>{m}</option>)}
                  </Select>
                ) : (
                  <Input value={v.shot_machine} onChange={set("shot_machine")} />
                )}
              </Field>
              <Field label="Cycle / batch (optional)"><Input value={v.shot_cycle} onChange={set("shot_cycle")} placeholder="Cycle 3" /></Field>
            </div>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Pieces in" hint={lot && !rec ? `At most ${lot.available}.` : undefined}><Input inputMode="numeric" value={v.pieces_in} onChange={set("pieces_in")} /></Field>
          <Field label="Cleaned pieces"><Input inputMode="numeric" value={v.cleaned_pieces} onChange={set("cleaned_pieces")} /></Field>
          <div className={`text-xs sm:pt-5 ${inWork < 0 ? "text-red-700" : "text-muted-foreground"}`}>
            Rejected {rejected} · {inWork < 0 ? `${-inWork} more out than in` : `${inWork} still in work`}
          </div>
        </div>
        <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">Rejected pieces</p>
          {v.rejects.map((r, i) => (
            <div key={i} className="flex gap-2">
              <Select value={r.reason} onChange={(e) => setRej(i, { reason: e.target.value })}>
                <option value="">Reason…</option>
                {[...new Set([...reasons, ...(r.reason ? [r.reason] : [])])].map((x) => <option key={x}>{x}</option>)}
              </Select>
              <Input inputMode="numeric" value={r.pieces} onChange={(e) => setRej(i, { pieces: e.target.value })} className="w-24" placeholder="Pieces" aria-label="Pieces" />
              <Button type="button" tone="ghost" size="sm" onClick={() => setV({ ...v, rejects: v.rejects.filter((_, j) => j !== i) })}>✕</Button>
            </div>
          ))}
          <Button type="button" tone="outline" size="sm" onClick={() => setV({ ...v, rejects: [...v.rejects, { reason: "", pieces: "" }] })}>Add rejected pieces</Button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Operator"><Input value={v.operator} onChange={set("operator")} placeholder="Team A" /></Field>
          <Field label="Workstation (optional)"><Input value={v.workstation} onChange={set("workstation")} placeholder="Grinding bay 2" /></Field>
          <Field label="Start (plant time)"><Input type="datetime-local" value={v.start} onChange={set("start")} /></Field>
          <Field label="End (plant time)" hint="The record's day is taken from the end time (or start, or now)."><Input type="datetime-local" value={v.end} onChange={set("end")} /></Field>
          <Field label="Notes" className="sm:col-span-2"><Textarea value={v.notes} onChange={set("notes")} className="min-h-[48px]" /></Field>
        </div>
        <ErrorText>{save.error}</ErrorText>
      </div>
    </Modal>
  );
}
