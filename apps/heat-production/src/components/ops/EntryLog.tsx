import { useMemo, useState } from "react";
import { useAuth } from "@/lib/auth";
import { RotateCcw, Trash2 } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FURNACES, customerOf, partOf } from "@/lib/furnace";
import { useStore } from "@/lib/store";
import { useDrill } from "@/components/dash/DrillPanel";

export default function EntryLog() {
  const { data, deleteEntry, resetDemo } = useStore();
  const { open } = useDrill();
  const { can, role } = useAuth();
  const canDel = can("log", "delete");
  const [q, setQ] = useState("");
  const [f, setF] = useState("");
  const [limit, setLimit] = useState(50);
  const rows = useMemo(() => {
    const s = q.toLowerCase();
    return [...data.entries].reverse().filter((e) => (!f || e.furnace === f) && (!s || `${e.heat_code} ${e.part_no} ${partOf(e.part_no)?.part_name} ${customerOf(e.part_no)} ${e.reason}`.toLowerCase().includes(s)));
  }, [data.entries, q, f]);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input className="h-9 max-w-xs" placeholder="Search heat, part, customer, reason" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Furnace" className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={f} onChange={(e) => setF(e.target.value)}>
          <option value="">All furnaces</option>
          {FURNACES.map((x) => <option key={x}>{x}</option>)}
        </select>
        <span className="text-sm text-muted-foreground">{rows.length} entries</span>
        {role === "admin" && <Button variant="outline" size="sm" className="ml-auto" onClick={() => { if (window.confirm("Replace all data with fresh dummy data for this month?")) { resetDemo(); toast.success("Dummy data reloaded"); } }}>
          <RotateCcw className="mr-1.5 h-4 w-4" />Reset dummy data
        </Button>}
      </div>
      <div className="overflow-x-auto glass-panel rounded-xl">
        <table className="w-full min-w-[900px] text-sm">
          <thead className="bg-muted/60 text-left text-xs text-muted-foreground">
            <tr><th className="px-3 py-2">Hour</th><th className="px-3 py-2">Furnace</th><th className="px-3 py-2">Heat code</th><th className="px-3 py-2">Part</th><th className="px-3 py-2">Customer</th><th className="px-3 py-2 text-right">Heats</th><th className="px-3 py-2 text-right">Moulds</th><th className="px-3 py-2">Reason</th><th className="px-3 py-2 text-right">Stoppage</th><th className="w-10" /></tr>
          </thead>
          <tbody>
            {rows.slice(0, limit).map((e) => (
              <tr key={e.id} className="cursor-pointer border-t hover:bg-muted/50" onClick={() => open({ heat: e.heat_code })}>
                <td className="px-3 py-2 tabular-nums">{e.ts.replace("T", " ")}</td>
                <td className="px-3 py-2"><Badge variant="secondary">{e.furnace}</Badge></td>
                <td className="px-3 py-2">{e.heat_code}</td>
                <td className="px-3 py-2">{e.part_no} · {partOf(e.part_no)?.part_name}</td>
                <td className="px-3 py-2">{customerOf(e.part_no)}</td>
                <td className={`px-3 py-2 text-right tabular-nums ${e.heats < e.hours ? "font-semibold text-destructive" : ""}`}>{e.heats}/{e.hours}</td>
                <td className="px-3 py-2 text-right tabular-nums">{e.moulds ?? "–"}</td>
                <td className="px-3 py-2 text-muted-foreground">{e.reason}</td>
                <td className="px-3 py-2 text-right tabular-nums">{e.stop_min ? `${e.stop_min} min` : ""}</td>
                <td className="px-1">{canDel && <Button size="icon" variant="ghost" aria-label="Delete entry" onClick={(ev) => { ev.stopPropagation(); if (window.confirm(`Delete ${e.heat_code}?`)) { deleteEntry(e.id); toast.success("Entry deleted"); } }}><Trash2 className="h-4 w-4" /></Button>}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={10} className="p-8 text-center text-muted-foreground">No entries match.</td></tr>}
          </tbody>
        </table>
        {rows.length > limit && <button className="w-full border-t py-2 text-sm text-primary hover:bg-muted/50" onClick={() => setLimit(limit + 100)}>Show more ({rows.length - limit} left)</button>}
      </div>
    </div>
  );
}
