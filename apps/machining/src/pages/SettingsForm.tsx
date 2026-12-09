import { useEffect, useState } from "react";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Button, Card, ErrorText, Field, Input, useAction } from "@/kit/ui";

const KEYS = ["day_start_hour", "tz", "vendors", "machines", "operations", "reject_reasons", "default_turnaround_days", "require_lot_link"];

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
        <Field label="Vendors (outside machining suppliers)" hint="Separated by commas." className="sm:col-span-2">
          <Input value={v.vendors ?? ""} onChange={set("vendors")} />
        </Field>
        <Field label="Machines" hint="Separated by commas." className="sm:col-span-2">
          <Input value={v.machines ?? ""} onChange={set("machines")} />
        </Field>
        <Field label="Operations" hint="Separated by commas." className="sm:col-span-2">
          <Input value={v.operations ?? ""} onChange={set("operations")} />
        </Field>
        <Field label="Rejection reasons" hint="Separated by commas." className="sm:col-span-2">
          <Input value={v.reject_reasons ?? ""} onChange={set("reject_reasons")} />
        </Field>
        <Field label="Vendor turnaround (days)" hint="The expected return date when none is typed.">
          <Input inputMode="numeric" value={v.default_turnaround_days ?? ""} onChange={set("default_turnaround_days")} />
        </Field>
        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <input type="checkbox" className="mt-1" checked={v.require_lot_link === "1"} onChange={(e) => setV({ ...v, require_lot_link: e.target.checked ? "1" : "0" })} />
          <span>
            Lots must come from Shakeout & Recovery
            <span className="block text-xs text-muted-foreground">When on, nobody can type a lot that Shakeout & Recovery doesn't know.</span>
          </span>
        </label>
      </div>
      <ErrorText>{save.error}</ErrorText>
      <Button
        className="mt-4"
        disabled={save.busy}
        onClick={() =>
          void save.run(async () => {
            const r = await api<{ saved: number }>("settings.save", { values: Object.fromEntries(KEYS.map((k) => [k, v[k]])) });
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
