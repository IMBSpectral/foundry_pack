import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Pencil, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useOps } from "@/lib/ops";
import { lunchSlots, settingNum, useSession } from "@/lib/session";
import { selectCls } from "@/components/ops/HourlyEntry";
import { slotEndMs, slotLabel } from "../../../functions/_shared/shifts";

const PAGE_SIZES = [10, 25, 50, 100];

export default function EntryLog({ onEdit }: { onEdit: (date: string, slot: number) => void }) {
  const s = useSession();
  const ops = useOps();
  const target = settingNum(s.settings, "target", 14);
  const off = settingNum(s.settings, "tz", 330);
  const goLive = settingNum(s.settings, "go_live", 0);
  const [day, setDay] = useState("all");
  const [q, setQ] = useState("");
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(0);

  const days = useMemo(() => [...new Set(ops.entries.map((e) => e.date))].sort().reverse(), [ops.entries]);
  const summary = useMemo(
    () =>
      days.map((d) => {
        const es = ops.entries.filter((e) => e.date === d);
        const moulds = es.reduce((a, e) => a + e.moulds, 0);
        const stop = es.reduce((a, e) => a + e.stop_min, 0);
        let expected = 0;
        for (let i = 0; i < 24; i++) {
          const end = slotEndMs(d, i, off);
          if (end <= ops.now && end > goLive && !lunchSlots(s.settings, d).includes(i)) expected++;
        }
        return { d, hours: es.length, expected: Math.max(expected, es.length), moulds, stop, avg: es.length ? moulds / es.length : 0 };
      }),
    [days, ops.entries, ops.now, off, goLive, s.settings],
  );

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return ops.entries
      .filter((e) => day === "all" || e.date === day)
      .filter((e) => {
        if (!term) return true;
        const hay = [e.date, slotLabel(e.slot), String(e.moulds), String(e.stop_min), e.cause, e.breakdown_cat, e.breakdown_sub, e.reason, e.part_no, e.part_name, e.mould_no, e.pattern, e.entered_by]
          .filter((v) => v !== null && v !== undefined && v !== "")
          .join(" ")
          .toLowerCase();
        return hay.includes(term);
      })
      .sort((a, b) => (a.date === b.date ? b.slot - a.slot : a.date < b.date ? 1 : -1));
  }, [ops.entries, day, q]);

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  useEffect(() => { setPage(0); }, [day, q, pageSize]);
  const cur = Math.min(page, pages - 1);
  const rows = filtered.slice(cur * pageSize, cur * pageSize + pageSize);
  const from = filtered.length ? cur * pageSize + 1 : 0;
  const to = Math.min(filtered.length, (cur + 1) * pageSize);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold tracking-tight">Entry log</h2>
        <p className="text-sm text-muted-foreground">Everything operators entered, with how each day compares to the target of {target} per hour.</p>
      </div>
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr><th className="p-3">Day</th><th className="p-3">Hours entered</th><th className="p-3">Moulds</th><th className="p-3">Avg / hour</th><th className="p-3">vs target</th><th className="p-3">Stoppage (min)</th></tr>
          </thead>
          <tbody>
            {summary.length === 0 && <tr><td colSpan={6} className="p-6 text-center text-muted-foreground">No entries yet. Operators' hourly entries will appear here.</td></tr>}
            {summary.map((r) => (
              <tr key={r.d} className="border-t">
                <td className="p-3 font-medium">{r.d}</td>
                <td className="p-3">{r.hours} / {r.expected}</td>
                <td className="p-3 tabular-nums">{r.moulds}</td>
                <td className="p-3 tabular-nums">{r.avg.toFixed(1)}</td>
                <td className={`p-3 tabular-nums ${r.avg >= target ? "text-chart-2" : "text-destructive"}`}>{r.avg >= target ? "+" : ""}{(r.avg - target).toFixed(1)}</td>
                <td className="p-3 tabular-nums">{r.stop}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1"><Label htmlFor="logday">Show day</Label>
          <select id="logday" className={selectCls + " w-44"} value={day} onChange={(e) => setDay(e.target.value)}>
            <option value="all">All days</option>
            {days.map((d) => <option key={d}>{d}</option>)}
          </select>
        </div>
        <div className="min-w-[200px] flex-1 space-y-1"><Label htmlFor="logsearch">Search</Label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input id="logsearch" className="pl-8" placeholder="Part, cause, reason, user, date…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
        <div className="space-y-1"><Label htmlFor="logsize">Rows per page</Label>
          <select id="logsize" className={selectCls + " w-28"} value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))}>
            {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </div>
      </div>
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr><th className="p-3">Day</th><th className="p-3">Hour</th><th className="p-3">Moulds</th><th className="p-3">Stop (min)</th><th className="p-3">Cause</th><th className="p-3">Reason</th><th className="p-3">Part / pattern</th><th className="p-3">By</th><th className="p-3" /></tr>
          </thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={9} className="p-6 text-center text-muted-foreground">{q ? "No entries match your search." : "Nothing to show."}</td></tr>}
            {rows.map((e) => (
              <tr key={e.id} className="border-t">
                <td className="p-3">{e.date}</td>
                <td className="p-3 tabular-nums">{slotLabel(e.slot)}</td>
                <td className={`p-3 tabular-nums ${e.moulds < target ? "text-destructive" : ""}`}>{e.moulds}</td>
                <td className="p-3 tabular-nums">{e.stop_min}</td>
                <td className="p-3">{e.cause ? e.cause + (e.breakdown_cat ? " › " + e.breakdown_cat + (e.breakdown_sub ? " › " + e.breakdown_sub : "") : "") : "–"}</td>
                <td className="p-3">{e.reason || "–"}</td>
                <td className="p-3">{[e.part_no || e.part_name, e.mould_no ? "Mould " + e.mould_no : "", e.pattern ? "Change: " + e.pattern : ""].filter(Boolean).join(" · ") || "–"}</td>
                <td className="p-3">{e.entered_by ?? "–"}</td>
                <td className="p-3">{s.can("entry.edit") && <Button size="icon" variant="ghost" aria-label="Edit entry" onClick={() => onEdit(e.date, e.slot)}><Pencil className="h-4 w-4" /></Button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <span className="text-muted-foreground">Showing {from}–{to} of {filtered.length} entries</span>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" disabled={cur === 0} onClick={() => setPage(cur - 1)}><ChevronLeft className="h-4 w-4" />Previous</Button>
          <span className="tabular-nums">Page {cur + 1} of {pages}</span>
          <Button size="sm" variant="outline" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}>Next<ChevronRight className="h-4 w-4" /></Button>
        </div>
      </div>
    </div>
  );
}
