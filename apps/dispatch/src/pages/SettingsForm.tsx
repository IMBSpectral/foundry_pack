import { useEffect, useState } from "react";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Button, Card, ErrorText, Field, Input, useAction } from "@/kit/ui";

const KEYS = ["day_start_hour", "tz", "locations", "adjust_reasons", "transporters", "four_eyes", "require_quality_link", "require_order_link", "allow_over_dispatch", "require_invoice"];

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
        <Field label="FG locations" hint="Separated by commas." className="sm:col-span-2"><Input value={v.locations ?? ""} onChange={set("locations")} /></Field>
        <Field label="Stock adjustment reasons" hint="Separated by commas." className="sm:col-span-2"><Input value={v.adjust_reasons ?? ""} onChange={set("adjust_reasons")} /></Field>
        <Field label="Transporters" hint="Separated by commas. Leave empty to type any transporter." className="sm:col-span-2"><Input value={v.transporters ?? ""} onChange={set("transporters")} /></Field>
        {check("four_eyes", "Four-eyes approval of stock adjustments", "Someone other than the person who asked approves an adjustment.")}
        {check("require_invoice", "Invoice needed before dispatch", "The invoice number and date must be filled in before goods are dispatched.")}
        {check("require_quality_link", "FG lots only from Quality", "When on, nobody can type an FG receipt; it must come from Quality's accepted pieces.")}
        {check("require_order_link", "Dispatch only against orders", "When on, every dispatch line must be an open order line from Customer & Order.")}
        {check("allow_over_dispatch", "Allow sending more than ordered", "When off, a line can't send more pieces than its order line still needs.")}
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
