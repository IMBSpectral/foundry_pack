import { useEffect, useState } from "react";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Button, Card, ErrorText, Field, Input, Select, useAction } from "@/kit/ui";

export function SettingsForm() {
  const { settings, reload } = useSession();
  const [v, setV] = useState(settings);
  const save = useAction();
  useEffect(() => setV(settings), [settings]);
  const set = (k: string) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const check = (k: string, label: string, hint: string) => (
    <label className="flex items-start gap-2 text-sm sm:col-span-2">
      <input type="checkbox" className="mt-1" checked={v[k] === "1"} onChange={(e) => setV({ ...v, [k]: e.target.checked ? "1" : "0" })} />
      <span>
        {label}
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
    </label>
  );
  return (
    <Card title="Settings">
      <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
        <Field label="Production day starts at (hour, 0–23)" hint="7 means a day runs 07:00 to 07:00 the next morning.">
          <Input inputMode="numeric" value={v.day_start_hour ?? ""} onChange={set("day_start_hour")} />
        </Field>
        <Field label="Plant time zone (minutes ahead of UTC)" hint="330 for India, 0 for UTC.">
          <Input inputMode="numeric" value={v.tz ?? ""} onChange={set("tz")} />
        </Field>
        <Field label="Payment terms" hint="Separated by commas." className="sm:col-span-2">
          <Input value={v.payment_terms ?? ""} onChange={set("payment_terms")} />
        </Field>
        <Field label="Due soon (days)" hint="Lines due within this many days show as due soon.">
          <Input inputMode="numeric" value={v.due_soon_days ?? ""} onChange={set("due_soon_days")} />
        </Field>
        <Field label="Currency" hint="3-letter code, e.g. INR.">
          <Input value={v.currency ?? ""} onChange={set("currency")} />
        </Field>
        <Field label="Amendment numbers">
          <Select value={v.rev_scheme ?? "numbers"} onChange={set("rev_scheme")}>
            <option value="numbers">1, 2, 3…</option>
            <option value="letters">A, B, C…</option>
          </Select>
        </Field>
        {check("four_eyes", "Four-eyes approval", "Someone other than the person who entered or amended an order approves it.")}
        {check("require_part_link", "Parts must come from Product & Engineering", "When on, every order line's part must be an approved part there; nobody can type one.")}
      </div>
      <ErrorText>{save.error}</ErrorText>
      <Button
        className="mt-4"
        disabled={save.busy}
        onClick={() =>
          void save.run(async () => {
            const keys = ["day_start_hour", "tz", "payment_terms", "due_soon_days", "currency", "rev_scheme", "four_eyes", "require_part_link"];
            const r = await api<{ saved: number }>("settings.save", { values: Object.fromEntries(keys.map((k) => [k, v[k]])) });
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
