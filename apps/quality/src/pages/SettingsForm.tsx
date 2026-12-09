import { useEffect, useState } from "react";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Button, Card, ErrorText, Field, Input, useAction } from "@/kit/ui";
import { defectCodesOf, fgStagesOf, STAGE_LABEL, STAGES, type Stage } from "@/lib/model";

type Row = { code: string; description: string; category: string };

export function SettingsForm() {
  const { settings, reload } = useSession();
  const [v, setV] = useState(settings);
  const [codes, setCodes] = useState<Row[]>([]);
  const [fg, setFg] = useState<Stage[]>([]);
  const save = useAction();
  useEffect(() => {
    setV(settings);
    setCodes(defectCodesOf(settings).map((d) => ({ ...d })));
    setFg(fgStagesOf(settings));
  }, [settings]);
  const set = (k: string) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const setRow = (i: number, p: Partial<Row>) => setCodes(codes.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const flag = (k: string, label: string, hint: string) => (
    <label className="flex items-start gap-2 text-sm sm:col-span-2">
      <input type="checkbox" className="mt-1" checked={v[k] === "1"} onChange={(e) => setV({ ...v, [k]: e.target.checked ? "1" : "0" })} />
      <span>{label}<span className="block text-xs text-muted-foreground">{hint}</span></span>
    </label>
  );
  return (
    <Card title="Settings">
      <div className="grid max-w-3xl gap-4 sm:grid-cols-2">
        <Field label="Production day starts at (hour, 0–23)" hint="7 means a day runs 07:00 to 07:00 the next morning."><Input inputMode="numeric" value={v.day_start_hour ?? ""} onChange={set("day_start_hour")} /></Field>
        <Field label="Plant time zone (minutes ahead of UTC)" hint="330 for India, 0 for UTC, -300 for US Eastern."><Input inputMode="numeric" value={v.tz ?? ""} onChange={set("tz")} /></Field>
        <Field label="Days of casting lots in the queue (1–92)" hint="How far back the inspection queue looks."><Input inputMode="numeric" value={v.lot_days ?? ""} onChange={set("lot_days")} /></Field>
        <div />
        {flag("four_eyes", "Four-eyes release", "The person who releases an inspection lot can't be the one who recorded or last changed it.")}
        {flag("require_lot_link", "Lots must come from Shakeout & Recovery", "When on, nobody can type a lot by hand.")}
        <div className="space-y-1 sm:col-span-2">
          <p className="text-xs font-medium text-muted-foreground">Stages whose accepted pieces can go to Finished Goods</p>
          <div className="flex flex-wrap gap-4">
            {STAGES.map((s) => (
              <label key={s} className="flex items-center gap-1 text-sm">
                <input type="checkbox" checked={fg.includes(s)} onChange={(e) => setFg(e.target.checked ? [...fg, s] : fg.filter((x) => x !== s))} /> {STAGE_LABEL[s]}
              </label>
            ))}
          </div>
          <p className="text-[11px] text-muted-foreground">Usually only Final. Accepted pieces released today (on the suite dashboard) count these stages only, so pieces inspected twice aren't counted twice.</p>
        </div>
        <div className="space-y-2 sm:col-span-2">
          <p className="text-xs font-medium text-muted-foreground">Defect codes</p>
          {codes.map((r, i) => (
            <div key={i} className="flex flex-wrap gap-2">
              <Input value={r.code} onChange={(e) => setRow(i, { code: e.target.value })} placeholder="Code" className="w-24" />
              <Input value={r.description} onChange={(e) => setRow(i, { description: e.target.value })} placeholder="Description" className="w-64" />
              <Input value={r.category} onChange={(e) => setRow(i, { category: e.target.value })} placeholder="Category (optional)" className="w-40" />
              {codes.length > 1 && <Button type="button" size="sm" tone="ghost" onClick={() => setCodes(codes.filter((_, j) => j !== i))}>✕</Button>}
            </div>
          ))}
          <Button type="button" size="sm" tone="outline" onClick={() => setCodes([...codes, { code: "", description: "", category: "" }])}>Add a defect code</Button>
          <p className="text-[11px] text-muted-foreground">Removing a code doesn't change inspection lots that already use it.</p>
        </div>
      </div>
      <ErrorText>{save.error}</ErrorText>
      <Button
        className="mt-4"
        disabled={save.busy}
        onClick={() =>
          void save.run(async () => {
            const r = await api<{ saved: number }>("settings.save", {
              values: {
                day_start_hour: v.day_start_hour,
                tz: v.tz,
                lot_days: v.lot_days,
                four_eyes: v.four_eyes,
                require_lot_link: v.require_lot_link,
                fg_stages: STAGES.filter((s) => fg.includes(s)).join(", "),
                defect_codes: JSON.stringify(codes.filter((c) => c.code.trim()).map((c) => ({ code: c.code.trim(), description: c.description.trim(), category: c.category.trim() }))),
              },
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
