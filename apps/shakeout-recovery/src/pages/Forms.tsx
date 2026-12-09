import { useEffect, useState } from "react";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, ErrorText, Field, Input, Modal, Select, Textarea, useAction } from "@/kit/ui";
import { isoToLocal } from "@/lib/model";
import { useOptions, usePlant } from "./Common";
import type { Lot, Pour } from "./types";

// ---- counts of one lot ----
type RejectLine = { reason: string; pieces: string };
export type Counts = { recovered_pieces: string; rejects: RejectLine[]; sand_kg: string; notes: string; override_reason: string };
const blankCounts = (): Counts => ({ recovered_pieces: "", rejects: [], sand_kg: "", notes: "", override_reason: "" });
const n = (v: string) => (Number.isInteger(Number(v)) && v.trim() !== "" ? Number(v) : 0);
const countsBody = (v: Counts) => ({ ...v, rejects: v.rejects.filter((r) => r.reason || r.pieces.trim()) });

function CountFields({ value, onChange, reasons, cap, estimate, estimateLabel }: { value: Counts; onChange: (v: Counts) => void; reasons: string[]; cap: number | null; estimate: number | null; estimateLabel: string }) {
  const { can } = useSession();
  const set = (p: Partial<Counts>) => onChange({ ...value, ...p });
  const setRej = (i: number, p: Partial<RejectLine>) => set({ rejects: value.rejects.map((r, j) => (j === i ? { ...r, ...p } : r)) });
  const rejected = value.rejects.reduce((s, r) => s + n(r.pieces), 0);
  const found = n(value.recovered_pieces) + rejected;
  const over = cap !== null && found > cap ? found - cap : 0;
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-3">
        <Field label="Recovered pieces (counted)" hint="Good castings counted after shakeout.">
          <Input inputMode="numeric" value={value.recovered_pieces} onChange={(e) => set({ recovered_pieces: e.target.value })} />
        </Field>
        <Field label="Sand recovered, kg (optional)">
          <Input inputMode="numeric" value={value.sand_kg} onChange={(e) => set({ sand_kg: e.target.value })} />
        </Field>
        <div className="text-xs text-muted-foreground sm:pt-5">
          {estimate !== null && <p>{estimateLabel}: <span className="font-medium text-foreground">{estimate.toLocaleString()}</span> (estimate)</p>}
          {cap !== null && <p>Most the moulds can hold: {cap.toLocaleString()}</p>}
          <p>Counted: {found.toLocaleString()} ({rejected} rejected)</p>
        </div>
      </div>
      <div className="space-y-1">
        <p className="text-xs font-medium text-muted-foreground">Rejected pieces (visible defects or damage)</p>
        {value.rejects.map((r, i) => (
          <div key={i} className="flex gap-2">
            <Select value={r.reason} onChange={(e) => setRej(i, { reason: e.target.value })}>
              <option value="">Reason…</option>
              {[...new Set([...reasons, ...(r.reason ? [r.reason] : [])])].map((x) => <option key={x}>{x}</option>)}
            </Select>
            <Input inputMode="numeric" value={r.pieces} onChange={(e) => setRej(i, { pieces: e.target.value })} className="w-24" aria-label="Pieces" placeholder="Pieces" />
            <Button type="button" tone="ghost" size="sm" onClick={() => set({ rejects: value.rejects.filter((_, j) => j !== i) })}>✕</Button>
          </div>
        ))}
        <Button type="button" tone="outline" size="sm" onClick={() => set({ rejects: [...value.rejects, { reason: "", pieces: "" }] })}>Add rejected pieces</Button>
      </div>
      {over > 0 && (
        <div className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
          {over} more piece(s) than the moulds can hold (moulds × cavities). Recount.
          {can("lots.approve") ? (
            <Field label="Or allow it: why is the count higher?" className="mt-2">
              <Input value={value.override_reason} onChange={(e) => set({ override_reason: e.target.value })} placeholder="e.g. pour record short by 2 moulds" />
            </Field>
          ) : (
            <span> Only a manager can allow a higher count.</span>
          )}
        </div>
      )}
      <Field label="Notes"><Textarea value={value.notes} onChange={(e) => set({ notes: e.target.value })} className="min-h-[48px]" /></Field>
    </div>
  );
}

// ---- shake out a pour: one lot per part line ----
type TypedLine = { part_no: string; estimated_pieces: string; mould_count: string };
type Common = { shakeout: string; operator: string };

export function ShakeoutForm({ open, onClose, onSaved, pour: given }: { open: boolean; onClose: () => void; onSaved: () => void; pour?: Pour }) {
  const { opts, error: optErr } = useOptions(open);
  const [mode, setMode] = useState<"pouring" | "typed">("pouring");
  const [pour, setPour] = useState<Pour | null>(null);
  const [find, setFind] = useState("");
  const [typed, setTyped] = useState({ pour_id: "", heat_no: "", pattern_code: "" });
  const [tLines, setTLines] = useState<TypedLine[]>([{ part_no: "", estimated_pieces: "", mould_count: "" }]);
  const [counts, setCounts] = useState<Counts[]>([]);
  const [pick, setPick] = useState<boolean[]>([]);
  const [common, setCommon] = useState<Common>({ shakeout: "", operator: "" });
  const save = useAction();
  const look = useAction();
  const reasons = opts?.reasons ?? [];
  const canType = !!opts && !opts.requirePourLink;

  const usePour = (p: Pour | null) => {
    setPour(p);
    setCounts((p?.lines ?? []).map(() => blankCounts()));
    setPick((p?.lines ?? []).map((l) => !l.lot_id));
  };
  useEffect(() => {
    if (!open) return;
    save.setError(undefined);
    look.setError(undefined);
    setFind("");
    setTyped({ pour_id: "", heat_no: "", pattern_code: "" });
    setTLines([{ part_no: "", estimated_pieces: "", mould_count: "" }]);
    setCommon({ shakeout: "", operator: "" });
    setMode("pouring");
    usePour(given ?? null);
  }, [open, given]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (open && !given && opts && !opts.pouringConnected && canType) setMode("typed");
  }, [open, given, opts, canType]);

  const lookUp = () =>
    look.run(async () => {
      const r = await api<{ connected: boolean; error: string | null; pour: Pour | null }>("pour.get", { pour_id: find });
      if (!r.connected) throw new Error("Pouring isn't connected. Type the pour instead.");
      if (r.error) throw new Error(`Pouring couldn't be reached (${r.error}). Try again or type the pour.`);
      if (!r.pour) throw new Error(`Pouring has no pour record ${find}.`);
      usePour(r.pour);
    });

  const submit = () =>
    save.run(async () => {
      let body: Record<string, unknown>;
      if (mode === "pouring") {
        if (!pour) throw new Error("Pick a pour record first.");
        const lines = pour.lines.map((l, i) => ({ part_no: l.part_no, ...countsBody(counts[i] ?? blankCounts()) })).filter((_, i) => pick[i] && !pour.lines[i].lot_id);
        body = { mode, pour_id: pour.pour_id, lines, ...common };
      } else {
        body = { mode, ...typed, lines: tLines.map((l, i) => ({ ...l, ...countsBody(counts[i] ?? blankCounts()) })), ...common };
      }
      const r = await api<{ lot_ids: string[] }>("lots.create", body);
      toast.success(`Casting lot${r.lot_ids.length > 1 ? "s" : ""} ${r.lot_ids.join(", ")} recorded`);
      onSaved();
    });

  const setCount = (i: number) => (v: Counts) =>
    setCounts((cs) => {
      const next = [...cs];
      next[i] = v;
      return next;
    });
  const setTLine = (i: number, p: Partial<TypedLine>) => setTLines(tLines.map((l, j) => (j === i ? { ...l, ...p } : l)));

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={pour ? `Shake out ${pour.pour_id}` : "Record shakeout"}
      footer={
        <>
          <Button tone="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={save.busy || (mode === "pouring" && (!pour || !pick.some((p, i) => p && !pour.lines[i]?.lot_id)))} onClick={() => void submit()}>Make casting lot(s)</Button>
        </>
      }
    >
      <div className="space-y-3">
        <ErrorText>{optErr}</ErrorText>
        {!given && (
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="flex items-center gap-1"><input type="radio" checked={mode === "pouring"} disabled={!opts?.pouringConnected} onChange={() => setMode("pouring")} /> From Pouring</label>
            {canType && <label className="flex items-center gap-1"><input type="radio" checked={mode === "typed"} onChange={() => setMode("typed")} /> Type the pour</label>}
            {opts && !opts.pouringConnected && <span className="text-muted-foreground">Pouring isn't connected{canType ? "; type the pour, heat, pattern and estimate." : ", and Settings say lots must come from it."}</span>}
          </div>
        )}

        {mode === "pouring" ? (
          <>
            {!given && (
              <div className="flex items-end gap-2">
                <Field label="Pour record ID" className="flex-1"><Input value={find} onChange={(e) => setFind(e.target.value)} placeholder="PR-20261210-001" /></Field>
                <Button tone="outline" disabled={look.busy || !find.trim()} onClick={() => void lookUp()}>Find</Button>
              </div>
            )}
            <ErrorText>{look.error}</ErrorText>
            {pour && (
              <>
                <div className="rounded-md border p-3 text-sm">
                  <p>
                    <span className="font-medium">{pour.pour_id}</span> · poured {pour.date} · heat {pour.heat_no}{pour.furnace ? ` (${pour.furnace})` : ""} · pattern {pour.pattern_code}{" "}
                    {pour.pair_group_id && <Badge tone="info">Pair {pour.pair_group_id}</Badge>}
                  </p>
                  <p className="text-xs text-muted-foreground">{pour.moulds_poured} moulds poured. One casting lot is made for each part.</p>
                </div>
                {pour.lines.map((l, i) => (
                  <div key={l.part_no} className="space-y-2 rounded-md border p-3">
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={!!pick[i] && !l.lot_id} disabled={!!l.lot_id} onChange={(e) => setPick(pick.map((p, j) => (j === i ? e.target.checked : p)))} />
                      <span className="font-medium">{l.part_no}</span>
                      <span className="text-xs text-muted-foreground">×{l.cavities} per mould</span>
                      {l.lot_id && <Badge tone="good">Already lot {l.lot_id}</Badge>}
                    </label>
                    {!l.lot_id && pick[i] && (
                      <CountFields value={counts[i] ?? blankCounts()} onChange={setCount(i)} reasons={reasons} cap={pour.moulds_poured * l.cavities} estimate={l.estimated_pieces} estimateLabel="Estimated pieces from Pouring" />
                    )}
                  </div>
                ))}
              </>
            )}
          </>
        ) : (
          <>
            <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">Typed: not checked against Pouring. These lots are marked "typed".</p>
            <div className="grid gap-2 sm:grid-cols-3">
              <Field label="Pour record ID"><Input value={typed.pour_id} onChange={(e) => setTyped({ ...typed, pour_id: e.target.value })} placeholder="PR-20261210-001" /></Field>
              <Field label="Heat number"><Input value={typed.heat_no} onChange={(e) => setTyped({ ...typed, heat_no: e.target.value })} placeholder="H-4001" /></Field>
              <Field label="Pattern"><Input value={typed.pattern_code} onChange={(e) => setTyped({ ...typed, pattern_code: e.target.value })} placeholder="PT-101" /></Field>
            </div>
            {tLines.map((l, i) => (
              <div key={i} className="space-y-2 rounded-md border p-3">
                <div className="grid gap-2 sm:grid-cols-4">
                  <Field label="Part number"><Input value={l.part_no} onChange={(e) => setTLine(i, { part_no: e.target.value })} placeholder="PN-1001" /></Field>
                  <Field label="Estimated pieces (estimate)" hint="Moulds × cavities."><Input inputMode="numeric" value={l.estimated_pieces} onChange={(e) => setTLine(i, { estimated_pieces: e.target.value })} /></Field>
                  <Field label="Moulds poured (optional)"><Input inputMode="numeric" value={l.mould_count} onChange={(e) => setTLine(i, { mould_count: e.target.value })} /></Field>
                  {tLines.length > 1 && <Button type="button" tone="ghost" size="sm" className="self-end" onClick={() => { setTLines(tLines.filter((_, j) => j !== i)); setCounts(counts.filter((_, j) => j !== i)); }}>Remove part</Button>}
                </div>
                <CountFields value={counts[i] ?? blankCounts()} onChange={setCount(i)} reasons={reasons} cap={l.estimated_pieces.trim() ? n(l.estimated_pieces) : null} estimate={null} estimateLabel="" />
              </div>
            ))}
            {tLines.length < 6 && <Button type="button" tone="outline" size="sm" onClick={() => setTLines([...tLines, { part_no: "", estimated_pieces: "", mould_count: "" }])}>Add a part (pair pattern)</Button>}
          </>
        )}

        <div className="grid gap-2 sm:grid-cols-2">
          <Field label="Shakeout time (plant time)" hint="Leave empty for now."><Input type="datetime-local" value={common.shakeout} onChange={(e) => setCommon({ ...common, shakeout: e.target.value })} /></Field>
          <Field label="Operator / team"><Input value={common.operator} onChange={(e) => setCommon({ ...common, operator: e.target.value })} placeholder="Team A" /></Field>
        </div>
        <ErrorText>{save.error}</ErrorText>
      </div>
    </Modal>
  );
}

// ---- correct an open lot ----
export function LotEditForm({ open, lot, onClose, onSaved }: { open: boolean; lot: Lot; onClose: () => void; onSaved: () => void }) {
  const { tz } = usePlant();
  const { opts, error: optErr } = useOptions(open);
  const [v, setV] = useState<Counts>(blankCounts());
  const [t, setT] = useState({ estimated_pieces: "", mould_count: "", heat_no: "", pattern_code: "", operator: "", shakeout: "" });
  const save = useAction();
  useEffect(() => {
    if (!open) return;
    save.setError(undefined);
    setV({ recovered_pieces: String(lot.recovered_pieces), rejects: lot.rejects.map((r) => ({ reason: r.reason, pieces: String(r.pieces) })), sand_kg: lot.sand_kg === null ? "" : String(lot.sand_kg), notes: lot.notes, override_reason: lot.override_reason });
    setT({ estimated_pieces: String(lot.estimated_pieces), mould_count: lot.mould_count === null ? "" : String(lot.mould_count), heat_no: lot.heat_no, pattern_code: lot.pattern_code, operator: lot.operator, shakeout: isoToLocal(lot.shakeout_at, tz) });
  }, [open, lot]); // eslint-disable-line react-hooks/exhaustive-deps
  const cap = lot.typed ? n(t.estimated_pieces) : lot.cap;
  const submit = () =>
    save.run(async () => {
      const body: Record<string, unknown> = { id: lot.id, ...countsBody(v), operator: t.operator, shakeout: t.shakeout };
      if (lot.typed) Object.assign(body, { estimated_pieces: t.estimated_pieces, mould_count: t.mould_count, heat_no: t.heat_no, pattern_code: t.pattern_code });
      await api("lots.update", body);
      toast.success(`${lot.lot_id} saved`);
      onSaved();
    });
  return (
    <Modal open={open} onClose={onClose} wide title={`Correct ${lot.lot_id}`} footer={<><Button tone="outline" onClick={onClose}>Cancel</Button><Button disabled={save.busy} onClick={() => void submit()}>Save</Button></>}>
      <div className="space-y-3">
        <ErrorText>{optErr}</ErrorText>
        <p className="text-sm">
          <span className="font-medium">{lot.part_no}</span> · pour {lot.pour_id} · heat {lot.heat_no} · pattern {lot.pattern_code} {lot.typed && <Badge tone="warn">Typed</Badge>}
        </p>
        {lot.typed && (
          <div className="grid gap-2 sm:grid-cols-4">
            <Field label="Heat number"><Input value={t.heat_no} onChange={(e) => setT({ ...t, heat_no: e.target.value })} /></Field>
            <Field label="Pattern"><Input value={t.pattern_code} onChange={(e) => setT({ ...t, pattern_code: e.target.value })} /></Field>
            <Field label="Estimated pieces (estimate)"><Input inputMode="numeric" value={t.estimated_pieces} onChange={(e) => setT({ ...t, estimated_pieces: e.target.value })} /></Field>
            <Field label="Moulds poured (optional)"><Input inputMode="numeric" value={t.mould_count} onChange={(e) => setT({ ...t, mould_count: e.target.value })} /></Field>
          </div>
        )}
        <CountFields value={v} onChange={setV} reasons={opts?.reasons ?? []} cap={cap} estimate={lot.typed ? null : lot.estimated_pieces} estimateLabel="Estimated pieces from Pouring" />
        <div className="grid gap-2 sm:grid-cols-2">
          <Field label="Shakeout time (plant time)"><Input type="datetime-local" value={t.shakeout} onChange={(e) => setT({ ...t, shakeout: e.target.value })} /></Field>
          <Field label="Operator / team"><Input value={t.operator} onChange={(e) => setT({ ...t, operator: e.target.value })} /></Field>
        </div>
        <ErrorText>{save.error}</ErrorText>
      </div>
    </Modal>
  );
}
