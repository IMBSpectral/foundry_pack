import { useEffect, useState } from "react";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Button, ErrorText, Field, Input, Modal, Select, Textarea, useAction } from "@/kit/ui";
import { DEFAULT_ROUTE, parseCategories, ROUTE_OPS, type PartData, type QualityItem, type RouteStep } from "@/lib/model";

type Mat = { code: string; family: string; active: boolean };

const EMPTY: PartData = { description: "", category: "", material_code: "", net_wt: null, gross_wt: null, target_wt: null, route: DEFAULT_ROUTE, quality: [], spec_notes: "" };
const n = (v: number | null) => (v === null || v === undefined ? "" : String(v));
const toNum = (s: string) => (s.trim() === "" ? null : Number(s));

/** Add a part, or propose a change to one. Approved parts keep their approved values until the change is approved. */
export function PartForm({ open, onClose, onSaved, partNo, initial, approved }: { open: boolean; onClose: () => void; onSaved: (partNo: string) => void; partNo?: string; initial?: PartData; approved?: boolean }) {
  const { settings } = useSession();
  const categories = parseCategories(settings.categories);
  const unit = settings.weight_unit || "kg";
  const [pn, setPn] = useState("");
  const [d, setD] = useState<PartData>(EMPTY);
  const [note, setNote] = useState("");
  const [mats, setMats] = useState<Mat[]>([]);
  const save = useAction();

  useEffect(() => {
    if (!open) return;
    setPn(partNo ?? "");
    setD(initial ? { ...EMPTY, ...initial } : { ...EMPTY, category: categories[0] ?? "" });
    setNote("");
    save.setError(undefined);
    api<{ materials: Mat[] }>("materials.list").then((r) => setMats(r.materials.filter((m) => m.active)), () => {});
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = <K extends keyof PartData>(k: K, v: PartData[K]) => setD((x) => ({ ...x, [k]: v }));
  const stepOf = (op: string) => d.route.find((s) => s.op === op);
  const toggleOp = (op: RouteStep["op"], on: boolean) => {
    // Keep plant order whatever order they're ticked in.
    const next = on ? [...d.route, { op, outsourced: false, note: "" }] : d.route.filter((s) => s.op !== op);
    set("route", ROUTE_OPS.map((o) => next.find((s) => s.op === o.key)).filter(Boolean) as RouteStep[]);
  };
  const patchStep = (op: string, p: Partial<RouteStep>) => set("route", d.route.map((s) => (s.op === op ? { ...s, ...p } : s)));
  const patchQ = (i: number, p: Partial<QualityItem>) => set("quality", d.quality.map((q, j) => (j === i ? { ...q, ...p } : q)));

  const submit = () =>
    save.run(async () => {
      if (partNo) await api("parts.propose", { part_no: partNo, data: d, note });
      else await api("parts.create", { part_no: pn, data: d, note });
      onSaved(partNo ?? pn.trim());
    });

  return (
    <Modal
      open={open}
      wide
      title={partNo ? (approved ? `Propose a change to ${partNo}` : `Edit ${partNo}`) : "New part"}
      onClose={onClose}
      footer={
        <>
          <Button tone="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={save.busy} onClick={() => void submit()}>{partNo ? (approved ? "Send for approval" : "Save draft") : "Add part"}</Button>
        </>
      }
    >
      <div className="space-y-5">
        {approved && <p className="rounded-md bg-sky-50 px-3 py-2 text-xs text-sky-800">Other apps keep using the approved revision until this change is approved.</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Part number">
            <Input value={pn} disabled={!!partNo} onChange={(e) => setPn(e.target.value)} placeholder="e.g. PN-1001" autoFocus={!partNo} />
          </Field>
          <Field label="Description"><Input value={d.description} onChange={(e) => set("description", e.target.value)} /></Field>
          <Field label="Category">
            <Select value={d.category} onChange={(e) => set("category", e.target.value)}>
              {categories.map((c) => <option key={c}>{c}</option>)}
            </Select>
          </Field>
          <Field label="Material grade" hint={mats.length ? undefined : "Add grades under Materials first."}>
            <Select value={d.material_code} onChange={(e) => set("material_code", e.target.value)}>
              <option value="">Choose…</option>
              {mats.map((m) => <option key={m.code} value={m.code}>{m.code} · {m.family}</option>)}
              {d.material_code && !mats.some((m) => m.code === d.material_code) && <option value={d.material_code}>{d.material_code} (not in list)</option>}
            </Select>
          </Field>
        </div>

        <fieldset className="grid gap-3 sm:grid-cols-3">
          <Field label={`Net weight (${unit})`} hint="Finished casting"><Input inputMode="decimal" value={n(d.net_wt)} onChange={(e) => set("net_wt", toNum(e.target.value))} /></Field>
          <Field label={`Gross casting weight (${unit})`} hint="As cast, before fettling"><Input inputMode="decimal" value={n(d.gross_wt)} onChange={(e) => set("gross_wt", toNum(e.target.value))} /></Field>
          <Field label={`Target weight (${unit})`}><Input inputMode="decimal" value={n(d.target_wt)} onChange={(e) => set("target_wt", toNum(e.target.value))} /></Field>
        </fieldset>

        <fieldset>
          <legend className="mb-2 text-sm font-semibold">Process route</legend>
          <div className="divide-y rounded-md border">
            {ROUTE_OPS.map((o) => {
              const s = stepOf(o.key);
              return (
                <div key={o.key} className="flex flex-wrap items-center gap-3 px-3 py-1.5 text-sm">
                  <label className="flex w-44 items-center gap-2">
                    <input type="checkbox" checked={!!s} onChange={(e) => toggleOp(o.key, e.target.checked)} />
                    {o.label}
                  </label>
                  {s && (
                    <>
                      <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <input type="checkbox" checked={s.outsourced} onChange={(e) => patchStep(o.key, { outsourced: e.target.checked })} />
                        Outsourced
                      </label>
                      <Input className="h-8 flex-1 text-xs" placeholder="Note (optional)" value={s.note} onChange={(e) => patchStep(o.key, { note: e.target.value })} />
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </fieldset>

        <fieldset>
          <legend className="mb-2 flex w-full items-center text-sm font-semibold">
            <span className="flex-1">Quality spec</span>
            <Button size="sm" tone="outline" onClick={() => set("quality", [...d.quality, { characteristic: "", method: "", min: null, max: null, unit: "", frequency: "" }])}>Add check</Button>
          </legend>
          {!d.quality.length && <p className="text-xs text-muted-foreground">No inspection checks yet (hardness, dimensions, tensile…).</p>}
          <div className="space-y-2">
            {d.quality.map((q, i) => (
              <div key={i} className="grid grid-cols-2 gap-2 sm:grid-cols-[2fr_1.2fr_.8fr_.8fr_.7fr_1.2fr_auto]">
                <Input className="h-8 text-xs" placeholder="Characteristic" value={q.characteristic} onChange={(e) => patchQ(i, { characteristic: e.target.value })} />
                <Input className="h-8 text-xs" placeholder="Method" value={q.method} onChange={(e) => patchQ(i, { method: e.target.value })} />
                <Input className="h-8 text-xs" placeholder="Min" inputMode="decimal" value={n(q.min)} onChange={(e) => patchQ(i, { min: toNum(e.target.value) })} />
                <Input className="h-8 text-xs" placeholder="Max" inputMode="decimal" value={n(q.max)} onChange={(e) => patchQ(i, { max: toNum(e.target.value) })} />
                <Input className="h-8 text-xs" placeholder="Unit" value={q.unit} onChange={(e) => patchQ(i, { unit: e.target.value })} />
                <Input className="h-8 text-xs" placeholder="Frequency" value={q.frequency} onChange={(e) => patchQ(i, { frequency: e.target.value })} />
                <Button size="sm" tone="ghost" onClick={() => set("quality", d.quality.filter((_, j) => j !== i))} aria-label="Remove check">✕</Button>
              </div>
            ))}
          </div>
        </fieldset>

        <Field label="Technical notes"><Textarea value={d.spec_notes} onChange={(e) => set("spec_notes", e.target.value)} /></Field>
        <Field label="Reason for this change" hint="Shown in the revision history."><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <ErrorText>{save.error}</ErrorText>
      </div>
    </Modal>
  );
}
