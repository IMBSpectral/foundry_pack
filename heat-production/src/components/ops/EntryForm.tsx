import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/lib/auth";
import { CheckCircle2, TriangleAlert, Utensils } from "lucide-react";
import { useLunch } from "@/lib/lunch";
import { toast } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { SearchSelect } from "@/components/ui/search-select";
import { Label } from "@/components/ui/label";
import { REASON_UNITS, SECTIONS, joinReason, splitReason, checkEntry, computeAlerts, productionDay, furnaceStates, hourKey, nextHeatCode, runningFurnaces, validPair, type Entry, type Furnace } from "@/lib/furnace";
import { MASTER, feedError, isFeedLive } from "@/lib/mouldFeed";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

const SLOTS = Array.from({ length: 24 }, (_, i) => i);
const TARGET = 2; // two furnaces run together: 2 heats an hour
type Status = "entered" | "lunch" | "upcoming" | "current" | "due" | "missed";

const STATUS_STYLE: Record<Status, string> = {
  entered: "border-chart-2/40 bg-chart-2/10",
  lunch: "border-dashed bg-muted text-muted-foreground",
  upcoming: "bg-muted/40 text-muted-foreground",
  current: "border-chart-1/50 bg-chart-1/10",
  due: "border-chart-3/60 bg-chart-3/15",
  missed: "border-destructive/60 bg-destructive/10",
};
const STATUS_TEXT: Record<Status, string> = { entered: "Entered", lunch: "Lunch", upcoming: "Upcoming", current: "In progress", due: "Due now", missed: "Missed" };

const label12 = (h: number) => `${h % 12 === 0 ? 12 : h % 12}:00 ${h < 12 ? "AM" : "PM"}`;
const hourOfSlot = (i: number) => (7 + i) % 24;
const slotLabel = (i: number) => `${label12(hourOfSlot(i))} – ${label12(hourOfSlot(i + 1))}`;
/** Production day runs 7:00 AM to 7:00 AM, so the early slots after midnight belong to the next calendar date. */
const slotStart = (day: string, i: number) => new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10), 7 + i, 0));
const slotStamp = (day: string, i: number) => hourKey(slotStart(day, i));

interface Line {
  furnace: Furnace | "";
  code: string;
  part: string;
  heats: string;
  moulds: string;
  stop: string;
  unit: string;
  sub: string;
  rsn: string;
}
const blank = (): Line => ({ furnace: "", code: "", part: "", heats: "1", moulds: "", stop: "", unit: "", sub: "", rsn: "" });
const reasonOf = (l: Line) => joinReason(l.unit, l.sub, l.rsn);
const digits = (v: string, max: number) => v.replace(/\D/g, "").slice(0, max);

export default function EntryForm() {
  const { data, states, saveHour, now } = useStore();
  const { can, shift, anyShift } = useAuth();
  const today = productionDay(now);
  const [day, setDay] = useState(today);
  const [slot, setSlot] = useState<number | null>(null);
  const [lines, setLines] = useState<Line[]>([blank(), blank()]);
  const [remark, setRemark] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const { lunchOf, isCustom, setLunch, busy: lunchBusy } = useLunch();
  const lunch = lunchOf(day);

  const byStamp = useMemo(() => {
    const m = new Map<string, Entry[]>();
    for (const e of data.entries) m.set(e.ts, [...(m.get(e.ts) ?? []), e]);
    return m;
  }, [data.entries]);

  const entriesOf = (i: number) => byStamp.get(slotStamp(day, i)) ?? [];
  const statusOf = (i: number): Status => {
    if (entriesOf(i).length) return "entered";
    if (lunch.includes(i)) return "lunch";
    const start = slotStart(day, i).getTime();
    const end = start + 3600e3;
    if (end > now.getTime()) return start <= now.getTime() ? "current" : "upcoming";
    return end + 2 * 3600e3 < now.getTime() ? "missed" : "due";
  };

  // The latest entries before this hour: their furnaces and parts carry over to the new hour (one per section).
  const carry = (i: number): Line[] => {
    const stamp = slotStamp(day, i);
    let best = "";
    for (const e of data.entries) if (e.ts < stamp && e.ts > best) best = e.ts;
    const prev = best ? byStamp.get(best) ?? [] : [];
    return SECTIONS.map((g) => {
      const e = prev.find((x) => g.includes(x.furnace));
      return e ? { ...blank(), furnace: e.furnace, part: e.part_no } : blank();
    });
  };

  const select = (i: number, d = day) => {
    setSlot(i);
    setErr(null);
    const ex = byStamp.get(slotStamp(d, i)) ?? [];
    if (ex.length) {
      setLines(SECTIONS.map((g) => {
        const e = ex.find((x) => g.includes(x.furnace));
        return e ? { ...blank(), furnace: e.furnace, code: e.heat_code, part: e.part_no, heats: String(e.heats), moulds: e.moulds ? String(e.moulds) : "", stop: e.stop_min ? String(e.stop_min) : "", ...splitReason(e.reason) } : blank();
      }));
      setRemark(ex.find((x) => x.note)?.note ?? "");
    } else {
      setLines(carry(i));
      setRemark("");
    }
  };

  // Open the oldest hour that still needs an entry when the page first loads.
  useEffect(() => {
    const first = SLOTS.find((i) => canSee(i) && ["due", "missed"].includes(statusOf(i)));
    if (first !== undefined) select(first);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Supervisors only work on their own shift, and only on hours that are running or just closed (30 minutes to enter).
  const shiftOfSlot = (i: number) => (i < 12 ? "A" : "B");
  const inShift = (i: number) => anyShift || (!!shift && shiftOfSlot(i) === shift);
  const windowOpen = (i: number) => slotStart(day, i).getTime() + 3600e3 + 30 * 60e3 > now.getTime();
  const canSee = (i: number) => anyShift || (inShift(i) && windowOpen(i) && statusOf(i) !== "upcoming" && !(statusOf(i) === "lunch" && slotStart(day, i).getTime() > now.getTime()));
  const openSlots = SLOTS.filter(canSee);
  const blocked = !anyShift && !shift;
  const st = slot === null ? null : statusOf(slot);
  const existing = slot === null ? [] : entriesOf(slot);
  // A lunch hour can be entered once it has started, since people may work through it.
  const timeOk = st === "entered" || st === "due" || st === "missed" || (st === "lunch" && slot !== null && slotStart(day, slot).getTime() <= now.getTime());
  const canLunch = can("entry", "create") && (anyShift || day === today) && !existing.length;
  const writable = timeOk && (anyShift || (slot !== null && inShift(slot) && windowOpen(slot))) && (existing.length ? can("entry", "update") : can("entry", "create"));
  const stamp = slot === null ? "" : slotStamp(day, slot);
  const suggested = useMemo(() => nextHeatCode(data.entries), [data.entries]);
  const codeFor = (idx: number) => `H-${parseInt(suggested.slice(2), 10) + idx}`;

  const setLine = (k: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === k ? { ...l, ...patch } : l)));
  const total = lines.reduce((a, l) => a + (l.furnace ? Number(l.heats) || 0 : 0), 0);
  /** Moulds ready for a part, straight from the Mould Production app. */
  const readyFor = (part: string) => Math.max(0, data.stock[part] ?? 0);

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (slot === null || !writable || saving) return;
    const used = lines.map((l, k) => ({ l, k })).filter((x) => x.l.furnace || x.l.part || x.l.code);
    if (!used.length) return setErr("Add at least one furnace line");
    const clean = data.entries.filter((e) => e.ts !== stamp);
    const base = { ...data, entries: clean };
    const out: Omit<Entry, "id">[] = [];
    for (const { l, k } of used) {
      const n = Number(l.heats);
      const picked = l.part ? l.part.split(" | ") : [];
      const no = `Furnace ${k + 1}`;
      if (!l.furnace) return setErr(`${no}: choose ${SECTIONS[k].join(" or ")}`);
      if (!picked.length || picked.some((x) => !MASTER.some((m) => m.part_no === x))) return setErr(`${no}: choose at least one part number from the list`);
      if (l.heats === "" || !Number.isInteger(n) || n < 0 || n > 1) return setErr(`${no}: a furnace makes 0 or 1 heat in an hour`);
      if (l.moulds !== "" && (!Number.isInteger(Number(l.moulds)) || Number(l.moulds) < 0)) return setErr(`${no}: Mould/Box must be a whole number`);
      let stop = 0;
      if (n < 1) {
        const u = REASON_UNITS.find((x) => x.unit === l.unit);
        if (!u) return setErr(`${no}: heats are below target, select the main unit`);
        if (u.subs.length && !l.sub) return setErr(`${no}: select the sub unit of ${u.unit}`);
        if (!l.rsn) return setErr(`${no}: select the breakdown reason`);
        stop = l.stop === "" ? NaN : Number(l.stop);
        if (!Number.isInteger(stop) || stop < 1 || stop > 60) return setErr(`${no}: enter how long the breakdown stopped the furnace (1 to 60 minutes)`);
      }
      if (out.some((o) => o.furnace === l.furnace)) return setErr(`${l.furnace} is entered twice for this hour`);
      if (out.some((o) => !validPair(o.furnace, l.furnace as Furnace))) return setErr("Pick one furnace from each section");
      const bad = checkEntry({ ...base, entries: clean }, { furnace: l.furnace, ts: stamp });
      if (bad && !bad.includes("2 furnaces") && !bad.includes("cannot run together")) return setErr(bad);
      out.push({ ts: stamp, furnace: l.furnace, heat_code: n < 1 ? "" : l.code.trim() || codeFor(k), part_no: picked.join(" | "), heats: n, hours: 1, moulds: l.moulds === "" ? 0 : Number(l.moulds), stop_min: n < 1 ? stop : 0, reason: n < 1 ? reasonOf(l) : "", note: remark.trim() });
    }
    if (!remark.trim()) return setErr("Enter the remark. It is required for every hour");
    setErr(null);
    setSaving(true);
    try {
    const saved = await saveHour(stamp, existing.map((e) => e.id), out);
    toast.success(`Saved ${label12(hourOfSlot(slot))}: ${out.reduce((a, e) => a + e.heats, 0)} of ${TARGET} heats`);
    const after = { ...data, entries: [...clean, ...saved] };
    const alerts = computeAlerts(furnaceStates(after), runningFurnaces(after)).filter((a) => out.some((o) => o.furnace === a.furnace));
    alerts.forEach((a) => toast.warning(a.message, { description: a.standby, duration: 10000 }));
    const next = SLOTS.find((i) => i !== slot && canSee(i) && ["due", "missed"].includes(statusOf(i)));
    if (next !== undefined) select(next);
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not save this hour");
    } finally {
      setSaving(false);
    }
  };

  const dayEntries = SLOTS.flatMap((i) => entriesOf(i));
  const dayTotal = dayEntries.reduce((a, e) => a + e.heats, 0);
  const hoursEntered = SLOTS.filter((i) => entriesOf(i).length).length;
  const belowList = SLOTS.map((i) => ({ i, es: entriesOf(i) })).filter((x) => x.es.length && x.es.reduce((a, e) => a + e.heats, 0) < TARGET);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Hourly entry</h2>
          <p className="max-w-3xl text-sm text-muted-foreground">One entry per clock-hour, 7:00 AM to 7:00 AM. Target {TARGET} heats an hour (one furnace from each section, 1 heat each). Enter each hour after it closes. A remark is required for every hour. Lunch (default 12:00 PM) can be moved for the day, and a lunch hour can be worked and entered.</p>
        </div>
        <div className="space-y-1">
          <Label htmlFor="eday">Production day</Label>
          <Input id="eday" type="date" value={day} max={today} disabled={!anyShift} onChange={(e) => { setDay(e.target.value || today); setSlot(null); }} className="w-44" />
        </div>
      </div>

      <div className="glass-panel rounded-xl p-3 text-sm">
        {shift ? (
          <p><span className="font-medium">Your shift: Shift {shift}</span> <span className="text-muted-foreground">({shift === "A" ? "7:00 AM – 7:00 PM" : "7:00 PM – 7:00 AM"})</span></p>
        ) : anyShift ? (
          <p className="text-muted-foreground">You can enter any hour. Set shifts on the Shifts page.</p>
        ) : (
          <p role="alert" className="text-destructive">You are not on a shift yet, so you can't enter hours. Ask your manager to assign you to Shift A or B.</p>
        )}
      </div>

      <div className="grid gap-2 sm:grid-cols-4">
        {states.map((s) => (
          <div key={s.furnace} className="glass-panel rounded-xl p-2 text-sm">
            <span className="font-semibold">{s.furnace}</span>{" "}
            <span className="text-xs text-muted-foreground">{s.down ? `under ${s.down.kind}` : s.running ? "running" : "standby"} · patch {s.patch}/15 · lining {s.lining}/55</span>
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <Card className="p-4">
          <div className="space-y-4">
            {!anyShift && openSlots.length === 0 && <p className="text-sm text-muted-foreground">{blocked ? "Ask your manager to assign you to a shift." : "No hour is open for entry right now. The next hour shows when it starts."}</p>}
            {(["A", "B"] as const).filter((sh) => anyShift || openSlots.some((i) => shiftOfSlot(i) === sh)).map((sh) => (
              <div key={sh}>
                <p className={cn("mb-2 text-sm font-medium", !anyShift && "hidden")}>Shift {sh} <span className="font-normal text-muted-foreground">· {sh === "A" ? "7:00 AM – 7:00 PM" : "7:00 PM – 7:00 AM"}</span></p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {SLOTS.filter((i) => shiftOfSlot(i) === sh && canSee(i)).map((i) => {
                    const status = statusOf(i);
                    const es = entriesOf(i);
                    const sum = es.reduce((a, e) => a + e.heats, 0);
                    return (
                      <button key={i} type="button" onClick={() => select(i)} aria-pressed={slot === i} className={cn("min-h-[72px] rounded-lg border p-2 text-left text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", STATUS_STYLE[status], slot === i && "ring-2 ring-primary")}>
                        <span className="block font-medium tabular-nums">{label12(hourOfSlot(i))}</span>
                        <span className="flex items-center gap-1 text-xs">
                          {status === "entered" && <CheckCircle2 className={cn("h-3 w-3", sum < TARGET ? "text-warning" : "text-chart-2")} />}
                          {status === "entered" ? `${sum} of ${TARGET} heats${lunch.includes(i) ? " · worked lunch" : ""}` : STATUS_TEXT[status]}
                        </span>
                        {es.length > 0 && <span className="block truncate text-xs text-muted-foreground">{es.map((e) => `${e.furnace} ${e.part_no}`).join(" · ")}</span>}
                        {es.length > 0 && sum < TARGET && <span className="block truncate text-xs text-destructive">{es.filter((e) => e.reason).map((e) => `${e.reason}${e.stop_min ? ` (${e.stop_min} min)` : ""}`).join(", ")}</span>}
                        {es[0]?.note && <span className="block truncate text-xs italic text-muted-foreground">“{es[0].note}”</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
          <p className={cn("mt-3 text-sm text-muted-foreground", !anyShift && "hidden")}>{hoursEntered} hours entered · {dayTotal} heats · {hoursEntered ? (dayTotal / hoursEntered).toFixed(1) : "0"} per entered hour</p>
        </Card>

        <Card className="p-4">
          {slot === null || !canSee(slot) ? (
            <p className="text-sm text-muted-foreground">{blocked ? "Ask your manager to assign you to a shift." : "Pick an hour on the left."}</p>
          ) : (
            <form onSubmit={submit} className="space-y-3" noValidate>
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-semibold tabular-nums">{slotLabel(slot)}</h3>
                  <p className="text-xs text-muted-foreground">{day}{hourOfSlot(slot) < 7 ? " (after midnight)" : ""}</p>
                </div>
                <span className="rounded-full border px-2 py-0.5 text-xs">Shift {slot < 12 ? "A" : "B"} · {STATUS_TEXT[st!]}</span>
              </div>
              {!writable && <p className="rounded-md bg-muted p-3 text-sm text-muted-foreground">{timeOk && !anyShift && slot !== null && !windowOpen(slot) ? "Locked: more than 30 minutes have passed since this hour ended. Ask a manager to correct it." : timeOk ? "Your role cannot " + (existing.length ? "edit" : "add") + " entries for this hour." : st === "lunch" ? "Lunch hour. You can enter it once it has started." : st === "upcoming" ? "This hour hasn't started yet." : "This hour hasn't closed yet. You can enter it after it ends."}</p>}
              {canLunch && (
                <div className="flex flex-wrap items-center gap-2 rounded-md border border-dashed p-2">
                  <Button type="button" size="sm" variant="outline" disabled={lunchBusy} onClick={() => void setLunch(day, lunch.includes(slot) ? lunch.filter((k) => k !== slot) : [slot])}>
                    <Utensils className="mr-1.5 h-4 w-4" />
                    {lunch.includes(slot) ? "Not lunch: we are working this hour" : "Make this hour lunch (replaces the current lunch hour)"}
                  </Button>
                  {isCustom(day) && <Button type="button" size="sm" variant="ghost" disabled={lunchBusy} onClick={() => void setLunch(day, null)}>Reset to default lunch</Button>}
                </div>
              )}
              {!isFeedLive() && <p className="rounded-md border border-dashed p-2 text-xs text-muted-foreground">{feedError() ? `Could not load parts from Mould Production: ${feedError()}` : "Checking mould readiness…"}</p>}
              {isFeedLive() && MASTER.length === 0 && <p className="rounded-md border border-dashed p-2 text-xs text-muted-foreground">Mould Production is connected. No ready moulds are recorded yet. Record mould output first.</p>}
              <fieldset disabled={!writable || saving} className="space-y-3 disabled:opacity-60">
                {lines.map((l, k) => {
                  const n = Number(l.heats);
                  const picked = l.part ? l.part.split(" | ") : [];
                  const below = l.heats !== "" && n < 1;
                  const group = SECTIONS[k];
                  const options = MASTER.filter((x) => !picked.includes(x.part_no));
                  return (
                    <div key={k} className="space-y-2 rounded-lg border p-3">
                      <Label>Furnace {k + 1} <span className="font-normal text-muted-foreground">({group.join(" / ")})</span></Label>
                      <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label={`Furnace ${k + 1}`}>
                        {group.map((f) => {
                          const down = states.find((s) => s.furnace === f)?.down;
                          return (
                            <button key={f} type="button" role="radio" aria-checked={l.furnace === f} title={down ? `${f} is under ${down.kind}` : undefined} onClick={() => setLine(k, { furnace: f })} className={cn("rounded-md border py-1.5 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", l.furnace === f ? "border-primary bg-accent text-accent-foreground" : "hover:border-primary/50", down && "opacity-50")}>{f}</button>
                          );
                        })}
                      </div>
                      <div className="grid gap-2 sm:grid-cols-2">
                        <div>
                          <Label htmlFor={`code${k}`} className="text-xs">Heat code{l.heats === "0" ? " (none when 0 heats)" : ""}</Label>
                          <Input id={`code${k}`} className="mt-1 h-9" value={l.heats === "0" ? "" : l.code} disabled={l.heats === "0"} placeholder={l.heats === "0" ? "Not needed for 0 heats" : codeFor(k)} onChange={(e) => setLine(k, { code: e.target.value })} />
                        </div>
                        <div>
                          <Label htmlFor={`heats${k}`} className="text-xs">Heats produced (0 or 1)</Label>
                          <Input id={`heats${k}`} inputMode="numeric" className="mt-1 h-9" value={l.heats} onChange={(e) => { const h = digits(e.target.value, 1); setLine(k, h === "0" ? { heats: h, code: "" } : { heats: h }); }} />
                        </div>
                      </div>
                      <div>
                        <Label htmlFor={`part${k}`} className="text-xs">Part number(s) (select one or more)</Label>
                        <SearchSelect id={`part${k}`} className="mt-1" value="" onChange={(v) => v && setLine(k, { part: [...picked, v].join(" | ") })} placeholder={picked.length ? "Add another part number" : "Search part number"} searchPlaceholder="Search part, name or customer" options={options.map((x) => ({ value: x.part_no, label: x.part_no, sub: `${x.part_name} · ${x.customer} · ${readyFor(x.part_no)} moulds ready` }))} />
                        {picked.length > 0 && (
                          <ul className="mt-2 space-y-1">
                            {picked.map((no) => {
                              const m = MASTER.find((x) => x.part_no === no);
                              return (
                                <li key={no} className="flex items-start justify-between gap-2 rounded-md border bg-muted/40 px-2 py-1 text-xs">
                                  <span className="min-w-0">
                                    <span className="block font-bold">{no} · {readyFor(no)} moulds ready</span>
                                    <span className="block truncate text-muted-foreground">{m ? `${m.part_name} · ${m.customer}` : ""}</span>
                                  </span>
                                  <button type="button" aria-label={`Remove ${no}`} className="shrink-0 rounded px-1.5 text-base leading-none hover:bg-muted" onClick={() => setLine(k, { part: picked.filter((x) => x !== no).join(" | ") })}>×</button>
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </div>
                      <div>
                        <Label htmlFor={`box${k}`} className="text-xs">Mould/Box{picked.length ? ` (for ${picked.join(" | ")})` : ""}</Label>
                        <Input id={`box${k}`} inputMode="numeric" className="mt-1 h-9" value={l.moulds} placeholder="Moulds per box, e.g. 4" onChange={(e) => setLine(k, { moulds: digits(e.target.value, 4) })} />
                      </div>
                      {below && (() => {
                        const u = REASON_UNITS.find((x) => x.unit === l.unit);
                        return (
                          <div className="space-y-2 rounded-md border border-warning/60 bg-warning/10 p-2">
                            <div>
                              <Label htmlFor={`unit${k}`} className="text-xs">Main unit *</Label>
                              <SearchSelect id={`unit${k}`} className="mt-1" value={l.unit} onChange={(v) => setLine(k, { unit: v, sub: "", rsn: "" })} placeholder="Select main unit" searchPlaceholder="Search units" options={REASON_UNITS.map((x) => ({ value: x.unit, label: x.unit }))} />
                            </div>
                            {u && u.subs.length > 0 && (
                              <div>
                                <Label htmlFor={`sub${k}`} className="text-xs">Sub unit *</Label>
                                <SearchSelect id={`sub${k}`} className="mt-1" value={l.sub} onChange={(v) => setLine(k, { sub: v })} placeholder="Select sub unit" searchPlaceholder="Search sub units" options={u.subs.map((x) => ({ value: x, label: x }))} />
                              </div>
                            )}
                            {u && (
                              <div>
                                <Label htmlFor={`reason${k}`} className="text-xs">Breakdown reason *</Label>
                                <SearchSelect id={`reason${k}`} className="mt-1" value={l.rsn} onChange={(v) => setLine(k, { rsn: v })} placeholder="Select a reason" searchPlaceholder="Search reasons" options={u.reasons.map((r) => ({ value: r, label: r }))} />
                              </div>
                            )}
                            {u && (
                              <div>
                                <Label htmlFor={`stop${k}`} className="text-xs">Stoppage (minutes) *</Label>
                                <Input id={`stop${k}`} inputMode="numeric" className="mt-1 h-9" value={l.stop} placeholder="How long was the breakdown, 1 to 60" onChange={(e) => setLine(k, { stop: digits(e.target.value, 2) })} />
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  );
                })}

                <p className={cn("text-xs", total < TARGET ? "text-destructive" : "text-success")}>{total >= TARGET ? "+" : ""}{total - TARGET} vs target {TARGET} for this hour</p>
                <div>
                  <Label htmlFor="remark">Remark *</Label>
                  <Input id="remark" className="mt-1.5" maxLength={300} value={remark} onChange={(e) => setRemark(e.target.value)} placeholder="e.g. power cut for 20 min, or running as planned" />
                  <p className="mt-1 text-xs text-muted-foreground">Required for every hour.</p>
                </div>
              </fieldset>
              {err && (
                <p role="alert" className="flex items-center gap-2 rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive"><TriangleAlert className="h-4 w-4 shrink-0" />{err}</p>
              )}
              {writable && <Button type="submit" disabled={saving} className="w-full">{saving ? "Saving…" : existing.length ? "Save correction" : "Save entry"}</Button>}
            </form>
          )}
        </Card>
      </div>

      <Card className="p-4">
        <h3 className="font-semibold">Below target on {day}</h3>
        <p className="mb-3 text-sm text-muted-foreground">Hours under {TARGET} heats, with the reason, stoppage and remark.</p>
        {belowList.length === 0 ? <p className="text-sm text-muted-foreground">No hour is below target.</p> : (
          <ul className="divide-y text-sm">
            {belowList.map(({ i, es }) => {
              const sum = es.reduce((a, e) => a + e.heats, 0);
              return (
                <li key={i}>
                  <button type="button" className="w-full space-y-0.5 py-2 text-left hover:bg-muted/50" onClick={() => select(i)}>
                    <p className="font-medium tabular-nums">{slotLabel(i)} <span className="font-normal text-destructive">· {sum} of {TARGET} (short {TARGET - sum})</span></p>
                    <p className="text-muted-foreground">{es.map((e) => `${e.furnace} ${e.heat_code}${e.reason ? ` · ${e.reason}` : ""}${e.stop_min ? ` · ${e.stop_min} min stoppage` : ""}`).join(" | ")}{es[0]?.note ? ` · "${es[0].note}"` : ""}</p>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
