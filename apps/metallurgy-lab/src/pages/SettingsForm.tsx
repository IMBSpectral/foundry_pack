import { useEffect, useState } from "react";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Button, Card, ErrorText, Field, Input, Select, useAction } from "@/kit/ui";

const KEYS = ["day_start_hour", "tz", "elements", "ce_formula", "four_eyes", "hold_reasons", "additions"];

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
        <Field label="Elements measured" hint="Element symbols separated by commas, in the order the spectrometer prints them." className="sm:col-span-2">
          <Input value={v.elements ?? ""} onChange={set("elements")} />
        </Field>
        <Field label="Carbon equivalent formula">
          <Select value={v.ce_formula ?? "iron"} onChange={set("ce_formula")}>
            <option value="iron">Cast iron: C + (Si + P)/3</option>
            <option value="steel">Steel (IIW): C + Mn/6 + (Cr+Mo+V)/5 + (Ni+Cu)/15</option>
          </Select>
        </Field>
        <Field label="Hold reasons" hint="Separated by commas." className="sm:col-span-2">
          <Input value={v.hold_reasons ?? ""} onChange={set("hold_reasons")} />
        </Field>
        <Field label="Additions offered for corrections" hint="Separated by commas." className="sm:col-span-2">
          <Input value={v.additions ?? ""} onChange={set("additions")} />
        </Field>
        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <input type="checkbox" className="mt-1" checked={v.four_eyes !== "0"} onChange={(e) => setV({ ...v, four_eyes: e.target.checked ? "1" : "0" })} />
          <span>
            Four-eyes release
            <span className="block text-xs text-muted-foreground">A held heat must be released by a lab manager other than the person who held it.</span>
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
