import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { f0, f1, pct } from "@/lib/analytics";
import { HOUR_LABELS, type DayRec } from "@/lib/data";
import { inRange, reasonImpact, type ReasonRow } from "@/lib/period";
import { CAT_COLOR, Kpi, Section } from "./shared";

type SortKey = "min" | "entries" | "days" | "lostBoxes";

const selectCls = "h-10 rounded-md border border-input bg-background px-3 text-sm";

/** Working hours affected by each reason, with search, date range, cause filter and the days it happened on. */
export default function ReasonImpact({ target, days, onPick }: { target: number; days: DayRec[]; onPick: (d: string) => void }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [sort, setSort] = useState<SortKey>("min");
  const [sel, setSel] = useState<string | null>(null);

  const scoped = useMemo(() => (from || to ? inRange(days, from || "0000-00-00", to || "9999-12-31") : days), [days, from, to]);
  const imp = useMemo(() => reasonImpact(target, scoped), [target, scoped]);
  const cats = useMemo(() => [...new Set(imp.rows.map((r) => r.cat))], [imp.rows]);
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return imp.rows
      .filter((r) => (!cat || r.cat === cat) && (!s || r.reason.toLowerCase().includes(s) || r.cat.toLowerCase().includes(s)))
      .sort((a, b) => (sort === "min" ? b.min - a.min : b[sort] - a[sort]));
  }, [imp.rows, q, cat, sort]);
  const shown = rows.reduce((s, r) => s + r.min, 0);
  const picked: ReasonRow | undefined = rows.find((r) => r.key === sel);
  const byDay = useMemo(() => {
    if (!picked) return [];
    const m = new Map<string, { label: string; min: number; slots: number[] }>();
    for (const o of picked.occurrences) {
      const cur = m.get(o.date) ?? { label: o.label, min: 0, slots: [] };
      cur.min += o.min;
      if (o.slot !== undefined) cur.slots.push(o.slot);
      m.set(o.date, cur);
    }
    return [...m.entries()].sort(([a], [b]) => b.localeCompare(a));
  }, [picked]);

  return (
    <Section title="Working hours affected by each reason" hint="Stopped minutes ÷ 60, from the stoppage, cause and reason on each hourly entry. Pick a date range, search a reason, then click a row to see the days and hours.">
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-muted-foreground" htmlFor="ri-from">From</label>
          <Input id="ri-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" />
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-medium text-muted-foreground" htmlFor="ri-to">To</label>
          <Input id="ri-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-40" />
        </div>
        {(from || to) && <Button variant="outline" onClick={() => { setFrom(""); setTo(""); }}>All days</Button>}
        <div>
          <label className="mb-1.5 block text-xs font-medium text-muted-foreground" htmlFor="ri-cat">Cause</label>
          <select id="ri-cat" className={selectCls} value={cat} onChange={(e) => setCat(e.target.value)}>
            <option value="">All causes</option>
            {cats.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-medium text-muted-foreground" htmlFor="ri-sort">Rank by</label>
          <select id="ri-sort" className={selectCls} value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
            <option value="min">Hours affected</option>
            <option value="entries">Times it happened</option>
            <option value="days">Days affected</option>
            <option value="lostBoxes">Boxes lost</option>
          </select>
        </div>
        <div className="relative min-w-48 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a reason…" aria-label="Search reasons" className="pl-9" />
        </div>
      </div>

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Working hours affected" value={`${f1(imp.totalMin / 60)} h`} sub={`${pct(imp.schedHrs ? imp.totalMin / 60 / imp.schedHrs : 0)} of ${f0(imp.schedHrs)} scheduled hours`} tone={imp.totalMin ? "bad" : "default"} />
        <Kpi label="Boxes lost to stoppage" value={f0(imp.lostBoxes)} sub={`at ${target} boxes per hour`} />
        <Kpi label="Distinct reasons" value={f0(imp.rows.length)} sub={`across ${cats.length} causes`} />
        <Kpi label="In the list below" value={`${f1(shown / 60)} h`} sub={`${rows.length} reasons shown`} />
      </div>

      {!rows.length ? (
        <p className="py-6 text-center text-sm text-muted-foreground">{imp.rows.length ? "No reason matches the search or filter." : "No stoppage is logged in this period."}</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <div className="max-h-[28rem] overflow-auto rounded-md border">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-card text-left text-xs text-muted-foreground">
                <tr>
                  <th className="p-2">Reason</th><th>Cause</th><th className="text-right">Hours affected</th><th className="text-right">Times</th>
                  <th className="text-right">Days</th><th className="text-right">% of sched. hours</th><th className="p-2 text-right">Boxes lost</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.key} onClick={() => setSel(r.key === sel ? null : r.key)} className={`cursor-pointer border-t align-top hover:bg-muted/50 ${r.key === sel ? "bg-muted" : ""}`}>
                    <td className="max-w-56 p-2">{r.reason}</td>
                    <td><Badge variant="outline" style={{ borderColor: CAT_COLOR[r.cat] }}>{r.cat}</Badge></td>
                    <td className="text-right font-medium">{f1(r.hours)} h</td>
                    <td className="text-right">{r.entries}</td>
                    <td className="text-right">{r.days}</td>
                    <td className="text-right">{(r.shareOfSched * 100).toFixed(1)}%</td>
                    <td className="p-2 text-right font-medium">{f0(r.lostBoxes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="rounded-md border p-3 text-sm">
            {!picked ? (
              <p className="text-muted-foreground">Click a reason to see exactly which days and hours it stopped the line.</p>
            ) : (
              <>
                <p className="font-medium">{picked.reason}</p>
                <p className="mb-2 text-xs text-muted-foreground">
                  {picked.cat} · {f1(picked.hours)} h affected · {picked.slots} hour(s) on {picked.days} day(s) · {pct(picked.shareOfStop)} of all stoppage time
                </p>
                <ul className="max-h-80 space-y-1.5 overflow-auto">
                  {byDay.map(([date, d]) => (
                    <li key={date} className="flex items-start justify-between gap-2 border-t pt-1.5 first:border-0 first:pt-0">
                      <div>
                        <button className="text-primary hover:underline" onClick={() => onPick(date)}>{d.label}</button>
                        {!!d.slots.length && (
                          <p className="text-xs text-muted-foreground">{[...d.slots].sort((a, b) => a - b).map((s) => HOUR_LABELS[s]).join(", ")}</p>
                        )}
                      </div>
                      <span className="shrink-0 font-medium">{f1(d.min / 60)} h</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </div>
      )}
    </Section>
  );
}
