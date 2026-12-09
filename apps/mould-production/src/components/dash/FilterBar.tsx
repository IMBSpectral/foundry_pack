import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { HOUR_LABELS } from "@/lib/data";
import { describeFilter, type DashFilter, type FilterMode } from "@/lib/liveDays";
import { cn } from "@/lib/utils";
import { slotLabel } from "../../../functions/_shared/shifts";

const MODES: { id: FilterMode; label: string }[] = [
  { id: "hours", label: "Hours" },
  { id: "day", label: "Day / Date" },
  { id: "month", label: "Month" },
  { id: "range", label: "Range" },
];

const selectCls = "h-10 rounded-md border border-input bg-background px-3 text-sm";

export default function FilterBar({ filter, onChange, today }: { filter: DashFilter; onChange: (f: DashFilter) => void; today: string }) {
  const set = (p: Partial<DashFilter>) => onChange({ ...filter, ...p });
  return (
    <Card className="flex flex-wrap items-end gap-4 p-3 sm:p-4">
      <div>
        <p className="mb-1.5 text-xs font-medium text-muted-foreground">Show</p>
        <div className="inline-flex rounded-md border p-0.5" role="tablist" aria-label="Filter by">
          {MODES.map((m) => (
            <button
              key={m.id}
              role="tab"
              aria-selected={filter.mode === m.id}
              onClick={() => set({ mode: m.id })}
              className={cn("rounded px-3 py-1.5 text-sm font-medium transition-colors", filter.mode === m.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {filter.mode === "hours" && (
        <>
          <div>
            <label htmlFor="f-from-h" className="mb-1.5 block text-xs font-medium text-muted-foreground">From hour</label>
            <select id="f-from-h" className={selectCls} value={filter.fromSlot} onChange={(e) => set({ fromSlot: Number(e.target.value) })}>
              {HOUR_LABELS.map((l, i) => <option key={l} value={i}>{l}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="f-to-h" className="mb-1.5 block text-xs font-medium text-muted-foreground">To hour</label>
            <select id="f-to-h" className={selectCls} value={filter.toSlot} onChange={(e) => set({ toSlot: Number(e.target.value) })}>
              {HOUR_LABELS.map((l, i) => <option key={l} value={i}>{l}</option>)}
            </select>
          </div>
        </>
      )}
      {filter.mode === "day" && (
        <div>
          <label htmlFor="f-date" className="mb-1.5 block text-xs font-medium text-muted-foreground">Date</label>
          <Input id="f-date" type="date" className="w-44" max={today} value={filter.date} onChange={(e) => set({ date: e.target.value || today })} />
        </div>
      )}
      {filter.mode === "month" && (
        <div>
          <label htmlFor="f-month" className="mb-1.5 block text-xs font-medium text-muted-foreground">Month</label>
          <Input id="f-month" type="month" className="w-44" max={today.slice(0, 7)} value={filter.month} onChange={(e) => set({ month: e.target.value || today.slice(0, 7) })} />
        </div>
      )}
      {filter.mode === "range" && (
        <>
          <div>
            <label htmlFor="f-from" className="mb-1.5 block text-xs font-medium text-muted-foreground">From</label>
            <Input id="f-from" type="date" className="w-44" max={today} value={filter.from} onChange={(e) => set({ from: e.target.value || filter.from })} />
          </div>
          <div>
            <label htmlFor="f-to" className="mb-1.5 block text-xs font-medium text-muted-foreground">To</label>
            <Input id="f-to" type="date" className="w-44" max={today} value={filter.to} onChange={(e) => set({ to: e.target.value || filter.to })} />
          </div>
        </>
      )}
      <p className="ml-auto text-xs text-muted-foreground">Showing: <b className="text-foreground">{describeFilter(filter, slotLabel)}</b></p>
    </Card>
  );
}
