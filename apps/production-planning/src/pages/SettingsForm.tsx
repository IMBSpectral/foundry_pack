import { useEffect, useState } from "react";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Button, Card, ErrorText, Field, Input, Select, useAction } from "@/kit/ui";
import { capacityFrom, SETTINGS } from "@/lib/model";

export function SettingsForm() {
  const { settings, reload } = useSession();
  const [v, setV] = useState(settings);
  const save = useAction();
  useEffect(() => setV(settings), [settings]);
  const input = (k: string, label: string, hint?: string) => (
    <Field label={label} hint={hint}>
      <Input value={v[k] ?? ""} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
    </Field>
  );
  const cap = capacityFrom(v);
  return (
    <Card title="Settings">
      <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
        <h3 className="text-sm font-semibold sm:col-span-2">Moulding capacity</h3>
        {input("moulds_per_hour", "Moulds per hour")}
        {input("hours_per_day", "Hours per day", "Leave empty if not known yet.")}
        <p className="text-xs text-muted-foreground sm:col-span-2">{cap.mouldsPerDay ? `${cap.mouldsPerDay.toLocaleString()} moulds per day.` : "Not set: the schedule shows load without a capacity line."}</p>
        <h3 className="text-sm font-semibold sm:col-span-2">Furnace capacity</h3>
        {input("heats_per_day", "Heats per day")}
        {input("kg_per_heat", "kg per heat")}
        <p className="text-xs text-muted-foreground sm:col-span-2">{cap.kgPerDay ? `${cap.kgPerDay.toLocaleString()} kg of metal per day.` : "Not set."}</p>
        <h3 className="text-sm font-semibold sm:col-span-2">Days and shifts</h3>
        {input("shifts", "Shifts", "Names separated by commas, e.g. A,B,C. A schedule row is for the whole day or one shift.")}
        {input("day_start_hour", "Production day starts at (hour)", "0–23. Before this hour it is still the previous production day.")}
        {input("tz", "Plant time zone (minutes from UTC)", "330 = UTC+5:30, 0 = UTC, -300 = UTC-5.")}
        <h3 className="text-sm font-semibold sm:col-span-2">Plan approval</h3>
        <Field label="Revision labels">
          <Select value={v.rev_scheme} onChange={(e) => setV({ ...v, rev_scheme: e.target.value })}>
            <option value="numbers">Numbers (1, 2, 3…)</option>
            <option value="letters">Letters (A, B, C…)</option>
          </Select>
        </Field>
        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <input type="checkbox" className="mt-1" checked={v.four_eyes === "1"} onChange={(e) => setV({ ...v, four_eyes: e.target.checked ? "1" : "0" })} />
          <span>
            Four-eyes rule
            <span className="block text-xs text-muted-foreground">Someone other than the person who changed a plan must approve it.</span>
          </span>
        </label>
      </div>
      <ErrorText>{save.error}</ErrorText>
      <Button
        className="mt-4"
        disabled={save.busy}
        onClick={() =>
          void save.run(async () => {
            const values = Object.fromEntries(Object.keys(SETTINGS).map((k) => [k, v[k] ?? ""]));
            const r = await api<{ saved: number }>("settings.save", { values });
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
