import { useEffect, useState } from "react";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Button, Card, ErrorText, Field, Input, useAction } from "@/kit/ui";

const KEYS = ["day_start_hour", "tz", "sync_days", "sync_minutes", "age_warn_days"];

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
        <Field label="Days of history to copy (7–365)" hint="Lots and records dated in the last this-many production days.">
          <Input inputMode="numeric" value={v.sync_days ?? ""} onChange={set("sync_days")} />
        </Field>
        <Field label="Refresh every (minutes)" hint="The scheduled refresh skips a copy younger than this.">
          <Input inputMode="numeric" value={v.sync_minutes ?? ""} onChange={set("sync_minutes")} />
        </Field>
        <Field label="Waiting is old after (days)" hint="Lots waiting longer are highlighted.">
          <Input inputMode="numeric" value={v.age_warn_days ?? ""} onChange={set("age_warn_days")} />
        </Field>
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
