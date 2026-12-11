import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Download, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useOps } from "@/lib/ops";
import { selectCls } from "@/components/ops/HourlyEntry";
import PartAnalysis, { mouldsWithParts } from "@/components/ops/PartAnalysis";
import { aggregatePartMoulds, type PartTotal } from "../../../functions/_shared/partmoulds";
import { partKey } from "../../../functions/_shared/pairing";
import { usePairing } from "@/lib/pairing";

type Key = keyof PartTotal | "avg";
const COLS: { key: Key; label: string; num?: boolean }[] = [
  { key: "part_no", label: "Part number" },
  { key: "part_name", label: "Part name" },
  { key: "total_moulds", label: "Total moulds", num: true },
  { key: "hours_run", label: "Hours run", num: true },
  { key: "avg", label: "Moulds / hour", num: true },
  { key: "first_date", label: "First date" },
  { key: "last_date", label: "Last date" },
];
const PAGE_SIZES = [10, 25, 50, 100];

const val = (r: PartTotal, k: Key) => (k === "avg" ? (r.hours_run ? r.total_moulds / r.hours_run : 0) : r[k]);

export default function PartTotals() {
  const ops = useOps();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [q, setQ] = useState("");
  const [minM, setMinM] = useState("");
  const [sort, setSort] = useState<{ key: Key; dir: 1 | -1 }>({ key: "total_moulds", dir: -1 });
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(0);
  // Cavities per mould (Pattern & Tooling's approved layout, else Part pairing) give an estimate of pieces.
  // Parts of one pair each count the full moulds of the hours they ran together.
  const pair = usePairing();
  const info = useMemo(() => new Map(pair.pairing.parts.map((p) => [partKey(p.part_no), p])), [pair.pairing]);
  const linked = pair.cavities.size > 0;
  const est = (r: PartTotal) => {
    const c = pair.cavities.get(partKey(r.part_no));
    return c ? r.total_moulds * c : null;
  };

  const scoped = useMemo(() => ops.entries.filter((e) => (!from || e.date >= from) && (!to || e.date <= to)), [ops.entries, from, to]);
  const all = useMemo(() => aggregatePartMoulds(scoped, pair.pairOf), [scoped, pair.pairOf]);
  // Moulds of the hours with a part, counted once (paired parts share their moulds, so part totals are not added up).
  const grand = useMemo(() => mouldsWithParts(scoped), [scoped]);
  const estTotal = linked ? all.reduce((a, r) => a + (est(r) ?? 0), 0) : 0;

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    const min = Number(minM) || 0;
    return all
      .filter((r) => r.total_moulds >= min)
      .filter((r) => !term || `${r.part_no} ${r.part_name}`.toLowerCase().includes(term))
      .sort((a, b) => {
        const x = val(a, sort.key), y = val(b, sort.key);
        const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true });
        return c * sort.dir || a.part_no.localeCompare(b.part_no);
      });
  }, [all, q, minM, sort]);

  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  useEffect(() => { setPage(0); }, [q, minM, from, to, pageSize, sort]);
  const cur = Math.min(page, pages - 1);
  const view = rows.slice(cur * pageSize, cur * pageSize + pageSize);

  const toggle = (key: Key) => setSort((s) => (s.key === key ? { key, dir: (s.dir * -1) as 1 | -1 } : { key, dir: key === "part_no" || key === "part_name" ? 1 : -1 }));

  const exportCsv = () => {
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [[...COLS.map((c) => esc(c.label)), ...(linked ? [esc("Estimated pieces (moulds x cavities)")] : [])].join(",")];
    for (const r of rows) lines.push([...COLS.map((c) => esc(c.key === "avg" ? (val(r, "avg") as number).toFixed(1) : r[c.key as keyof PartTotal])), ...(linked ? [esc(est(r) ?? "")] : [])].join(","));
    const url = URL.createObjectURL(new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `moulds-per-part${from ? "-from-" + from : ""}${to ? "-to-" + to : ""}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold tracking-tight">Moulds per part number</h2>
        <p className="text-sm text-muted-foreground">Built from the hourly entries operators saved. When an hour has several parts, the moulds entered per part are used; parts of one pair each count every mould of the pair; older entries are split equally.</p>
      </div>
      {pair.pattern.linked && pair.pattern.error && <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">Pattern & Tooling couldn't be reached ({pair.pattern.error}), so only this app's own pairing and cavities are used.</p>}
      <div className={"grid gap-3 " + (linked ? "sm:grid-cols-4" : "sm:grid-cols-3")}>
        <Card className="p-4"><p className="text-xs text-muted-foreground">Part numbers with moulds</p><p className="text-2xl font-semibold tabular-nums">{all.length}</p></Card>
        <Card className="p-4"><p className="text-xs text-muted-foreground">Total moulds</p><p className="text-2xl font-semibold tabular-nums">{grand.toLocaleString()}</p></Card>
        <Card className="p-4"><p className="text-xs text-muted-foreground">Entries counted</p><p className="text-2xl font-semibold tabular-nums">{scoped.length.toLocaleString()}</p></Card>
        {linked && <Card className="p-4"><p className="text-xs text-muted-foreground">Estimated pieces <span className="rounded bg-amber-100 px-1 text-[10px] font-medium text-amber-800">estimate</span></p><p className="text-2xl font-semibold tabular-nums">{estTotal.toLocaleString()}</p></Card>}
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[200px] flex-1 space-y-1"><Label htmlFor="ptq">Search</Label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input id="ptq" className="pl-8" placeholder="Part number or name…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
        <div className="space-y-1"><Label htmlFor="ptf">From date</Label><Input id="ptf" type="date" className="w-40" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
        <div className="space-y-1"><Label htmlFor="ptt">To date</Label><Input id="ptt" type="date" className="w-40" value={to} onChange={(e) => setTo(e.target.value)} /></div>
        <div className="space-y-1"><Label htmlFor="ptm">Min moulds</Label><Input id="ptm" type="number" min={0} className="w-28" placeholder="0" value={minM} onChange={(e) => setMinM(e.target.value)} /></div>
        <div className="space-y-1"><Label htmlFor="pts">Rows per page</Label>
          <select id="pts" className={selectCls + " w-28"} value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))}>
            {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </div>
        <Button variant="outline" onClick={exportCsv} disabled={!rows.length}><Download className="mr-1.5 h-4 w-4" />Export CSV</Button>
      </div>
      <PartAnalysis entries={scoped} totals={all} pairOf={pair.pairOf} onPick={setQ} />
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr>
              {COLS.map((c) => (
                <th key={c.key} className="p-3" aria-sort={sort.key === c.key ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
                  <button type="button" onClick={() => toggle(c.key)} className="inline-flex items-center gap-1 font-medium hover:text-foreground">
                    {c.label}
                    {sort.key === c.key && (sort.dir === 1 ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
                  </button>
                </th>
              ))}
              {linked && <th className="p-3" title="Moulds × cavities per mould (Pattern & Tooling's approved layout, or Part pairing). Not a count of good castings.">Est. pieces*</th>}
            </tr>
          </thead>
          <tbody>
            {view.length === 0 && <tr><td colSpan={COLS.length + (linked ? 1 : 0)} className="p-6 text-center text-muted-foreground">{ops.entries.length === 0 ? "No entries yet. Parts appear here once hourly entries with a part number are saved." : "No part numbers match these filters."}</td></tr>}
            {view.map((r) => (
              <tr key={r.part_no} className="border-t">
                <td className="p-3 font-medium">{r.part_no}</td>
                <td className="p-3">{r.part_name || "–"}</td>
                <td className="p-3 tabular-nums">{r.total_moulds.toLocaleString()}</td>
                <td className="p-3 tabular-nums">{r.hours_run}</td>
                <td className="p-3 tabular-nums">{(r.total_moulds / r.hours_run).toFixed(1)}</td>
                <td className="p-3 tabular-nums">{r.first_date}</td>
                <td className="p-3 tabular-nums">{r.last_date}</td>
                {linked && (() => {
                  const e = est(r);
                  const c = info.get(partKey(r.part_no));
                  const title = c?.source === "pattern" ? `Patterns: ${c.patterns.join(", ")}` : c?.source === "local" ? "Cavities from Part pairing" : "No cavities set for this part";
                  return <td className="p-3 tabular-nums" title={title}>{e !== null ? `~${e.toLocaleString()}` : c?.source === "pattern" ? "varies" : "–"}</td>;
                })()}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {linked && <p className="text-xs text-muted-foreground">* Estimated pieces = moulds × cavities per mould, from the part's approved layout in Pattern & Tooling or, for other parts, from Part pairing. It is an estimate, not a count of good castings. "varies" means the part is made by layouts with different cavity counts.</p>}
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <span className="text-muted-foreground">Showing {rows.length ? cur * pageSize + 1 : 0}–{Math.min(rows.length, (cur + 1) * pageSize)} of {rows.length} part numbers</span>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" disabled={cur === 0} onClick={() => setPage(cur - 1)}><ChevronLeft className="h-4 w-4" />Previous</Button>
          <span className="tabular-nums">Page {cur + 1} of {pages}</span>
          <Button size="sm" variant="outline" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}>Next<ChevronRight className="h-4 w-4" /></Button>
        </div>
      </div>
    </div>
  );
}
