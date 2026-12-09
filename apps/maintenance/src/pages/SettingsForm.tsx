import { useEffect, useState } from "react";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Button, Card, ErrorText, Field, Input, useAction } from "@/kit/ui";

export function SettingsForm() {
  const { settings, reload } = useSession();
  const [v, setV] = useState(settings);
  const save = useAction();
  useEffect(() => setV(settings), [settings]);
  const set = (k: string) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  return (
    <Card title="Settings">
      <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
        <Field label="Production day starts at (hour, 0–23)" hint="7 means a day runs 07:00 to 07:00 the next morning.">
          <Input inputMode="numeric" value={v.day_start_hour ?? ""} onChange={set("day_start_hour")} />
        </Field>
        <Field label="Plant time zone (minutes ahead of UTC)" hint="330 for India, 0 for UTC, -300 for US Eastern.">
          <Input inputMode="numeric" value={v.tz ?? ""} onChange={set("tz")} />
        </Field>
        <Field label="Breakdown causes" hint="Separated by commas." className="sm:col-span-2">
          <Input value={v.causes ?? ""} onChange={set("causes")} />
        </Field>
        <Field label="Asset locations" hint="Separated by commas." className="sm:col-span-2">
          <Input value={v.locations ?? ""} onChange={set("locations")} />
        </Field>
        <Field label="Make preventive work orders (days early)" hint="For plans that repeat every N days.">
          <Input inputMode="numeric" value={v.pm_lead_days ?? ""} onChange={set("pm_lead_days")} />
        </Field>
        <Field label="Make preventive work orders (running hours early)" hint="For plans that repeat every N running hours.">
          <Input inputMode="numeric" value={v.pm_lead_hours ?? ""} onChange={set("pm_lead_hours")} />
        </Field>
      </div>
      <ErrorText>{save.error}</ErrorText>
      <Button
        className="mt-4"
        disabled={save.busy}
        onClick={() =>
          void save.run(async () => {
            const r = await api<{ saved: number }>("settings.save", {
              values: { day_start_hour: v.day_start_hour, tz: v.tz, causes: v.causes, locations: v.locations, pm_lead_days: v.pm_lead_days, pm_lead_hours: v.pm_lead_hours },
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
