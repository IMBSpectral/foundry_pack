import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fmtT, type Bucket, type useTonnage } from "@/lib/tonnage";
import { Kpi, fmt } from "./shared";

type T = ReturnType<typeof useTonnage>;
type View = "day" | "furnace" | "grade" | "customer" | "part" | "month";
const VIEWS: { id: View; label: string }[] = [
  { id: "day", label: "By day" },
  { id: "furnace", label: "By furnace" },
  { id: "grade", label: "By grade" },
  { id: "customer", label: "By customer" },
  { id: "part", label: "By part number" },
  { id: "month", label: "By month" },
];

function Table({ title, rows }: { title: string; rows: [string, Bucket][] }) {
  const max = Math.max(0.0001, ...rows.map(([, b]) => b.primary));
  return (
    <div className="overflow-hidden rounded-lg border bg-card">
      <p className="border-b px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</p>
      {rows.length === 0 ? (
        <p className="p-6 text-center text-sm text-muted-foreground">No tonnage for this view.</p>
      ) : (
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-left">{title.replace("Tonnage by ", "")}</th>
              <th className="px-3 py-2 text-right">Moulds</th>
              <th className="px-3 py-2 text-right">Pieces</th>
              <th className="px-3 py-2 text-right">Moulds × cavities × weight</th>
              <th className="px-3 py-2 text-right">Cavities ignored</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map(([name, b]) => (
              <tr key={name}>
                <td className="px-3 py-1.5">
                  <div className="font-medium">{name}</div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded bg-muted"><div className="h-full rounded bg-primary" style={{ width: `${(b.primary / max) * 100}%` }} /></div>
                </td>
                <td className="px-3 py-1.5 text-right tabular-nums">{fmt(b.moulds)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{fmt(b.pieces)}</td>
                <td className="px-3 py-1.5 text-right font-semibold tabular-nums">{fmtT(b.primary)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground">{fmtT(b.basic)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export default function TonnageDetail({ t, period, onClose }: { t: T; period: string; onClose: () => void }) {
  const [view, setView] = useState<View>("day");
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", k);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  const sorted = (m: Map<string, Bucket>, by: "value" | "key" = "value") =>
    Array.from(m.entries()).filter(([, b]) => b.primary || b.basic || b.pieces).sort((a, b) => (by === "key" ? (a[0] < b[0] ? -1 : 1) : b[1].primary - a[1].primary));
  const tables: Record<View, { title: string; rows: [string, Bucket][] }> = {
    day: { title: "Tonnage by day", rows: sorted(t.byDay, "key") },
    furnace: { title: "Tonnage by furnace", rows: sorted(t.byFurnace, "key") },
    grade: { title: "Tonnage by grade", rows: sorted(t.byGrade) },
    customer: { title: "Tonnage by customer", rows: sorted(t.byCustomer) },
    part: { title: "Tonnage by part number", rows: sorted(t.byPart) },
    month: { title: "Tonnage by month", rows: sorted(t.byMonth, "key") },
  };
  const cur = tables[view];

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-foreground/50 p-2 backdrop-blur-[2px] sm:p-6" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Tonnage details" className="flex h-full max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border bg-background shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex shrink-0 items-center justify-between gap-2 border-b bg-card p-4">
          <div>
            <h3 className="text-base font-semibold">Total tonnage</h3>
            <p className="text-xs text-muted-foreground">{period}</p>
          </div>
          <Button size="icon" variant="ghost" aria-label="Close details" onClick={onClose}><X className="h-4 w-4" /></Button>
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Kpi label="Total tonnage" value={fmtT(t.total.primary)} sub="moulds × cavities × casting weight" />
            <Kpi label="Cavities ignored" value={fmtT(t.total.basic)} sub="moulds × casting weight" />
            <Kpi label="Moulds entered" value={fmt(t.moulds)} sub="parts made together count once" />
            <Kpi label="Pieces (cavities)" value={fmt(t.pieces)} sub="moulds × cavities" />
          </div>
          {t.missing.size > 0 && (
            <p className="rounded-lg border border-warning/50 bg-warning/10 p-3 text-sm">
              No casting weight in Product & Engineering for: {Array.from(t.missing).slice(0, 12).join(", ")}{t.missing.size > 12 ? "…" : ""}. Not included.
            </p>
          )}
          <div className="flex flex-wrap gap-2" role="group" aria-label="Tonnage view">
            {VIEWS.map((v) => (
              <Button key={v.id} size="sm" variant={view === v.id ? "default" : "outline"} aria-pressed={view === v.id} onClick={() => setView(v.id)}>{v.label}</Button>
            ))}
          </div>
          <Table title={cur.title} rows={cur.rows} />
        </div>
      </div>
    </div>,
    document.body,
  );
}
