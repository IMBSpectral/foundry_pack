import { useEffect, useState } from "react";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Button, Card, ErrorText, Field, Input, useAction } from "@/kit/ui";

const KEYS = ["day_start_hour", "tz", "shifts", "reject_reasons", "machines", "box_life_warn_pct", "require_part_link"];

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
        <Field label="Shifts" hint="Separated by commas. Leave empty to type any shift.">
          <Input value={v.shifts ?? ""} onChange={set("shifts")} />
        </Field>
        <Field label="Warn when a core box has used (% of its life)">
          <Input inputMode="numeric" value={v.box_life_warn_pct ?? ""} onChange={set("box_life_warn_pct")} />
        </Field>
        <Field label="Core reject reasons" hint="Separated by commas." className="sm:col-span-2">
          <Input value={v.reject_reasons ?? ""} onChange={set("reject_reasons")} />
        </Field>
        <Field label="Core shooters / machines" hint="Separated by commas. Leave empty to type any machine." className="sm:col-span-2">
          <Input value={v.machines ?? ""} onChange={set("machines")} />
        </Field>
        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <input type="checkbox" className="mt-1" checked={v.require_part_link === "1"} onChange={(e) => setV({ ...v, require_part_link: e.target.checked ? "1" : "0" })} />
          <span>
            Core box parts must come from Product & Engineering
            <span className="block text-xs text-muted-foreground">When on, nobody can give a core box a part number Product & Engineering doesn't know.</span>
          </span>
        </label>
      </div>
      <ErrorText>{save.error}</ErrorText>
      <Button
        className="mt-4"
        disabled={save.busy}
        onClick={() =>
          void save.run(async () => {
            const r = await api<{ saved: number }>("settings.save", { values: Object.fromEntries(KEYS.map((k) => [k, v[k] ?? ""])) });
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
