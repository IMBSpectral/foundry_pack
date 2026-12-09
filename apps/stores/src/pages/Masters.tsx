import { useEffect, useState } from "react";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, Field, Input, Modal, Search, Select, Table, Textarea, useAction } from "@/kit/ui";
import { CATEGORIES, toCsv } from "@/lib/model";
import { catLabel, ConnState, download, qty, useOptions, type Material, type Supplier } from "./common";

type MatIn = { id?: string; code: string; description: string; uom: string; category: string; reorder_level: string; grade_code: string; active: boolean };
const blankMat = (): MatIn => ({ code: "", description: "", uom: "", category: "", reorder_level: "", grade_code: "", active: true });
type SupIn = { id?: string; code: string; name: string; approved: boolean; materials: string; contact: string; phone: string; email: string; address: string; notes: string; active: boolean };
const blankSup = (): SupIn => ({ code: "", name: "", approved: false, materials: "", contact: "", phone: "", email: "", address: "", notes: "", active: true });

export function Masters() {
  const { can } = useSession();
  const { opts, error, refresh } = useOptions();
  const [mat, setMat] = useState<MatIn>();
  const [sup, setSup] = useState<SupIn>();
  const [s1, setS1] = useState("");
  const [s2, setS2] = useState("");
  const save = useAction();
  const sync = useAction();
  useEffect(() => save.setError(undefined), [mat, sup]); // eslint-disable-line react-hooks/exhaustive-deps
  const edit = can("stores.edit");
  const n1 = s1.trim().toUpperCase();
  const n2 = s2.trim().toUpperCase();
  const mats = (opts?.materials ?? []).filter((m) => !n1 || `${m.code} ${m.description}`.toUpperCase().includes(n1));
  const sups = (opts?.suppliers ?? []).filter((s) => !n2 || `${s.code} ${s.name}`.toUpperCase().includes(n2));
  const gradeKnown = !mat?.grade_code || (opts?.grades ?? []).some((g) => g.code.toUpperCase() === mat.grade_code.toUpperCase());
  return (
    <div className="space-y-4">
      <ErrorText>{error}</ErrorText>
      <Card
        title="Material master"
        actions={
          <>
            <Button size="sm" tone="outline" disabled={!mats.length} onClick={() => download("materials.csv", toCsv(mats, [
              { key: "code", label: "Code" }, { key: "description", label: "Description" }, { key: "uom", label: "Unit" },
              { key: "category", label: "Category", value: (r) => catLabel(r.category) }, { key: "reorder_level", label: "Reorder level" },
              { key: "grade_code", label: "Grade" }, { key: "active", label: "Active", value: (r) => (r.active ? "yes" : "no") },
            ]))}>Export CSV</Button>
            {edit && <Button size="sm" onClick={() => setMat(blankMat())}>Add material</Button>}
          </>
        }
      >
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <Search value={s1} onChange={setS1} placeholder="Search materials" />
          <ConnState name="Grades from Product & Engineering" state={opts?.gradesState} />
          {edit && opts?.gradesState.connected && <Button size="sm" tone="ghost" disabled={sync.busy} onClick={() => void sync.run(async () => { await api("grades.sync"); await refresh(); toast.success("Grades refreshed"); })}>Refresh grades</Button>}
        </div>
        <Table
          rows={mats}
          rowKey="code"
          onRow={edit ? (m: Material) => setMat({ ...m, reorder_level: String(m.reorder_level || ""), category: m.category }) : undefined}
          empty="No materials yet."
          cols={[
            { key: "code", label: "Code", render: (m) => <span className="font-medium">{m.code}</span> },
            { key: "description", label: "Description" },
            { key: "category", label: "Category", render: (m) => catLabel(m.category) },
            { key: "uom", label: "Unit" },
            { key: "reorder_level", label: "Reorder level", className: "text-right", render: (m) => (m.reorder_level ? qty(m.reorder_level) : "—") },
            { key: "grade_code", label: "Grade" },
            { key: "active", label: "", render: (m) => (!m.active ? <Badge>Inactive</Badge> : null) },
          ]}
        />
      </Card>
      <Card
        title="Supplier master"
        actions={
          <>
            <Button size="sm" tone="outline" disabled={!sups.length} onClick={() => download("suppliers.csv", toCsv(sups, [
              { key: "code", label: "Code" }, { key: "name", label: "Name" }, { key: "approved", label: "Approved", value: (r) => (r.approved ? "yes" : "no") },
              { key: "materials", label: "Materials supplied", value: (r) => r.materials.join(" ") }, { key: "contact", label: "Contact" },
              { key: "phone", label: "Phone" }, { key: "email", label: "Email" }, { key: "active", label: "Active", value: (r) => (r.active ? "yes" : "no") },
            ]))}>Export CSV</Button>
            {edit && <Button size="sm" onClick={() => setSup(blankSup())}>Add supplier</Button>}
          </>
        }
      >
        <div className="mb-3"><Search value={s2} onChange={setS2} placeholder="Search suppliers" /></div>
        <Table
          rows={sups}
          rowKey="code"
          onRow={edit ? (s: Supplier) => setSup({ ...s, materials: s.materials.join(", ") }) : undefined}
          empty="No suppliers yet."
          cols={[
            { key: "code", label: "Code", render: (s) => <span className="font-medium">{s.code}</span> },
            { key: "name", label: "Name" },
            { key: "approved", label: "Approved", render: (s) => (s.approved ? <Badge tone="good">Approved</Badge> : <Badge tone="warn">Not approved</Badge>) },
            { key: "materials", label: "Materials supplied", render: (s) => <span className="text-xs">{s.materials.join(", ") || "any"}</span> },
            { key: "contact", label: "Contact", render: (s) => [s.contact, s.phone].filter(Boolean).join(" · ") },
            { key: "active", label: "", render: (s) => (!s.active ? <Badge>Inactive</Badge> : null) },
          ]}
        />
      </Card>

      <Modal
        open={!!mat}
        onClose={() => setMat(undefined)}
        title={mat?.id ? `Edit ${mat.code}` : "Add material"}
        footer={
          <>
            <Button tone="outline" onClick={() => setMat(undefined)}>Cancel</Button>
            <Button disabled={save.busy} onClick={() => void save.run(async () => { await api("materials.save", mat!); toast.success(`${mat!.code} saved`); setMat(undefined); await refresh(); })}>Save</Button>
          </>
        }
      >
        {mat && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Code"><Input value={mat.code} onChange={(e) => setMat({ ...mat, code: e.target.value })} placeholder="RM-SCR-01" /></Field>
            <Field label="Category">
              <Select value={mat.category} onChange={(e) => setMat({ ...mat, category: e.target.value })}>
                <option value="">Pick…</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>{catLabel(c)}</option>
                ))}
              </Select>
            </Field>
            <Field label="Description" className="sm:col-span-2"><Input value={mat.description} onChange={(e) => setMat({ ...mat, description: e.target.value })} /></Field>
            <Field label="Unit of measure">
              <Select value={mat.uom} onChange={(e) => setMat({ ...mat, uom: e.target.value })}>
                <option value="">Pick…</option>
                {[...new Set([...(opts?.uoms ?? []), ...(mat.uom ? [mat.uom] : [])])].map((u) => (
                  <option key={u}>{u}</option>
                ))}
              </Select>
            </Field>
            <Field label="Reorder level" hint="Alert when stock is at or below this. Empty or 0: no alert."><Input inputMode="decimal" value={mat.reorder_level} onChange={(e) => setMat({ ...mat, reorder_level: e.target.value })} /></Field>
            <Field label="Grade (optional)" hint={opts?.gradesState.connected ? (gradeKnown ? "From Product & Engineering." : "Not a grade in Product & Engineering.") : "Product & Engineering is not connected: type the grade."} className="sm:col-span-2">
              {opts?.gradesState.connected && opts.grades.length ? (
                <Select value={mat.grade_code} onChange={(e) => setMat({ ...mat, grade_code: e.target.value })}>
                  <option value="">—</option>
                  {!gradeKnown && <option value={mat.grade_code}>{mat.grade_code} (typed)</option>}
                  {opts.grades.map((g) => (
                    <option key={g.code} value={g.code}>{g.code}{g.description ? ` · ${g.description}` : ""}</option>
                  ))}
                </Select>
              ) : (
                <Input value={mat.grade_code} onChange={(e) => setMat({ ...mat, grade_code: e.target.value })} placeholder="EN-GJS-500-7" />
              )}
            </Field>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={mat.active} onChange={(e) => setMat({ ...mat, active: e.target.checked })} /> Active</label>
            <div className="sm:col-span-2"><ErrorText>{save.error}</ErrorText></div>
          </div>
        )}
      </Modal>

      <Modal
        open={!!sup}
        onClose={() => setSup(undefined)}
        wide
        title={sup?.id ? `Edit ${sup.code}` : "Add supplier"}
        footer={
          <>
            <Button tone="outline" onClick={() => setSup(undefined)}>Cancel</Button>
            <Button disabled={save.busy} onClick={() => void save.run(async () => { await api("suppliers.save", sup!); toast.success(`${sup!.code} saved`); setSup(undefined); await refresh(); })}>Save</Button>
          </>
        }
      >
        {sup && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Code"><Input value={sup.code} onChange={(e) => setSup({ ...sup, code: e.target.value })} placeholder="SUP-01" /></Field>
            <Field label="Name"><Input value={sup.name} onChange={(e) => setSup({ ...sup, name: e.target.value })} placeholder="Acme Metals" /></Field>
            <Field label="Materials supplied" hint="Material codes separated by commas. Empty: the supplier can be ordered any material." className="sm:col-span-2">
              <Input value={sup.materials} onChange={(e) => setSup({ ...sup, materials: e.target.value })} placeholder="RM-SCR-01, RM-PIG-01" />
            </Field>
            <Field label="Contact person"><Input value={sup.contact} onChange={(e) => setSup({ ...sup, contact: e.target.value })} /></Field>
            <Field label="Phone"><Input value={sup.phone} onChange={(e) => setSup({ ...sup, phone: e.target.value })} /></Field>
            <Field label="Email"><Input value={sup.email} onChange={(e) => setSup({ ...sup, email: e.target.value })} /></Field>
            <Field label="Address"><Input value={sup.address} onChange={(e) => setSup({ ...sup, address: e.target.value })} /></Field>
            <Field label="Notes" className="sm:col-span-2"><Textarea value={sup.notes} onChange={(e) => setSup({ ...sup, notes: e.target.value })} /></Field>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={sup.approved} disabled={!can("stores.approve")} onChange={(e) => setSup({ ...sup, approved: e.target.checked })} />
              <span>Approved supplier<span className="block text-xs text-muted-foreground">Orders can only go to approved suppliers. Only a stores manager can change this.</span></span>
            </label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={sup.active} onChange={(e) => setSup({ ...sup, active: e.target.checked })} /> Active</label>
            <div className="sm:col-span-2"><ErrorText>{save.error}</ErrorText></div>
          </div>
        )}
      </Modal>
    </div>
  );
}
