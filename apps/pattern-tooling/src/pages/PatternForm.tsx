import { useEffect, useState } from "react";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Button, ErrorText, Field, Input, Modal, Select, Textarea, useAction } from "@/kit/ui";
import { parseList, PATTERN_MATERIALS, PATTERN_TYPES, totalCavities, type Cavity, type PatternData } from "@/lib/model";

type PartRef = { part_no: string; description: string; status: string };
type PartsState = { connected: boolean; syncedAt: string | null; error: string | null };
const EMPTY: PatternData = { description: "", pattern_type: PATTERN_TYPES[0], material: "", flask_size: "", layout: [{ part_no: "", cavities: 1 }], gating: "", life_limit: null, warn_pct: 80 };

/** Add a pattern, or propose a change to its approved layout. */
export function PatternForm({ open, onClose, onSaved, code, initial, approved }: { open: boolean; onClose: () => void; onSaved: (code: string) => void; code?: string; initial?: PatternData; approved?: boolean }) {
  const { settings } = useSession();
  const locations = parseList(settings.locations);
  const [pc, setPc] = useState("");
  const [d, setD] = useState<PatternData>(EMPTY);
  const [info, setInfo] = useState({ location: "", owner: "own", owner_customer: "" });
  const [note, setNote] = useState("");
  const [parts, setParts] = useState<PartRef[]>([]);
  const [partsState, setPartsState] = useState<PartsState>();
  const save = useAction();

  useEffect(() => {
    if (!open) return;
    setPc(code ?? "");
    setD(initial ? { ...EMPTY, ...initial, layout: initial.layout?.length ? initial.layout : EMPTY.layout } : EMPTY);
    setInfo({ location: locations[0] ?? "", owner: "own", owner_customer: "" });
    setNote("");
    save.setError(undefined);
    api<{ parts: PartRef[]; state: PartsState }>("parts.list").then(
      (r) => {
        setParts(r.parts);
        setPartsState(r.state);
      },
      () => {},
    );
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = <K extends keyof PatternData>(k: K, v: PatternData[K]) => setD((x) => ({ ...x, [k]: v }));
  const setCav = (i: number, p: Partial<Cavity>) => set("layout", d.layout.map((c, j) => (j === i ? { ...c, ...p } : c)));
  const known = new Map(parts.map((p) => [p.part_no.toUpperCase(), p]));

  const submit = () =>
    save.run(async () => {
      const data = { ...d, layout: d.layout.filter((c) => c.part_no.trim()) };
      if (code) await api("patterns.propose", { code, data, note });
      else await api("patterns.create", { code: pc, data, note, ...info });
      onSaved(code ?? pc.trim());
    });

  return (
    <Modal
      open={open}
      wide
      title={code ? (approved ? `Propose a change to ${code}` : `Edit ${code}`) : "New pattern"}
      onClose={onClose}
      footer={
        <>
          <Button tone="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={save.busy} onClick={() => void submit()}>{code ? (approved ? "Send for approval" : "Save draft") : "Add pattern"}</Button>
        </>
      }
    >
      <div className="space-y-5">
        {approved && <p className="rounded-md bg-sky-50 px-3 py-2 text-xs text-sky-800">Moulding and Pouring keep using the approved layout until this change is approved.</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Pattern code"><Input value={pc} disabled={!!code} onChange={(e) => setPc(e.target.value)} placeholder="e.g. PT-101" autoFocus={!code} /></Field>
          <Field label="Description"><Input value={d.description} onChange={(e) => set("description", e.target.value)} /></Field>
          <Field label="Pattern type">
            <Select value={d.pattern_type} onChange={(e) => set("pattern_type", e.target.value)}>
              {PATTERN_TYPES.map((t) => <option key={t}>{t}</option>)}
            </Select>
          </Field>
          <Field label="Pattern material">
            <Select value={d.material} onChange={(e) => set("material", e.target.value)}>
              <option value="">Choose…</option>
              {PATTERN_MATERIALS.map((t) => <option key={t}>{t}</option>)}
            </Select>
          </Field>
          <Field label="Flask / box size" hint="e.g. 800 × 600 × 250/250"><Input value={d.flask_size} onChange={(e) => set("flask_size", e.target.value)} /></Field>
        </div>

        <fieldset>
          <legend className="mb-2 flex w-full items-center text-sm font-semibold">
            <span className="flex-1">Cavity layout <span className="font-normal text-muted-foreground">· {totalCavities(d.layout)} cavities per mould</span></span>
            <Button size="sm" tone="outline" onClick={() => set("layout", [...d.layout, { part_no: "", cavities: 1 }])}>Add part</Button>
          </legend>
          {partsState && !partsState.connected && <p className="mb-2 text-xs text-amber-700">Product & Engineering isn't connected, so part numbers can't be picked from its list.</p>}
          {partsState?.error && <p className="mb-2 text-xs text-amber-700">Product & Engineering couldn't be reached; showing the last copy of its parts.</p>}
          <datalist id="part-list">
            {parts.map((p) => <option key={p.part_no} value={p.part_no}>{p.description}</option>)}
          </datalist>
          <div className="space-y-2">
            {d.layout.map((cv, i) => {
              const p = known.get(cv.part_no.trim().toUpperCase());
              return (
                <div key={i} className="grid grid-cols-[1fr_110px_auto] items-start gap-2">
                  <div>
                    <Input list="part-list" placeholder="Part number" value={cv.part_no} onChange={(e) => setCav(i, { part_no: e.target.value })} />
                    {cv.part_no.trim() && (
                      <p className={`mt-0.5 text-[11px] ${p?.status === "approved" ? "text-muted-foreground" : "text-amber-700"}`}>
                        {p ? `${p.description}${p.status === "approved" ? "" : " · not approved in Product & Engineering"}` : "Not in Product & Engineering"}
                      </p>
                    )}
                  </div>
                  <Input type="number" min={1} max={200} value={cv.cavities} onChange={(e) => setCav(i, { cavities: Number(e.target.value) })} aria-label="Cavities" />
                  <Button tone="ghost" onClick={() => set("layout", d.layout.filter((_, j) => j !== i))} aria-label="Remove part">✕</Button>
                </div>
              );
            })}
          </div>
          {d.layout.filter((c) => c.part_no.trim()).length >= 2 && <p className="mt-2 text-xs text-muted-foreground">Two or more parts in one layout make a pair group.</p>}
        </fieldset>

        <Field label="Gating & risering"><Textarea value={d.gating} onChange={(e) => set("gating", e.target.value)} placeholder="Runner, gates, risers, filters…" /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Pattern life (moulds)" hint="Leave empty if not tracked."><Input inputMode="numeric" value={d.life_limit ?? ""} onChange={(e) => set("life_limit", e.target.value.trim() === "" ? null : Number(e.target.value))} /></Field>
          <Field label="Warn at % of life"><Input inputMode="numeric" value={d.warn_pct} onChange={(e) => set("warn_pct", Number(e.target.value))} /></Field>
        </div>

        {!code && (
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Kept at">
              <Select value={info.location} onChange={(e) => setInfo({ ...info, location: e.target.value })}>
                {locations.map((l) => <option key={l}>{l}</option>)}
              </Select>
            </Field>
            <Field label="Owned by">
              <Select value={info.owner} onChange={(e) => setInfo({ ...info, owner: e.target.value })}>
                <option value="own">Us</option>
                <option value="customer">A customer</option>
              </Select>
            </Field>
            {info.owner === "customer" && <Field label="Customer"><Input value={info.owner_customer} onChange={(e) => setInfo({ ...info, owner_customer: e.target.value })} /></Field>}
          </div>
        )}
        <Field label="Reason for this change" hint="Shown in the revision history."><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <ErrorText>{save.error}</ErrorText>
      </div>
    </Modal>
  );
}
