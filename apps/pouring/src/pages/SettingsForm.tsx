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
        <Field label="Ladles" hint="Separated by commas. Leave empty to type any ladle." className="sm:col-span-2">
          <Input value={v.ladles ?? ""} onChange={set("ladles")} />
        </Field>
        <Field label="Exception reasons" hint="Separated by commas." className="sm:col-span-2">
          <Input value={v.exception_reasons ?? ""} onChange={set("exception_reasons")} />
        </Field>
        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <input type="checkbox" className="mt-1" checked={v.require_pattern_link === "1"} onChange={(e) => setV({ ...v, require_pattern_link: e.target.checked ? "1" : "0" })} />
          <span>
            Patterns must come from Pattern & Tooling
            <span className="block text-xs text-muted-foreground">When on, nobody can type a pattern and its cavities by hand.</span>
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
              values: { day_start_hour: v.day_start_hour, tz: v.tz, ladles: v.ladles, exception_reasons: v.exception_reasons, require_pattern_link: v.require_pattern_link },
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
