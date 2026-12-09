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
  return (
    <Card title="Settings">
      <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
        <Field label="Part categories" hint="Separated by commas." className="sm:col-span-2">
          <Input value={v.categories ?? ""} onChange={(e) => setV({ ...v, categories: e.target.value })} />
        </Field>
        <Field label="Revision labels">
          <Select value={v.rev_scheme} onChange={(e) => setV({ ...v, rev_scheme: e.target.value })}>
            <option value="letters">Letters (A, B, C…)</option>
            <option value="numbers">Numbers (1, 2, 3…)</option>
          </Select>
        </Field>
        <Field label="Weight unit">
          <Select value={v.weight_unit} onChange={(e) => setV({ ...v, weight_unit: e.target.value })}>
            <option value="kg">kg</option>
            <option value="lb">lb</option>
          </Select>
        </Field>
        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <input type="checkbox" className="mt-1" checked={v.four_eyes === "1"} onChange={(e) => setV({ ...v, four_eyes: e.target.checked ? "1" : "0" })} />
          <span>
            Four-eyes rule
            <span className="block text-xs text-muted-foreground">Someone other than the person who made a change must approve it.</span>
          </span>
        </label>
      </div>
      <ErrorText>{save.error}</ErrorText>
      <Button
        className="mt-4"
        disabled={save.busy}
        onClick={() =>
          void save.run(async () => {
            const r = await api<{ saved: number }>("settings.save", { values: { categories: v.categories, rev_scheme: v.rev_scheme, weight_unit: v.weight_unit, four_eyes: v.four_eyes } });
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
