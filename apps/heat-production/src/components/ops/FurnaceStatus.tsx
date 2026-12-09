import { BellRing, Flame, Wrench } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { toast } from "@/components/ui/sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { LINING_EVERY, LINING_HOURS, LINING_WARN, PATCH_EVERY, PATCH_HOURS, PATCH_WARN, minuteKey, validPair, type FurnaceState, type Maint } from "@/lib/furnace";
import { hoursBetween } from "@/lib/analytics";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

const PAIRS_TEXT = "Allowed pairs: F1+F2, F1+F3, F1+F4, F2+F3, F2+F4 (F3 and F4 never run together)";

export function AlertList() {
  const { alerts } = useStore();
  if (!alerts.length) return <p className="glass-panel rounded-xl p-4 text-sm text-muted-foreground">No furnace needs patching or lining yet.</p>;
  return (
    <div className="space-y-2">
      {alerts.map((a) => (
        <div key={a.id} className={cn("flex gap-3 rounded-lg border p-3", a.level === "critical" ? "border-destructive/60 bg-destructive/10" : "border-warning/60 bg-warning/10")}>
          <BellRing className={cn("mt-0.5 h-5 w-5 shrink-0", a.level === "critical" ? "text-destructive" : "text-warning")} />
          <div className="text-sm">
            <p className="font-semibold">{a.message}</p>
            <p className="text-muted-foreground">{a.standby}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

function Meter({ label, value, warn, limit }: { label: string; value: number; warn: number; limit: number }) {
  const pct = Math.min(100, (value / limit) * 100);
  const tone = value >= limit ? "bg-destructive" : value >= warn ? "bg-warning" : "bg-success";
  return (
    <div>
      <div className="mb-1 flex justify-between text-xs"><span className="text-muted-foreground">{label}</span><span className="font-medium tabular-nums">{value} / {limit}</span></div>
      <div className="relative h-2.5 rounded-full bg-muted">
        <div className={cn("h-full rounded-full transition-all", tone)} style={{ width: `${pct}%` }} />
        <span className="absolute top-[-3px] h-4 w-px bg-foreground/50" style={{ left: `${(warn / limit) * 100}%` }} title={`Alert at ${warn}`} />
      </div>
    </div>
  );
}

function FurnaceCard({ s }: { s: FurnaceState }) {
  const { startMaint, endMaint, now } = useStore();
  const { can } = useAuth();
  const d = s.down;
  const [lo, hi] = d?.kind === "lining" ? LINING_HOURS : PATCH_HOURS;
  const el = d ? hoursBetween(d.start, minuteKey(now)) : 0;
  const status = d ? `Under ${d.kind}` : s.running ? "Running" : "Standby";
  const start = (kind: Maint["kind"]) => {
    if (!window.confirm(`Start ${kind} on ${s.furnace}? The ${kind === "lining" ? "lining and patching counters" : "patching counter"} will reset.`)) return;
    startMaint(s.furnace, kind);
    toast.success(`${kind} started on ${s.furnace}`);
  };
  return (
    <Card>
      <CardContent className="space-y-4 p-4">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2 text-xl font-semibold"><Flame className="h-5 w-5 text-primary" />{s.furnace}</span>
          <Badge variant={d ? "destructive" : s.running ? "default" : "secondary"}>{status}</Badge>
        </div>
        <Meter label="Heats since patching" value={s.patch} warn={PATCH_WARN} limit={PATCH_EVERY} />
        <Meter label="Heats since lining" value={s.lining} warn={LINING_WARN} limit={LINING_EVERY} />
        {d ? (
          <div className="rounded-md bg-muted p-3 text-sm">
            <p>{d.kind === "lining" ? "Lining" : "Patching"} for <b>{el.toFixed(1)} h</b>. Usually {lo}–{hi} h.</p>
            <p className="text-xs text-muted-foreground">Started {d.start.replace("T", " ")}{el >= hi ? " · past the usual time" : el >= lo ? " · can be completed" : ""}</p>
            {can("furnaces", "update") && <Button size="sm" className="mt-2" onClick={() => { endMaint(d.id); toast.success(`${s.furnace} is back, counters reset`); }}>Mark complete</Button>}
          </div>
        ) : (
          can("furnaces", "create") ? <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => start("patching")}><Wrench className="mr-1.5 h-4 w-4" />Start patching</Button>
            <Button size="sm" variant="outline" onClick={() => start("lining")}><Wrench className="mr-1.5 h-4 w-4" />Start lining</Button>
          </div> : <p className="text-xs text-muted-foreground">Your role can view this furnace only.</p>
        )}
      </CardContent>
    </Card>
  );
}

export default function FurnaceStatus() {
  const { states, running, demo, setDemo } = useStore();
  const { role } = useAuth();
  const target = states.find((x) => !x.down && running.includes(x.furnace))?.furnace ?? states.find((x) => !x.down)?.furnace ?? null;
  const ok = running.length === 2 && validPair(running[0], running[1]);
  return (
    <div className="space-y-4">
      <div>
        <h2 className="mb-2 text-lg font-semibold">Alerts</h2>
        <AlertList />
        {role === "admin" && <div className="mt-2 flex flex-wrap items-center gap-2">
          {demo ? (
            <Button size="sm" variant="outline" onClick={() => setDemo(null)}>Clear demo lining alert</Button>
          ) : (
            <Button size="sm" variant="outline" disabled={!target} onClick={() => { if (target) { setDemo(target); toast.info(`Demo: ${target} set to 52 heats since lining`); } }}><BellRing className="mr-1.5 h-4 w-4" />Show demo lining alert</Button>
          )}
          <span className="text-xs text-muted-foreground">{demo ? `Showing a demo on ${demo} (52 / 55 heats). Real counters are unchanged.` : "Previews a lining alert without changing any counters."}</span>
        </div>}
      </div>
      <div className="glass-panel rounded-xl p-4 text-sm">
        <p><b>Running pair now:</b> {running.length ? running.join(" + ") : "none logged"} {running.length && !ok ? <span className="text-destructive">(only one furnace running)</span> : null}</p>
        <p className="mt-1 text-muted-foreground">{PAIRS_TEXT}. Patching alert from {PATCH_WARN} heats (due at {PATCH_EVERY}, {PATCH_HOURS[0]}–{PATCH_HOURS[1]} h). Lining alert from {LINING_WARN} heats (due at {LINING_EVERY}, {LINING_HOURS[0]}–{LINING_HOURS[1]} h).</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {states.map((s) => <FurnaceCard key={s.furnace} s={s} />)}
      </div>
    </div>
  );
}
