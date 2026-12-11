import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FURNACES, type Entry } from "@/lib/furnace";
import { fmtT, normPart, notReadyText, partsOfEntry, useTonnage, type Bucket } from "@/lib/tonnage";
import { ChartCard, Empty, FCOLOR, Kpi, SERIES, axisProps, fmt, tooltipStyle } from "./shared";

type Basis = "primary" | "basic";
const BASIS: { id: Basis; label: string }[] = [
  { id: "primary", label: "Moulds × cavities × weight" },
  { id: "basic", label: "Moulds × weight" },
];
const r2 = (n: number) => Math.round(n * 100) / 100;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1] ?? m.slice(5, 7)} ${m.slice(0, 4)}`;

function tonBars({ data, color, cells }: { data: { name: string; value: number }[]; color?: string; cells?: string[] }) {
  return (h: number) => (
    <ResponsiveContainer width="100%" height={h}>
      <BarChart data={data} margin={{ left: -10, right: 8 }}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
        <XAxis dataKey="name" {...axisProps} />
        <YAxis {...axisProps} />
        <Tooltip {...tooltipStyle} formatter={(v: number) => [`${v} t`, "Tonnage"]} />
        <Bar dataKey="value" name="Tonnage" fill={color} radius={[4, 4, 0, 0]}>
          {cells?.map((c, i) => <Cell key={i} fill={c} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

export default function Tonnage({ entries, days }: { entries: Entry[]; days: string[] }) {
  const t = useTonnage(entries);
  const [basis, setBasis] = useState<Basis>("primary");
  const pick = (b?: Bucket) => r2(b ? b[basis] : 0);
  const list = (m: Map<string, Bucket>) => Array.from(m.entries()).map(([name, b]) => ({ name, value: pick(b) })).filter((x) => x.value > 0).sort((a, b) => b.value - a.value);

  const why = notReadyText(t);
  if (why) return <Empty text={why} />;

  const perDay = days.map((d) => ({ name: `${d.slice(8, 10)}/${d.slice(5, 7)}`, value: pick(t.byDay.get(d)) }));
  const perMonth = Array.from(t.byMonth.keys()).sort().map((m) => ({ name: monthLabel(m), value: pick(t.byMonth.get(m)) }));
  const perFurnace = FURNACES.map((f) => ({ name: f, value: pick(t.byFurnace.get(f)) }));
  const perCustomer = list(t.byCustomer);
  const perGrade = list(t.byGrade);
  const perPart = list(t.byPart).slice(0, 10);
  const unit = basis === "primary" ? "moulds × cavities × weight" : "moulds × weight";

  // The parts logged in this period and what the masters say about each.
  const logged = Array.from(new Set(entries.filter((e) => (e.moulds ?? 0) > 0).flatMap((e) => partsOfEntry(e.part_no)))).sort();
  const partRows = logged.map((p) => {
    const k = normPart(p);
    const info = t.ctx?.parts.get(k);
    const cav = t.ctx?.cavities.get(k);
    return { part: p, weight: info?.weight_kg ?? null, grade: info?.grade || "", cav: typeof cav === "number" ? cav : null, inProduct: !!info, pair: t.ctx?.pairs.codeOf.get(k) ?? "" };
  });

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Total tonnage" value={fmtT(t.total.primary)} sub="moulds × cavities × casting weight" />
        <Kpi label="Tonnage, cavities ignored" value={fmtT(t.total.basic)} sub="moulds × casting weight" />
        <Kpi label="Pieces (cavities)" value={fmt(t.pieces)} sub="moulds × cavities per part" />
        <Kpi label="Moulds counted" value={fmt(t.moulds)} sub="parts made together count once" />
      </div>
      <div className="no-print flex flex-wrap items-center gap-2 glass-panel rounded-xl p-3" role="group" aria-label="Tonnage figure">
        <span className="text-xs font-medium text-muted-foreground">Charts show</span>
        {BASIS.map((b) => (
          <Button key={b.id} size="sm" variant={basis === b.id ? "default" : "outline"} aria-pressed={basis === b.id} onClick={() => setBasis(b.id)}>{b.label}</Button>
        ))}
        <Button size="sm" variant="ghost" className="ml-auto" onClick={() => void t.reload()}><RefreshCw className="mr-1.5 h-4 w-4" />Reload part data</Button>
      </div>
      {!t.pattern.linked && (
        <p className="rounded-lg border border-warning/50 bg-warning/10 p-3 text-sm">Pattern & Tooling (03) is not connected, so every part is counted as 1 cavity per mould. Link it to get real cavities.</p>
      )}
      {t.pattern.linked && t.pattern.error && <p className="rounded-lg border border-warning/50 bg-warning/10 p-3 text-sm">Pattern & Tooling is not answering ({t.pattern.error}), so every part is counted as 1 cavity per mould.</p>}
      {t.missing.size > 0 && (
        <p className="rounded-lg border border-warning/50 bg-warning/10 p-3 text-sm">
          {t.missing.size} part number{t.missing.size === 1 ? " has" : "s have"} moulds but no casting weight in Product & Engineering, so {t.missing.size === 1 ? "it is" : "they are"} not in the tonnage: {Array.from(t.missing).slice(0, 8).join(", ")}{t.missing.size > 8 ? "…" : ""}.
        </p>
      )}
      {t.pattern.linked && !t.pattern.error && t.noCavity.size > 0 && (
        <p className="rounded-lg border border-warning/50 bg-warning/10 p-3 text-sm">
          No single cavity count in Pattern & Tooling for {Array.from(t.noCavity).slice(0, 8).join(", ")}{t.noCavity.size > 8 ? "…" : ""}: counted as 1 cavity here, and left out of the weight sent to other modules.
        </p>
      )}
      {t.total.primary === 0 ? (
        <Empty text="No tonnage in this period: no heats with moulds and a known part weight." />
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-3">
            <ChartCard title="Tonnage per day" hint={`Tonnes per day · ${unit}`} className="lg:col-span-2">
              {tonBars({ data: perDay, color: "hsl(var(--s1))" })}
            </ChartCard>
            <ChartCard title="Tonnage by furnace" hint="Tonnes made on each furnace">
              {tonBars({ data: perFurnace, cells: perFurnace.map((f) => FCOLOR[f.name as keyof typeof FCOLOR]) })}
            </ChartCard>
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <ChartCard title="Tonnage by grade" hint="Grade = the part's material code in Product & Engineering">
              {tonBars({ data: perGrade, cells: perGrade.map((_, i) => SERIES[i % SERIES.length]) })}
            </ChartCard>
            <ChartCard title="Tonnage by customer" hint="Customer from the part list">
              {tonBars({ data: perCustomer, cells: perCustomer.map((_, i) => SERIES[(i + 4) % SERIES.length]) })}
            </ChartCard>
            <ChartCard title="Tonnage by month" hint="Months inside the selected dates">
              {tonBars({ data: perMonth, color: "hsl(var(--s2))" })}
            </ChartCard>
          </div>
          <ChartCard title="Tonnage by part number (top 10)" hint="Parts with the most tonnes">
            {(h) => (
              <ResponsiveContainer width="100%" height={Math.max(h, perPart.length * 30)}>
                <BarChart data={perPart} layout="vertical" margin={{ left: 30, right: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="hsl(var(--border))" />
                  <XAxis type="number" {...axisProps} />
                  <YAxis type="category" dataKey="name" width={150} {...axisProps} />
                  <Tooltip {...tooltipStyle} formatter={(v: number) => [`${v} t`, "Tonnage"]} />
                  <Bar dataKey="value" name="Tonnage" fill="hsl(var(--s3))" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </ChartCard>
        </>
      )}
      {partRows.length > 0 && (
        <div className="glass-panel overflow-hidden rounded-xl">
          <div className="p-4 pb-2">
            <h3 className="text-base font-semibold">Part data used</h3>
            <p className="text-xs text-muted-foreground">Parts logged with moulds in this period. Weights and grades are kept in Product & Engineering, cavities in Pattern & Tooling: change them there.</p>
          </div>
          <div className="max-h-[28rem] overflow-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="sticky top-0 bg-card text-left text-xs uppercase text-muted-foreground">
                <tr><th className="p-2 pl-4">Part number</th><th className="p-2">Grade</th><th className="p-2 text-right">Casting weight (kg)</th><th className="p-2 text-right">Cavities</th><th className="p-2">Made with</th><th className="p-2 pr-4">Status</th></tr>
              </thead>
              <tbody>
                {partRows.map((r) => {
                  const status = !r.inProduct ? "Not in Product & Engineering" : r.weight === null ? "No weight" : t.pattern.linked && !t.pattern.error && r.cav === null ? "No single cavity count" : "OK";
                  return (
                    <tr key={r.part} className="border-t">
                      <td className="p-2 pl-4 font-medium">{r.part}</td>
                      <td className="p-2">{r.grade || "–"}</td>
                      <td className="p-2 text-right tabular-nums">{r.weight ?? "–"}</td>
                      <td className="p-2 text-right tabular-nums">{r.cav ?? "–"}</td>
                      <td className="p-2 text-xs text-muted-foreground">{r.pair ? (t.ctx?.pairs.members.get(r.pair) ?? []).filter((k) => k !== normPart(r.part)).join(", ") : ""}</td>
                      <td className={`p-2 pr-4 text-xs ${status === "OK" ? "text-success" : "text-destructive"}`}>{status}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <p className="text-xs text-muted-foreground">Tonnage = moulds × cavities × casting weight ÷ 1,000. Moulds come from the heat entries, cavities from Pattern & Tooling, casting weights (gross, or net when no gross is set) and grades from Product & Engineering. Parts made together in one mould share its moulds, so each of them counts those moulds.</p>
    </div>
  );
}
