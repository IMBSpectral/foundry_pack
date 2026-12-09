import { useEffect, useState } from "react";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Button, Card, ErrorText, Field, Input, Select, useAction } from "@/kit/ui";
import { cyclesOf, PROCESS_LABEL, PROCESSES } from "@/lib/model";

type Row = { name: string; process: string; temp_c: string; soak_min: string; cooling: string };

export function SettingsForm() {
  const { settings, reload } = useSession();
  const [v, setV] = useState(settings);
  const [cycles, setCycles] = useState<Row[]>([]);
  const save = useAction();
  useEffect(() => {
    setV(settings);
    setCycles(cyclesOf(settings).map((c) => ({ name: c.name, process: c.process, temp_c: String(c.temp_c), soak_min: String(c.soak_min), cooling: c.cooling })));
  }, [settings]);
  const set = (k: string) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const setRow = (i: number, p: Partial<Row>) => setCycles(cycles.map((r, j) => (j === i ? { ...r, ...p } : r)));
  return (
    <Card title="Settings">
      <div className="grid max-w-3xl gap-4 sm:grid-cols-2">
        <Field label="Production day starts at (hour, 0–23)" hint="7 means a day runs 07:00 to 07:00 the next morning.">
          <Input inputMode="numeric" value={v.day_start_hour ?? ""} onChange={set("day_start_hour")} />
        </Field>
        <Field label="Plant time zone (minutes ahead of UTC)" hint="330 for India, 0 for UTC, -300 for US Eastern.">
          <Input inputMode="numeric" value={v.tz ?? ""} onChange={set("tz")} />
        </Field>
        <Field label="Treatment furnaces" hint="Separated by commas.">
          <Input value={v.furnaces ?? ""} onChange={set("furnaces")} />
        </Field>
        <Field label="Days of casting lots to offer (1–92)" hint="How far back the load form lists lots from Shakeout & Recovery.">
          <Input inputMode="numeric" value={v.lot_days ?? ""} onChange={set("lot_days")} />
        </Field>
        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <input type="checkbox" className="mt-1" checked={v.require_lot_link === "1"} onChange={(e) => setV({ ...v, require_lot_link: e.target.checked ? "1" : "0" })} />
          <span>
            Lots must come from Shakeout & Recovery
            <span className="block text-xs text-muted-foreground">When on, nobody can type a lot by hand.</span>
          </span>
        </label>
        <div className="space-y-2 sm:col-span-2">
          <p className="text-xs font-medium text-muted-foreground">Cycle recipes</p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-muted-foreground"><th className="px-1">Name</th><th className="px-1">Process</th><th className="px-1">Temp °C</th><th className="px-1">Soak min</th><th className="px-1">Cooling</th><th /></tr></thead>
              <tbody>
                {cycles.map((r, i) => (
                  <tr key={i}>
                    <td className="p-1"><Input value={r.name} onChange={(e) => setRow(i, { name: e.target.value })} className="w-28" /></td>
                    <td className="p-1">
                      <Select value={r.process} onChange={(e) => setRow(i, { process: e.target.value })} className="w-40">
                        {PROCESSES.map((p) => <option key={p} value={p}>{PROCESS_LABEL[p]}</option>)}
                      </Select>
                    </td>
                    <td className="p-1"><Input inputMode="numeric" value={r.temp_c} onChange={(e) => setRow(i, { temp_c: e.target.value })} className="w-20" /></td>
                    <td className="p-1"><Input inputMode="numeric" value={r.soak_min} onChange={(e) => setRow(i, { soak_min: e.target.value })} className="w-20" /></td>
                    <td className="p-1"><Input value={r.cooling} onChange={(e) => setRow(i, { cooling: e.target.value })} className="w-32" placeholder="Air cool" /></td>
                    <td className="p-1">{cycles.length > 1 && <Button type="button" size="sm" tone="ghost" onClick={() => setCycles(cycles.filter((_, j) => j !== i))}>✕</Button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Button type="button" size="sm" tone="outline" onClick={() => setCycles([...cycles, { name: "", process: "annealing", temp_c: "", soak_min: "", cooling: "" }])}>Add a recipe</Button>
          <p className="text-[11px] text-muted-foreground">A batch keeps the recipe's values from when it was loaded; changing a recipe doesn't change past batches.</p>
        </div>
      </div>
      <ErrorText>{save.error}</ErrorText>
      <Button
        className="mt-4"
        disabled={save.busy}
        onClick={() =>
          void save.run(async () => {
            const list = cycles.filter((r) => r.name.trim()).map((r) => ({ name: r.name.trim(), process: r.process, temp_c: r.temp_c, soak_min: r.soak_min, cooling: r.cooling }));
            const r = await api<{ saved: number }>("settings.save", {
              values: { day_start_hour: v.day_start_hour, tz: v.tz, furnaces: v.furnaces, lot_days: v.lot_days, require_lot_link: v.require_lot_link, cycles: JSON.stringify(list) },
            });
            toast.success(r.saved ? "Settings saved" : "Nothing changed");
            await reload();
          })
        }
      >
        Save settings
      </Button>
    </Card>
  );
}
