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
        <Field label="Locations" hint="Where patterns can be kept, separated by commas." className="sm:col-span-2">
          <Input value={v.locations ?? ""} onChange={(e) => setV({ ...v, locations: e.target.value })} />
        </Field>
        <Field label="Revision labels">
          <Select value={v.rev_scheme} onChange={(e) => setV({ ...v, rev_scheme: e.target.value })}>
            <option value="letters">Letters (A, B, C…)</option>
            <option value="numbers">Numbers (1, 2, 3…)</option>
          </Select>
        </Field>
        {check("four_eyes", "Four-eyes rule", "Someone other than the person who made a change must approve it.")}
        {check("require_approved_parts", "Only approved parts", "A layout can only be approved when all its parts are approved in Product & Engineering.")}
      </div>
      <ErrorText>{save.error}</ErrorText>
      <Button
        className="mt-4"
        disabled={save.busy}
        onClick={() =>
          void save.run(async () => {
            const r = await api<{ saved: number }>("settings.save", { values: { locations: v.locations, rev_scheme: v.rev_scheme, four_eyes: v.four_eyes, require_approved_parts: v.require_approved_parts } });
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
