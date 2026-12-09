import { useMemo, useState, type FormEvent } from "react";
import { Loader2, Pencil, Plus, Trash2, X } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { filterParts, useParts, type Part } from "@/lib/parts";

const EMPTY = { id: "", customer: "", part_no: "", part_name: "", mould_no: "" };

/** Master Part Data: the list the Hourly entry part picker reads from. Add, edit and delete parts here. */
export default function MasterParts() {
  const { parts, loaded, reload, product } = useParts();
  const fromProduct = parts.filter((p) => p.source === "product").length;
  const [f, setF] = useState(EMPTY);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const customers = useMemo(() => [...new Set(parts.map((p) => p.customer))].sort(), [parts]);
  const shown = useMemo(() => filterParts(parts, q, 500), [parts, q]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!f.customer.trim() || !f.part_no.trim() || !f.part_name.trim()) return toast.error("Customer, part number and part name are required.");
    setBusy(true);
    try {
      await api("parts.save", f);
      toast.success(f.id ? "Part updated" : "Part added");
      setF(EMPTY);
      await reload();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (p: Part) => {
    if (!confirm(`Delete ${p.part_no} (${p.part_name})? Past entries keep their saved part.`)) return;
    try {
      await api("parts.delete", { id: p.id });
      toast.success("Part deleted");
      await reload();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <div className="space-y-4">
      {product.linked && (
        <Card className={"p-3 text-sm " + (product.error ? "border-amber-300 bg-amber-50 text-amber-900" : "border-sky-200 bg-sky-50 text-sky-900")}>
          {product.error
            ? `Product & Engineering couldn't be reached (${product.error}). Showing this app's own parts only.`
            : `Linked to Product & Engineering: ${fromProduct} approved part${fromProduct === 1 ? "" : "s"} from there are in the list. Add new parts in Product & Engineering; the parts below with no badge are this app's own.`}
        </Card>
      )}
      <Card className="p-4">
        <h3 className="font-semibold">{f.id ? "Edit part" : "Add a part"}</h3>
        <p className="mb-3 text-sm text-muted-foreground">Parts added here appear in the searchable part list on Hourly entry. The mould number is optional; when it is set, it fills in automatically.</p>
        <form onSubmit={save} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1.5">
            <Label htmlFor="mp-cust">Customer</Label>
            <Input id="mp-cust" list="mp-customers" value={f.customer} onChange={(e) => setF({ ...f, customer: e.target.value })} maxLength={80} />
            <datalist id="mp-customers">{customers.map((c) => <option key={c} value={c} />)}</datalist>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mp-no">Part number</Label>
            <Input id="mp-no" value={f.part_no} onChange={(e) => setF({ ...f, part_no: e.target.value })} maxLength={60} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mp-name">Part name</Label>
            <Input id="mp-name" value={f.part_name} onChange={(e) => setF({ ...f, part_name: e.target.value })} maxLength={100} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mp-mould">Mould number (optional)</Label>
            <Input id="mp-mould" value={f.mould_no} onChange={(e) => setF({ ...f, mould_no: e.target.value })} maxLength={40} />
          </div>
          <div className="flex gap-2 sm:col-span-2 lg:col-span-4">
            <Button type="submit" disabled={busy}>
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : f.id ? null : <Plus className="mr-1.5 h-4 w-4" />}
              {f.id ? "Save changes" : "Add part"}
            </Button>
            {f.id && <Button type="button" variant="outline" onClick={() => setF(EMPTY)}><X className="mr-1.5 h-4 w-4" />Cancel</Button>}
          </div>
        </form>
      </Card>

      <Card className="p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3">
          <p className="text-sm font-medium">{parts.length} parts{q ? ` · ${shown.length} match` : ""}</p>
          <Input aria-label="Search parts" placeholder="Search part number, name or customer" value={q} onChange={(e) => setQ(e.target.value)} className="w-full sm:w-72" />
        </div>
        <div className="max-h-[28rem] overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-muted text-left text-xs text-muted-foreground">
              <tr><th className="p-3">Customer</th><th className="p-3">Part number</th><th className="p-3">Part name</th><th className="p-3">Mould</th><th className="p-3" /></tr>
            </thead>
            <tbody>
              {!loaded && <tr><td colSpan={5} className="p-6 text-center text-muted-foreground">Loading parts…</td></tr>}
              {loaded && shown.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-muted-foreground">No parts found.</td></tr>}
              {shown.map((p) => (
                <tr key={p.id} className="border-t">
                  <td className="p-3">{p.customer}</td>
                  <td className="p-3 tabular-nums">
                    {p.part_no}
                    {p.source === "product" && <span className="ml-2 rounded bg-sky-100 px-1.5 py-0.5 text-[11px] font-medium text-sky-800">Product & Engineering</span>}
                  </td>
                  <td className="p-3">{p.part_name}</td>
                  <td className="p-3">{p.mould_no || "–"}</td>
                  <td className="whitespace-nowrap p-3 text-right">
                    {p.source !== "product" && <>
                    <Button size="icon" variant="ghost" aria-label={`Edit ${p.part_no}`} onClick={() => { setF({ id: p.id, customer: p.customer, part_no: p.part_no, part_name: p.part_name, mould_no: p.mould_no }); window.scrollTo({ top: 0, behavior: "smooth" }); }}><Pencil className="h-4 w-4" /></Button>
                    <Button size="icon" variant="ghost" aria-label={`Delete ${p.part_no}`} onClick={() => void remove(p)}><Trash2 className="h-4 w-4" /></Button>
                    </>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
