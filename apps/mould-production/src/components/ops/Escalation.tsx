import { useState } from "react";
import { Loader2, Send } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { lunchSlots, settingNum, useSession } from "@/lib/session";
import { useOps } from "@/lib/ops";
import { productionDate, shiftRangeLabel, slotLabel } from "../../../functions/_shared/shifts";

const KEYS = ["target", "esc1", "esc2", "esc3", "max_moulds", "tz", "shift_split", "admin_email", "whatsapp_to"] as const;
type K = (typeof KEYS)[number];

const INT_RULES: Partial<Record<K, [string, number, number]>> = {
  target: ["Target boxes per hour", 1, 200],
  esc1: ["Operator reminder", 0, 240],
  esc2: ["Manager alert", 0, 240],
  esc3: ["Admin alert", 0, 240],
  max_moulds: ["Max boxes per hour accepted", 1, 500],
  tz: ["Plant time zone", -720, 840],
  shift_split: ["Shift A length (hours)", 1, 23],
};

export default function Escalation() {
  const s = useSession();
  const [v, setV] = useState<Record<K, string>>(() => Object.fromEntries(KEYS.map((k) => [k, s.settings[k] ?? ""])) as Record<K, string>);
  const [lunch, setLunch] = useState<number[]>(lunchSlots(s.settings));
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);

  const field = (k: K, label: string, hint: string, o: { type?: string; placeholder?: string } = {}) => (
    <div className="space-y-1.5">
      <Label htmlFor={k}>{label}</Label>
      <Input id={k} type={o.type ?? "number"} placeholder={o.placeholder} value={v[k] ?? ""} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  );

  // Checks the numbers here first so a typo shows a clear message instead of a server error.
  const check = (): string | null => {
    for (const [k, [label, lo, hi]] of Object.entries(INT_RULES) as [K, [string, number, number]][]) {
      const raw = String(v[k] ?? "").trim();
      const n = Number(raw);
      if (raw === "" || !Number.isInteger(n) || n < lo || n > hi) return `${label} must be a whole number from ${lo} to ${hi}.`;
    }
    return null;
  };

  const save = async () => {
    const problem = check();
    if (problem) {
      toast.error(problem);
      return false;
    }
    setBusy(true);
    const body = { values: { ...Object.fromEntries(KEYS.map((k) => [k, String(v[k] ?? "").trim()])), lunch } };
    try {
      try {
        await api("settings.save", body);
      } catch (e) {
        // One quiet retry for a momentary server hiccup; a real validation message is shown straight away.
        const msg = (e as Error).message;
        if (/must be|Enter a valid|WhatsApp number|permission/i.test(msg)) throw e;
        await new Promise((r) => setTimeout(r, 800));
        await api("settings.save", body);
      }
      toast.success("Settings saved");
      await s.reload();
      return true;
    } catch (e) {
      toast.error(`Could not save: ${(e as Error).message}`);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    if (!(await save())) return;
    setTesting(true);
    try {
      const r = await api<{ results: string[] }>("notify.test");
      toast.message(r.results.join(" · "));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setTesting(false);
    }
  };

  const e1 = Number(v.esc1) || 0, e2 = Number(v.esc2) || 0, e3 = Number(v.esc3) || 0;

  return (
    <div className="space-y-4">
      <Card className="space-y-4 p-4">
        <div>
          <h3 className="font-semibold">Target</h3>
          <p className="text-sm text-muted-foreground">One number drives the whole app: the hourly entry, the dashboard, the daily goal and the alerts.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {field("target", "Target boxes per hour", "Boxes the line should build in one running hour.")}
        </div>
      </Card>

      <Card className="space-y-4 p-4">
        <div>
          <h3 className="font-semibold">Missed-hour escalation</h3>
          <p className="text-sm text-muted-foreground">If the supervisor has not entered an hour, each level is alerted in turn. The timings below are used everywhere: the alert levels, the in-app notifications and the email and WhatsApp message.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          {field("esc1", "Operator reminder (min)", "After the hour closes with no entry.")}
          {field("esc2", "Manager alert (min)", "After the operator reminder.")}
          {field("esc3", "Admin alert (min)", "After the manager alert.")}
        </div>
        <p className="text-sm text-muted-foreground">So: operator at +{e1}, manager at +{e1 + e2}, admin at +{e1 + e2 + e3} minutes after each hour closes. An admin is notified only at the admin alert, and the email and WhatsApp message go out at that moment.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          {field("admin_email", "Escalation email", "Receives the admin alert for missed hours. Below-target hours are shown to managers, not sent here.", { type: "email", placeholder: "admin@company.com" })}
          {field("whatsapp_to", "WhatsApp number", "With country code, like +919876543210.", { type: "tel", placeholder: "+91…" })}
        </div>
        <Button variant="outline" size="sm" onClick={test} disabled={busy || testing}>
          {testing ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Send className="mr-1.5 h-4 w-4" />}Save and send a test message
        </Button>
      </Card>

      <Card className="space-y-4 p-4">
        <h3 className="font-semibold">Entry rules and shifts</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          {field("max_moulds", "Max boxes per hour accepted", "Blocks typos such as a day total.")}
          {field("tz", "Plant time zone (minutes from UTC)", "India is 330.")}
          {field("shift_split", "Shift A length (hours)", `Shift A: ${shiftRangeLabel("A", Number(v.shift_split) || 12)}. Shift B: ${shiftRangeLabel("B", Number(v.shift_split) || 12)}.`)}
        </div>
        <div>
          <p className="mb-2 text-sm font-medium">Lunch hours (not expected, never alert)</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-6">
            {Array.from({ length: 24 }, (_, i) => (
              <label key={i} className="flex items-center gap-2 rounded-md border p-2 text-xs">
                <input type="checkbox" className="h-4 w-4" checked={lunch.includes(i)} onChange={(e) => setLunch((x) => (e.target.checked ? [...x, i] : x.filter((k) => k !== i)))} />
                {slotLabel(i)}
              </label>
            ))}
          </div>
        </div>
      </Card>
      <WeekOffCard />
      <Button onClick={save} disabled={busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save settings</Button>
    </div>
  );
}

function WeekOffCard() {
  const s = useSession();
  const ops = useOps();
  const today = productionDate(Date.now(), settingNum(s.settings, "tz", 330));
  const [date, setDate] = useState(today);
  const [busy, setBusy] = useState(false);
  const run = async (d: string, off: boolean) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) {
      toast.error("Choose a date.");
      return;
    }
    setBusy(true);
    try {
      await api("weekoff.set", { date: d, off });
      await ops.reload();
      toast.success(off ? `${d} marked as week-off. No alerts for that day.` : `${d} is a working day again.`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const list = [...ops.weekOffs].sort().reverse();
  return (
    <Card className="space-y-4 p-4">
      <div>
        <h3 className="font-semibold">Week-off days</h3>
        <p className="text-sm text-muted-foreground">A week-off production day (7:00 AM to 7:00 AM) raises no missed-hour alerts, notifications, emails or WhatsApp messages. Entries can still be made.</p>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1.5">
          <Label htmlFor="weekoff-date">Date</Label>
          <Input id="weekoff-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <Button size="sm" disabled={busy} onClick={() => run(date, true)}>Mark as week-off</Button>
        <Button size="sm" variant="outline" disabled={busy || ops.weekOffs.includes(today)} onClick={() => run(today, true)}>Mark today ({today})</Button>
      </div>
      {list.length === 0 ? (
        <p className="text-sm text-muted-foreground">No week-off days set.</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {list.map((d) => (
            <span key={d} className="inline-flex items-center gap-2 rounded-md border px-2.5 py-1 text-sm">
              {d}
              <button className="text-xs text-muted-foreground hover:text-foreground" disabled={busy} onClick={() => run(d, false)} aria-label={`Remove week-off ${d}`}>Remove</button>
            </span>
          ))}
        </div>
      )}
    </Card>
  );
}
