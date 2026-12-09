import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, Field, Input, Modal, Select, Table, useAction } from "@/kit/ui";
import { ELEMENTS, EMPTY_MECH, type Chemistry, type Limits, type Mechanical } from "@/lib/model";

type Mat = { id?: string; code: string; family: string; standard: string; description: string; chemistry: Chemistry; mechanical: Mechanical; active: boolean };
const n = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v));
const toNum = (s: string) => (s.trim() === "" ? null : Number(s));
const range = (l?: Limits) => (!l ? "" : l.min !== null && l.max !== null ? `${l.min}–${l.max}` : l.min !== null ? `≥ ${l.min}` : `≤ ${l.max}`);

export function Materials() {
  const { can } = useSession();
  const [list, setList] = useState<Mat[]>([]);
  const [families, setFamilies] = useState<string[]>([]);
  const [edit, setEdit] = useState<Mat>();
  const load = useAction();
  const save = useAction();
  const refresh = useCallback(
    () =>
      load.run(async () => {
        const r = await api<{ materials: Mat[]; families: string[] }>("materials.list");
        setList(r.materials);
        setFamilies(r.families);
      }),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );
  useEffect(() => void refresh(), [refresh]);
  const setEl = (el: string, k: keyof Limits, v: string) => setEdit((m) => m && { ...m, chemistry: { ...m.chemistry, [el]: { min: null, max: null, ...m.chemistry[el as keyof Chemistry], [k]: toNum(v) } } });
  const setMech = (k: keyof Mechanical, v: string) => setEdit((m) => m && { ...m, mechanical: { ...EMPTY_MECH, ...m.mechanical, [k]: k === "hardness_unit" ? v : toNum(v) } });

  return (
    <Card title="Material grades" actions={can("materials.edit") && <Button size="sm" onClick={() => setEdit({ code: "", family: families[0] ?? "", standard: "", description: "", chemistry: {}, mechanical: { ...EMPTY_MECH }, active: true })}>New grade</Button>}>
      <p className="mb-3 text-xs text-muted-foreground">Enter each grade's limits from your own approved specifications. Parts can only be approved with a grade from this list.</p>
      <ErrorText>{load.error}</ErrorText>
      <Table
        rows={list}
        empty="No grades yet."
        onRow={can("materials.edit") ? (m) => setEdit({ ...m, mechanical: { ...EMPTY_MECH, ...m.mechanical } }) : undefined}
        cols={[
          { key: "code", label: "Grade", render: (m) => <span className="font-medium">{m.code}</span> },
          { key: "family", label: "Family" },
          { key: "standard", label: "Standard" },
          { key: "chem", label: "Chemistry %", render: (m) => <span className="text-xs">{Object.entries(m.chemistry).map(([el, l]) => `${el} ${range(l)}`).join(" · ") || "—"}</span> },
          { key: "mech", label: "Mechanical", render: (m) => <span className="text-xs">{[m.mechanical.tensile_min && `UTS ≥ ${m.mechanical.tensile_min}`, m.mechanical.elongation_min && `El ≥ ${m.mechanical.elongation_min}%`, (m.mechanical.hardness_min || m.mechanical.hardness_max) && `${m.mechanical.hardness_min ?? ""}–${m.mechanical.hardness_max ?? ""} ${m.mechanical.hardness_unit}`].filter(Boolean).join(" · ") || "—"}</span> },
          { key: "active", label: "", render: (m) => (m.active ? null : <Badge>Off</Badge>) },
        ]}
      />
      <Modal
        open={!!edit}
        wide
        title={edit?.id ? `Edit ${edit.code}` : "New grade"}
        onClose={() => setEdit(undefined)}
        footer={
          <>
            <Button tone="outline" onClick={() => setEdit(undefined)}>Cancel</Button>
            <Button disabled={save.busy} onClick={() => void save.run(async () => { await api("materials.save", edit!); setEdit(undefined); toast.success("Saved"); await refresh(); })}>Save</Button>
          </>
        }
      >
        {edit && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Grade code"><Input value={edit.code} onChange={(e) => setEdit({ ...edit, code: e.target.value })} /></Field>
              <Field label="Family">
                <Select value={edit.family} onChange={(e) => setEdit({ ...edit, family: e.target.value })}>
                  {families.map((f) => <option key={f}>{f}</option>)}
                </Select>
              </Field>
              <Field label="Standard" hint="The standard or customer spec this grade follows."><Input value={edit.standard} onChange={(e) => setEdit({ ...edit, standard: e.target.value })} /></Field>
              <Field label="Description"><Input value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
            </div>
            <fieldset>
              <legend className="mb-2 text-sm font-semibold">Chemistry limits (%)</legend>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {ELEMENTS.map((el) => (
                  <div key={el} className="flex items-center gap-1 text-xs">
                    <span className="w-6 font-medium">{el}</span>
                    <Input className="h-8 text-xs" placeholder="min" inputMode="decimal" value={n(edit.chemistry[el]?.min)} onChange={(e) => setEl(el, "min", e.target.value)} />
                    <Input className="h-8 text-xs" placeholder="max" inputMode="decimal" value={n(edit.chemistry[el]?.max)} onChange={(e) => setEl(el, "max", e.target.value)} />
                  </div>
                ))}
              </div>
            </fieldset>
            <fieldset className="grid gap-3 sm:grid-cols-3">
              <legend className="mb-2 text-sm font-semibold">Mechanical</legend>
              <Field label="Tensile strength min (MPa)"><Input inputMode="decimal" value={n(edit.mechanical.tensile_min)} onChange={(e) => setMech("tensile_min", e.target.value)} /></Field>
              <Field label="Yield strength min (MPa)"><Input inputMode="decimal" value={n(edit.mechanical.yield_min)} onChange={(e) => setMech("yield_min", e.target.value)} /></Field>
              <Field label="Elongation min (%)"><Input inputMode="decimal" value={n(edit.mechanical.elongation_min)} onChange={(e) => setMech("elongation_min", e.target.value)} /></Field>
              <Field label="Hardness min"><Input inputMode="decimal" value={n(edit.mechanical.hardness_min)} onChange={(e) => setMech("hardness_min", e.target.value)} /></Field>
              <Field label="Hardness max"><Input inputMode="decimal" value={n(edit.mechanical.hardness_max)} onChange={(e) => setMech("hardness_max", e.target.value)} /></Field>
              <Field label="Hardness unit"><Input value={edit.mechanical.hardness_unit} onChange={(e) => setMech("hardness_unit", e.target.value)} /></Field>
            </fieldset>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> In use (switched-off grades can't be chosen for new approvals)
            </label>
            <ErrorText>{save.error}</ErrorText>
          </div>
        )}
      </Modal>
    </Card>
  );
}
