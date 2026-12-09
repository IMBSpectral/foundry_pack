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
        <Field label="Departments" hint="Who material can be issued to. Separated by commas." className="sm:col-span-2">
          <Input value={v.departments ?? ""} onChange={set("departments")} />
        </Field>
        <Field label="Units of measure" hint="Separated by commas." className="sm:col-span-2">
          <Input value={v.uoms ?? ""} onChange={set("uoms")} />
        </Field>
        <Field label="Receipt tolerance (%)" hint="How much more than ordered a receipt may bring in (0–50).">
          <Input inputMode="numeric" value={v.grn_tolerance_pct ?? ""} onChange={set("grn_tolerance_pct")} />
        </Field>
        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <input type="checkbox" className="mt-1" checked={v.four_eyes === "1"} onChange={(e) => setV({ ...v, four_eyes: e.target.checked ? "1" : "0" })} />
          <span>
            Four-eyes approval
            <span className="block text-xs text-muted-foreground">When on, the person who raised a purchase request or order can't approve it.</span>
          </span>
        </label>
      </div>
      <ErrorText>{save.error}</ErrorText>
      <Button
        className="mt-4"
        disabled={save.busy}
        onClick={() =>
          void save.run(async () => {
            const r = await api<{ saved: number }>("settings.save", {
              values: { day_start_hour: v.day_start_hour, tz: v.tz, departments: v.departments, uoms: v.uoms, grn_tolerance_pct: v.grn_tolerance_pct, four_eyes: v.four_eyes },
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
