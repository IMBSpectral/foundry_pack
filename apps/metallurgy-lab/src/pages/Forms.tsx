import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { Button, ErrorText, Field, Input, Modal, Select, Textarea, useAction } from "@/kit/ui";
import { carbonEquivalent, type Status } from "@/lib/model";
import { LinkState, sampleLabel, useOptions, usePlant, type Equipment, type Mech, type Options, type Sample } from "./common";

const s = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v));
type FixedHeat = { heat_no: string; date: string; grade?: string };

// ---- heat picker: one of Melting's heats for the day, or typed ----
type HeatValue = { mode: "melting" | "typed"; heat_no: string; furnace: string; grade: string };
const emptyHeat = (): HeatValue => ({ mode: "melting", heat_no: "", furnace: "", grade: "" });

function HeatFields({ opts, value, onChange, known }: { opts?: Options; value: HeatValue; onChange: (v: HeatValue) => void; known: string[] }) {
  const melting = !!opts?.heatsState.connected && !opts.heatsState.error;
  const mode = melting ? value.mode : "typed";
  const set = (p: Partial<HeatValue>) => onChange({ ...value, ...p });
  const picked = opts?.heats.find((h) => h.heat_no === value.heat_no);
  const knownHere = known.find((k) => k.toUpperCase() === value.heat_no.trim().toUpperCase());
  return (
    <div className="space-y-2 rounded-md border p-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-medium">Heat</span>
        {melting ? (
          <>
            <label className="flex items-center gap-1"><input type="radio" checked={mode === "melting"} onChange={() => set({ mode: "melting", heat_no: "" })} /> From Melting</label>
            <label className="flex items-center gap-1"><input type="radio" checked={mode === "typed"} onChange={() => set({ mode: "typed", heat_no: "" })} /> Type it</label>
          </>
        ) : (
          <LinkState name="Melting" state={opts?.heatsState} />
        )}
      </div>
      {mode === "melting" ? (
        <div className="grid gap-2 sm:grid-cols-2">
          <Field label="Heat from Melting" hint={opts && !opts.heats.length ? "Melting has no heats for this day yet." : undefined}>
            <Select value={value.heat_no} onChange={(e) => set({ heat_no: e.target.value })}>
              <option value="">Pick a heat…</option>
              {opts?.heats.map((h) => <option key={h.heat_no} value={h.heat_no}>{h.heat_no} · {h.furnace || "—"}{h.grade ? ` · ${h.grade}` : ""}{h.status ? ` · ${h.status}` : ""}</option>)}
            </Select>
          </Field>
          {picked && !picked.grade && !knownHere && <GradeSelect opts={opts} value={value.grade} onChange={(grade) => set({ grade })} />}
        </div>
      ) : (
        <div className="grid gap-2 sm:grid-cols-3">
          <Field label="Heat number">
            <Input value={value.heat_no} onChange={(e) => set({ heat_no: e.target.value })} placeholder="H-4001" list="known-heats" />
            <datalist id="known-heats">{known.map((k) => <option key={k} value={k} />)}</datalist>
          </Field>
          {knownHere ? (
            <p className="self-end pb-2 text-xs text-muted-foreground sm:col-span-2">Heat {knownHere} is already tested this day; its furnace and grade are kept.</p>
          ) : (
            <>
              <Field label="Furnace (optional)"><Input value={value.furnace} onChange={(e) => set({ furnace: e.target.value })} placeholder="F-1" /></Field>
              <GradeSelect opts={opts} value={value.grade} onChange={(grade) => set({ grade })} />
            </>
          )}
        </div>
      )}
    </div>
  );
}

export function GradeSelect({ opts, value, onChange }: { opts?: Options; value: string; onChange: (v: string) => void }) {
  if (opts?.grades.length)
    return (
      <Field label="Grade">
        <Select value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">Pick…</option>
          {[...new Set([...opts.grades.map((g) => g.code), ...(value ? [value] : [])])].map((g) => <option key={g}>{g}</option>)}
        </Select>
      </Field>
    );
  return (
    <Field label="Grade" hint={opts?.materialsState.connected ? undefined : "Product & Engineering isn't connected: no grade check."}>
      <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder="EN-GJS-500-7" />
    </Field>
  );
}

// ---- record / edit a sample ----
type SampleValues = { sample_type: string; chemistry: Record<string, string>; temp_c: string; nodularity_pct: string; microstructure: string; equipment: string; tested_at: string; operator: string; notes: string };

export function SampleForm({ open, onClose, onSaved, onDelete, date, heat, sample, known = [] }: { open: boolean; onClose: () => void; onSaved: (r: { test_id: string; heat_no: string; date: string }) => void; onDelete?: () => void; date: string; heat?: FixedHeat; sample?: Sample; known?: string[] }) {
  const { opts, error: optErr } = useOptions(heat?.date ?? date, open);
  const [h, setH] = useState<HeatValue>(emptyHeat());
  const [v, setV] = useState<SampleValues>({ sample_type: "final", chemistry: {}, temp_c: "", nodularity_pct: "", microstructure: "", equipment: "", tested_at: "", operator: "", notes: "" });
  const save = useAction();
  useEffect(() => {
    if (!open) return;
    save.setError(undefined);
    setH(emptyHeat());
    setV(
      sample
        ? { sample_type: sample.sample_type, chemistry: Object.fromEntries(Object.entries(sample.chemistry).map(([k, x]) => [k, String(x)])), temp_c: s(sample.temp_c), nodularity_pct: s(sample.nodularity_pct), microstructure: sample.microstructure, equipment: sample.equipment, tested_at: sample.tested_local, operator: sample.operator, notes: sample.notes }
        : { sample_type: "final", chemistry: {}, temp_c: "", nodularity_pct: "", microstructure: "", equipment: "", tested_at: "", operator: "", notes: "" },
    );
  }, [open, sample]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof SampleValues) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const elements = [...new Set([...(opts?.elements ?? []), ...Object.keys(v.chemistry)])];
  const chemNums = Object.fromEntries(Object.entries(v.chemistry).filter(([, x]) => x.trim() !== "" && Number.isFinite(Number(x))).map(([k, x]) => [k, Number(x)]));
  const ce = carbonEquivalent(chemNums, opts?.ceFormula);
  const eq = [...new Set([...(opts?.equipment ?? []).map((e: Equipment) => e.code), ...(v.equipment ? [v.equipment] : [])])];
  const submit = () =>
    save.run(async () => {
      const heatBody = sample ? {} : heat ? { heat_no: heat.heat_no, date: heat.date } : { heat_no: h.heat_no, date, furnace: h.furnace, grade: h.grade };
      const r = await api<{ test_id: string; heat_no: string; date: string; cal_overdue: boolean }>("tests.save", { ...heatBody, ...v, id: sample?.id });
      toast.success(`${r.test_id} ${sample ? "saved" : "recorded"}`);
      if (r.cal_overdue) toast.warning("The equipment's calibration was overdue at the test time.");
      onSaved(r);
    });
  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={sample ? `Edit sample ${sample.test_id}` : "Record sample"}
      footer={
        <>
          {sample && onDelete && <Button tone="danger" className="mr-auto" onClick={onDelete}>Delete</Button>}
          <Button tone="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={save.busy} onClick={() => void submit()}>{sample ? "Save" : "Record sample"}</Button>
        </>
      }
    >
      <div className="space-y-3">
        <ErrorText>{optErr}</ErrorText>
        {sample || heat ? <p className="text-sm">Heat <span className="font-medium">{sample?.heat_no ?? heat?.heat_no}</span> · {sample?.date ?? heat?.date}</p> : <HeatFields opts={opts} value={h} onChange={setH} known={known} />}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Sample">
            <Select value={v.sample_type} onChange={set("sample_type")}>
              {(opts?.sampleTypes ?? ["bath", "final", "ladle"]).map((t) => <option key={t} value={t}>{sampleLabel(t)}</option>)}
            </Select>
          </Field>
          <Field label="Test time (plant time)" hint="Empty = now."><Input type="datetime-local" value={v.tested_at} onChange={set("tested_at")} /></Field>
          <Field label="Equipment">
            {eq.length ? (
              <Select value={v.equipment} onChange={set("equipment")}>
                <option value="">—</option>
                {eq.map((x) => <option key={x}>{x}</option>)}
              </Select>
            ) : (
              <Input disabled placeholder="Add equipment first" />
            )}
          </Field>
        </div>
        <div className="rounded-md border p-3">
          <p className="mb-2 text-xs font-medium">Spectro chemistry, %</p>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {elements.map((el) => (
              <Field key={el} label={el}>
                <Input inputMode="decimal" value={v.chemistry[el] ?? ""} onChange={(e) => setV({ ...v, chemistry: { ...v.chemistry, [el]: e.target.value } })} />
              </Field>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Carbon equivalent ({opts?.ceFormula === "steel" ? "C + Mn/6 + (Cr+Mo+V)/5 + (Ni+Cu)/15" : "C + (Si + P)/3"}): <span className="font-medium text-foreground">{ce ?? "—"}</span></p>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Temperature °C" hint="1000–1800, optional."><Input inputMode="numeric" value={v.temp_c} onChange={set("temp_c")} /></Field>
          <Field label="Nodularity % (SG iron)"><Input inputMode="decimal" value={v.nodularity_pct} onChange={set("nodularity_pct")} /></Field>
          <Field label="Operator"><Input value={v.operator} onChange={set("operator")} /></Field>
          <Field label="Microstructure" className="sm:col-span-3"><Input value={v.microstructure} onChange={set("microstructure")} placeholder="Ferritic-pearlitic, nodule count 180/mm²" /></Field>
          <Field label="Notes" className="sm:col-span-3"><Textarea value={v.notes} onChange={set("notes")} /></Field>
        </div>
        <ErrorText>{save.error}</ErrorText>
      </div>
    </Modal>
  );
}

// ---- correction (alloy addition) against a sample ----
export function CorrectionForm({ open, onClose, onSaved, testId, date }: { open: boolean; onClose: () => void; onSaved: () => void; testId?: string; date: string }) {
  const { opts } = useOptions(date, open);
  const [v, setV] = useState({ material: "", qty_kg: "", note: "" });
  const save = useAction();
  useEffect(() => {
    if (open) {
      setV({ material: "", qty_kg: "", note: "" });
      save.setError(undefined);
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Modal open={open} onClose={onClose} title={`Correction after ${testId ?? ""}`} footer={<><Button tone="outline" onClick={onClose}>Cancel</Button><Button disabled={save.busy} onClick={() => void save.run(async () => { await api("corrections.save", { test_id: testId, ...v }); toast.success("Correction logged"); onSaved(); })}>Log correction</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Added">
          <Input value={v.material} onChange={(e) => setV({ ...v, material: e.target.value })} list="additions" placeholder="FeSi" />
          <datalist id="additions">{opts?.additions.map((a) => <option key={a} value={a} />)}</datalist>
        </Field>
        <Field label="Quantity, kg"><Input inputMode="decimal" value={v.qty_kg} onChange={(e) => setV({ ...v, qty_kg: e.target.value })} /></Field>
        <Field label="Note" className="sm:col-span-2"><Input value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} /></Field>
        <p className="text-xs text-muted-foreground sm:col-span-2">After the addition, record a new sample to check the heat again.</p>
        <ErrorText>{save.error}</ErrorText>
      </div>
    </Modal>
  );
}

// ---- mechanical test ----
export function MechForm({ open, onClose, onSaved, heat, mech, unit }: { open: boolean; onClose: () => void; onSaved: () => void; heat: FixedHeat; mech?: Mech; unit?: string }) {
  const [v, setV] = useState({ test_ref: "", tensile_mpa: "", yield_mpa: "", elongation_pct: "", hardness: "", hardness_unit: "HB", notes: "" });
  const save = useAction();
  useEffect(() => {
    if (!open) return;
    save.setError(undefined);
    setV(mech ? { test_ref: mech.test_ref, tensile_mpa: s(mech.tensile_mpa), yield_mpa: s(mech.yield_mpa), elongation_pct: s(mech.elongation_pct), hardness: s(mech.hardness), hardness_unit: mech.hardness_unit, notes: mech.notes } : { test_ref: "", tensile_mpa: "", yield_mpa: "", elongation_pct: "", hardness: "", hardness_unit: unit || "HB", notes: "" });
  }, [open, mech]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  return (
    <Modal open={open} onClose={onClose} title={`Mechanical test · heat ${heat.heat_no}`} footer={<><Button tone="outline" onClick={onClose}>Cancel</Button><Button disabled={save.busy} onClick={() => void save.run(async () => { await api("mech.save", { ...heat, ...v, id: mech?.id }); toast.success("Saved"); onSaved(); })}>Save</Button></>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Test bar / reference" className="sm:col-span-3"><Input value={v.test_ref} onChange={set("test_ref")} placeholder="TB-01" /></Field>
        <Field label="Tensile, MPa"><Input inputMode="decimal" value={v.tensile_mpa} onChange={set("tensile_mpa")} /></Field>
        <Field label="Yield, MPa"><Input inputMode="decimal" value={v.yield_mpa} onChange={set("yield_mpa")} /></Field>
        <Field label="Elongation, %"><Input inputMode="decimal" value={v.elongation_pct} onChange={set("elongation_pct")} /></Field>
        <Field label="Hardness"><Input inputMode="decimal" value={v.hardness} onChange={set("hardness")} /></Field>
        <Field label="Hardness unit"><Input value={v.hardness_unit} onChange={set("hardness_unit")} /></Field>
        <Field label="Notes" className="sm:col-span-3"><Input value={v.notes} onChange={set("notes")} /></Field>
        <ErrorText>{save.error}</ErrorText>
      </div>
    </Modal>
  );
}

// ---- decision ----
const VERB: Record<string, string> = { approved: "Approve", held: "Hold", rejected: "Reject" };
export function DecideModal({ open, onClose, onDone, heat, to, outOfSpec, reasons }: { open: boolean; onClose: () => void; onDone: () => void; heat: FixedHeat & { status: Status }; to: "approved" | "held" | "rejected"; outOfSpec: number; reasons: string[] }) {
  const [reason, setReason] = useState("");
  const [pick, setPick] = useState("");
  const run = useAction();
  useEffect(() => {
    if (open) {
      setReason("");
      setPick("");
      run.setError(undefined);
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const release = heat.status === "held" && to === "approved";
  const needReason = to !== "approved" || outOfSpec > 0 || heat.status === "approved" || heat.status === "rejected";
  const full = [pick, reason.trim()].filter(Boolean).join(": ");
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`${release ? "Release" : VERB[to]} heat ${heat.heat_no}`}
      footer={<><Button tone="outline" onClick={onClose}>Cancel</Button><Button tone={to === "rejected" ? "danger" : "primary"} disabled={run.busy || (needReason && !full)} onClick={() => void run.run(async () => { await api("heats.decide", { heat_no: heat.heat_no, date: heat.date, to, reason: full }); toast.success(`Heat ${heat.heat_no} ${release ? "released" : to}`); onDone(); })}>{release ? "Release" : VERB[to]}</Button></>}
    >
      <div className="space-y-3">
        {outOfSpec > 0 && to === "approved" && <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">The latest sample has {outOfSpec} element(s) out of the grade's range. Say why it is approved anyway.</p>}
        {to === "held" && reasons.length > 0 && (
          <Field label="Reason">
            <Select value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">Pick…</option>
              {reasons.map((r) => <option key={r}>{r}</option>)}
            </Select>
          </Field>
        )}
        <Field label={needReason ? (to === "held" && reasons.length ? "Details" : "Reason") : "Note (optional)"}><Textarea value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <ErrorText>{run.error}</ErrorText>
      </div>
    </Modal>
  );
}

// ---- grade / furnace of a heat ----
export function HeatEditForm({ open, onClose, onSaved, heat }: { open: boolean; onClose: () => void; onSaved: () => void; heat: FixedHeat & { furnace: string; grade: string; from_melting: boolean } }) {
  const { opts } = useOptions(heat.date, open);
  const [v, setV] = useState({ grade: heat.grade, furnace: heat.furnace });
  const save = useAction();
  useEffect(() => {
    if (open) {
      setV({ grade: heat.grade, furnace: heat.furnace });
      save.setError(undefined);
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Modal open={open} onClose={onClose} title={`Heat ${heat.heat_no}`} footer={<><Button tone="outline" onClick={onClose}>Cancel</Button><Button disabled={save.busy} onClick={() => void save.run(async () => { await api("heats.update", { heat_no: heat.heat_no, date: heat.date, ...v }); toast.success("Saved"); onSaved(); })}>Save</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <GradeSelect opts={opts} value={v.grade} onChange={(grade) => setV({ ...v, grade })} />
        <Field label="Furnace" hint={heat.from_melting ? "From Melting; change it there." : undefined}><Input value={v.furnace} disabled={heat.from_melting} onChange={(e) => setV({ ...v, furnace: e.target.value })} /></Field>
        <ErrorText>{save.error}</ErrorText>
      </div>
    </Modal>
  );
}

// ---- equipment ----
export function EquipmentForm({ open, onClose, onSaved, item }: { open: boolean; onClose: () => void; onSaved: () => void; item?: Equipment }) {
  const blank = { code: "", name: "", kind: "", last_cal: "", cal_due: "", status: "in_use", notes: "" };
  const [v, setV] = useState(blank);
  const save = useAction();
  useEffect(() => {
    if (open) {
      setV(item ? { code: item.code, name: item.name, kind: item.kind, last_cal: item.last_cal, cal_due: item.cal_due, status: item.status, notes: item.notes } : blank);
      save.setError(undefined);
    }
  }, [open, item]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  return (
    <Modal open={open} onClose={onClose} title={item ? `Equipment ${item.code}` : "New equipment"} footer={<><Button tone="outline" onClick={onClose}>Cancel</Button><Button disabled={save.busy} onClick={() => void save.run(async () => { await api("equipment.save", { ...v, id: item?.id }); toast.success("Saved"); onSaved(); })}>Save</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Code"><Input value={v.code} disabled={!!item} onChange={set("code")} placeholder="SPEC-1" /></Field>
        <Field label="Name"><Input value={v.name} onChange={set("name")} placeholder="Spectrometer" /></Field>
        <Field label="Kind"><Input value={v.kind} onChange={set("kind")} placeholder="Spectrometer / thermocouple / hardness tester" /></Field>
        <Field label="Status">
          <Select value={v.status} onChange={set("status")}>
            <option value="in_use">In use</option>
            <option value="out_for_calibration">Out for calibration</option>
            <option value="retired">Retired</option>
          </Select>
        </Field>
        <Field label="Last calibrated"><Input type="date" value={v.last_cal} onChange={set("last_cal")} /></Field>
        <Field label="Calibration due"><Input type="date" value={v.cal_due} onChange={set("cal_due")} /></Field>
        <Field label="Notes" className="sm:col-span-2"><Input value={v.notes} onChange={set("notes")} /></Field>
        <ErrorText>{save.error}</ErrorText>
      </div>
    </Modal>
  );
}

/** Ask for a reason (delete a sample or a mechanical test). */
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
