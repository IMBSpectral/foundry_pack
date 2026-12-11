import { useEffect, useMemo, useState, type FormEvent, useRef } from "react";
import { CheckCircle2, Loader2, Utensils } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CATEGORIES } from "@/lib/data";
import { api } from "@/lib/api";
import { useOps, type Entry } from "@/lib/ops";
import { lunchSlots, settingNum, useSession } from "@/lib/session";
import { BREAKDOWN, BREAKDOWN_CATEGORIES, breakdownSubs } from "../../../functions/_shared/breakdown";
import { cn } from "@/lib/utils";
import {
  escalationLevel, parseLunchDays, parseShiftAssign, productionDate, shiftOfSlot, shiftRangeLabel, slotEndMs, slotLabel12, slotStartMs, type Shift,
} from "../../../functions/_shared/shifts";
import type { RosterUser } from "@/components/ops/Shifts";
import { PartMulti } from "@/components/ops/PartPicker";
import { parseSplit } from "../../../functions/_shared/partmoulds";
import { decodeParts, encodeParts, labelParts, parsePc, useParts, type PartRef } from "@/lib/parts";
import { togglePart, usePairing } from "@/lib/pairing";
import { hourPair } from "../../../functions/_shared/pairing";

export const selectCls = "flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

type Status = "entered" | "weekoff" | "lunch" | "upcoming" | "current" | "due" | "missed";
const last4 = (p: { part_no?: string; part_name?: string }) => {
  const t = (p.part_no || p.part_name || "").replace(/\s+/g, "");
  return t.length > 4 ? t.slice(-4) : t;
};
/** Tile text: the part number; when several parts ran in the hour (pattern change), the last 4 digits of each. */
function tilePart(e: { part_no?: string; part_name?: string; pc?: string | null }) {
  const cur = decodeParts(e.part_no, e.part_name);
  const pcv = parsePc(e.pc);
  const nw = pcv ? decodeParts(pcv.new_part_no, pcv.new_part_name) : [];
  const same = nw.length === cur.length && nw.every((p) => cur.some((c) => c.part_no === p.part_no && c.part_name === p.part_name));
  const all = nw.length && !same ? [...cur, ...nw] : cur;
  if (all.length <= 1) return e.part_no || e.part_name || "";
  return all.map(last4).join(nw.length && !same ? " → " : ", ");
}

const STATUS_STYLE: Record<Status, string> = {
  entered: "border-chart-2/40 bg-chart-2/10",
  weekoff: "border-dashed bg-muted text-muted-foreground",
  lunch: "border-dashed bg-muted text-muted-foreground",
  upcoming: "bg-muted/40 text-muted-foreground",
  current: "border-chart-1/50 bg-chart-1/10",
  due: "border-chart-3/60 bg-chart-3/15",
  missed: "border-destructive/60 bg-destructive/10",
};
const STATUS_TEXT: Record<Status, string> = { entered: "Entered", weekoff: "Week-off", lunch: "Lunch", upcoming: "Upcoming", current: "In progress", due: "Due now", missed: "Missed" };
const ALL_SLOTS = Array.from({ length: 24 }, (_, i) => i);

export default function HourlyEntry({ jump, onJumped }: { jump: { date: string; slot: number } | null; onJumped: () => void }) {
  const s = useSession();
  const ops = useOps();
  const off = settingNum(s.settings, "tz", 330);
  const target = settingNum(s.settings, "target", 14);
  const maxM = settingNum(s.settings, "max_moulds", 60);
  const split = settingNum(s.settings, "shift_split", 12);
  const gaps: [number, number, number] = [settingNum(s.settings, "esc1", 10), settingNum(s.settings, "esc2", 10), settingNum(s.settings, "esc3", 10)];
  const today = productionDate(ops.now, off);
  const canEdit = s.can("entry.edit");
  const myShift: Shift | undefined = parseShiftAssign(s.settings.shift_assign)[s.me?.uid ?? ""];

  const [date, setDate] = useState(today);
  const [slot, setSlot] = useState<number | null>(null);
  const [moulds, setMoulds] = useState("");
  const [stop, setStop] = useState("0");
  const [causes, setCauses] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const [rowParts, setRowParts] = useState<PartRef[]>([]);
  const [pSplit, setSplit] = useState<string[]>([]);
  const [carried, setCarried] = useState<PartRef[]>([]);
  const partsTouched = useRef(false);
  const { parts } = useParts();
  const pair = usePairing();
  const cause = causes.join("; ");
  const [bdCat, setBdCat] = useState("");
  const [bdSub, setBdSub] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [roster, setRoster] = useState<RosterUser[]>([]);

  useEffect(() => {
    api<{ users: RosterUser[] }>("shifts.list").then((r) => setRoster(r.users)).catch(() => undefined);
  }, [s.settings.shift_assign]);

  const isOff = ops.weekOffs.includes(date);
  const lunch = lunchSlots(s.settings, date);
  const customLunch = date in parseLunchDays(s.settings.lunch_days);
  const canLunch = s.can("entry.create") && (canEdit || date === today);
  const [lunchBusy, setLunchBusy] = useState(false);

  const byKey = useMemo(() => new Map(ops.entries.map((e) => [`${e.date}:${e.slot}`, e])), [ops.entries]);

  const statusOf = (sl: number): Status => {
    if (byKey.has(`${date}:${sl}`)) return "entered";
    if (isOff) return "weekoff";
    if (lunch.includes(sl)) return "lunch";
    const end = slotEndMs(date, sl, off);
    if (end > ops.now) return slotStartMs(date, sl, off) <= ops.now ? "current" : "upcoming";
    return escalationLevel(ops.now, end, gaps) > 0 ? "missed" : "due";
  };

  // Operators can only work in their own shift; managers and admins can enter any hour.
  const inShift = (sl: number) => canEdit || (!!myShift && shiftOfSlot(sl, split) === myShift);

  // The parts the latest earlier entry finished the hour on (the new parts, if the pattern was changed).
  const carry = (d: string, sl: number): PartRef[] => {
    let best: Entry | undefined;
    for (const e of ops.entries) {
      if (e.date > d || (e.date === d && e.slot >= sl) || (!e.part_no && !e.part_name)) continue;
      if (!best || e.date > best.date || (e.date === best.date && e.slot > best.slot)) best = e;
    }
    if (!best) return [];
    const pcv = parsePc(best.pc);
    if (pcv && (pcv.new_part_no || pcv.new_part_name)) return decodeParts(pcv.new_part_no, pcv.new_part_name);
    return decodeParts(best.part_no, best.part_name);
  };

  const sameP = (a: PartRef[], b: PartRef[]) => a.length === b.length && a.every((p) => b.some((q) => q.part_no === p.part_no && q.part_name === p.part_name));
  const select = (sl: number, d = date) => {
    setSlot(sl);
    partsTouched.current = false;
    setError("");
    const e = byKey.get(`${d}:${sl}`);
    setMoulds(e ? String(e.moulds) : "");
    setStop(e ? String(e.stop_min) : "0");
    setCauses((e?.cause ?? "").split(";").map((c) => c.trim()).filter(Boolean));
    setReason(e?.reason ?? "");
    const pcv = parsePc(e?.pc);
    // A new hour starts with the parts the previous entry ended on, and they stay locked.
    const prior = carry(d, sl);
    setCarried(prior);
    const rp = e && (e.part_no || e.part_name) ? decodeParts(e.part_no, e.part_name) : prior;
    const sv = e ? parseSplit(e.part_split, rp.length, e.moulds) : null;
    setSplit(sv ? sv.map(String) : []);
    setRowParts(e && (e.part_no || e.part_name) ? decodeParts(e.part_no, e.part_name) : prior);
    setBdCat(e?.breakdown_cat ?? "");
    setBdSub(e?.breakdown_sub ?? "");
  };

  // When entries refresh (another hour saved, a pattern change made), an hour with no entry yet follows the latest parts.
  useEffect(() => {
    if (slot == null || byKey.get(`${date}:${slot}`)) return;
    const prior = carry(date, slot);
    setCarried((c) => (sameP(c, prior) ? c : prior));
    if (!partsTouched.current) setRowParts((r) => (sameP(r, prior) ? r : prior));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ops.entries]);

  useEffect(() => {
    if (jump) {
      setDate(jump.date);
      select(jump.slot, jump.date);
      onJumped();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jump]);

  // Pick the oldest hour that still needs an entry (in the person's own shift) when the page first has data.
  useEffect(() => {
    if (slot !== null || !ops.loaded || jump) return;
    const first = ALL_SLOTS.find((i) => inShift(i) && ["due", "missed"].includes(statusOf(i)));
    if (first !== undefined) select(first);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ops.loaded, date]);

  const st = slot === null ? null : statusOf(slot);
  const existing = slot === null ? undefined : byKey.get(`${date}:${slot}`);
  // A lunch hour can be entered as soon as it starts, since people may work through it.
  const lunchClosed = st === "lunch" && slot !== null && slotStartMs(date, slot, off) <= ops.now;
  const locked = !canEdit && slot !== null && slotEndMs(date, slot, off) + 30 * 60000 <= ops.now;
  const wrongShift = slot !== null && !inShift(slot);
  const writable = !isOff && !locked && !wrongShift && st !== null && (lunchClosed || st === "due" || st === "missed" || st === "entered");
  const m = Number(moulds);
  const delta = moulds !== "" && Number.isFinite(m) ? m - target : null;
  const stopN = Number(stop) || 0;
  const below = delta !== null && delta < 0;
  const needCause = stopN > 0;
  const isBreakdown = causes.includes("Breakdown");
  const sameParts = (a: PartRef[], b: PartRef[]) => a.length === b.length && a.every((p) => b.some((q) => q.part_no === p.part_no && q.part_name === p.part_name));
  // The part box is the hour's part. Changing it from the carried-over part ticks "Pattern change" automatically.
  const partChanged = carried.length > 0 && rowParts.length > 0 && !sameParts(rowParts, carried);
  const pcOn = partChanged;
  useEffect(() => {
    setCauses((x) => (partChanged ? (x.includes("Pattern change") ? x : [...x, "Pattern change"]) : x.filter((k) => k !== "Pattern change")));
  }, [partChanged]);
  // Parts of one pair were all in every mould: the hour's moulds count in full for each, so no split is asked.
  const pairCode = hourPair(rowParts.map((p) => p.part_no), pair.pairOf);
  const pairGroup = pairCode ? pair.pairing.groups.find((g) => g.pair_code === pairCode) : undefined;
  const multi = rowParts.length > 1 && !pairCode;
  const splitNums = rowParts.map((_, i) => Number(pSplit[i] || 0));
  const allocated = splitNums.reduce((a, b) => a + b, 0);
  const mTotal = Number.isFinite(m) ? m : 0;
  const splitOk = !multi || (moulds !== "" && allocated === mTotal && rowParts.every((_, i) => (pSplit[i] ?? "") !== ""));
  const onSplit = (i: number, v: string) => {
    const digits = v.replace(/\D/g, "");
    const others = splitNums.reduce((a, b, k) => (k === i ? a : a + b), 0);
    const cap = Math.max(0, mTotal - others);
    const val = digits === "" ? "" : String(Math.min(cap, Number(digits)));
    setSplit((x) => { const n = rowParts.map((_, k) => x[k] ?? ""); n[i] = val; return n; });
  };
  const subs = isBreakdown ? breakdownSubs(bdCat) ?? [] : [];

  const onStop = (v: string) => {
    const digits = v.replace(/\D/g, "");
    setStop(digits === "" ? "" : String(Math.min(60, Number(digits))));
  };
  // Ticking or unticking "Pattern change" here and in the part section is the same choice, so the cause and the section always agree.
  const toggleCause = (c: string, on: boolean) => {
    setCauses((x) => (on ? (x.includes(c) ? x : [...x, c]) : x.filter((k) => k !== c)));
    if (c === "Breakdown" && !on) {
      setBdCat("");
      setBdSub("");
    }
  };

  const setLunch = async (slots: number[] | null) => {
    setLunchBusy(true);
    try {
      await api("lunch.set", slots === null ? { date, reset: true } : { date, slots });
      await s.reload();
      toast.success(slots === null ? "Lunch reset to the default hours" : "Lunch hours updated for " + date);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLunchBusy(false);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (slot === null) return;
    setError("");
    if (moulds === "" || !Number.isInteger(m) || m < 0 || m > maxM) return setError(`Enter moulds as a whole number from 0 to ${maxM}.`);
    if (stopN > 60) return setError("Stoppage can't be more than 60 minutes in one hour.");
    if (!rowParts.length) return setError("Choose the part number or part name.");
    if (!splitOk) return setError(`Moulds per part must add up to ${m}. Now ${allocated}.`);
    if (needCause && !causes.length) return setError("A stoppage needs a cause. Choose at least one.");
    if (isBreakdown && !bdCat) return setError("Choose the breakdown category.");
    if (isBreakdown && subs.length && !bdSub) return setError("Choose the breakdown sub-category.");
    if (!reason.trim()) return setError("Enter the remark. It is required for every hour.");
    setBusy(true);
    const bd = isBreakdown ? { breakdown_cat: bdCat, breakdown_sub: subs.length ? bdSub : "" } : { breakdown_cat: "", breakdown_sub: "" };
    const cur = encodeParts(rowParts);
    const pc = pcOn ? { new_part_no: cur.part_no, new_part_name: cur.part_name } : null;
    const patternText = pcOn ? `${labelParts(carried)} → ${labelParts(rowParts)}` : "";
    try {
      const res = await api<{ shortfall?: { short: number } | null }>("entry.save", { date, slot, moulds: m, stop_min: stopN, cause, reason: reason.trim(), part_no: cur.part_no, part_name: cur.part_name, mould_no: "", pc, part_split: multi ? splitNums : [], ...bd });
      toast.success(`Saved ${slotLabel12(slot)}`);
      if (res?.shortfall) toast.warning(`Target missed by ${res.shortfall.short} moulds. Your manager can see this.`);
      ops.upsert({ ...(existing ?? { id: "local-" + date + slot }), date, slot, moulds: m, stop_min: stopN, cause, reason: reason.trim(), pattern: patternText, part_no: cur.part_no, part_name: cur.part_name, mould_no: "", pc: pc ? JSON.stringify(pc) : "", part_split: multi ? JSON.stringify(splitNums) : "", ...bd, entered_by: existing?.entered_by ?? "me", entered_at: new Date().toISOString() } as Entry);
      void ops.reload().catch(() => undefined);
      const next = ALL_SLOTS.find((i) => i !== slot && inShift(i) && ["due", "missed"].includes(statusOf(i)));
      if (next !== undefined) select(next);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const dayEntries = ALL_SLOTS.map((i) => byKey.get(`${date}:${i}`)).filter(Boolean) as Entry[];
  const total = dayEntries.reduce((a, e) => a + e.moulds, 0);
  const belowList = dayEntries.filter((e) => e.moulds < target).sort((a, b) => a.slot - b.slot);
  const names = (sh: Shift) => roster.filter((u) => u.shift === sh).map((u) => u.name).join(", ") || "nobody yet";

  const blocked = !canEdit && !myShift;
  // Operators only see the hours they can enter right now; managers see the whole day.
  const canSee = (i: number) => {
    if (canEdit) return true;
    if (!inShift(i)) return false;
    if (slotEndMs(date, i, off) + 30 * 60000 <= ops.now) return false;
    const stt = statusOf(i);
    if (stt === "weekoff") return false;
    return stt === "entered" || stt === "due" || stt === "missed" || (stt === "lunch" && slotStartMs(date, i, off) <= ops.now);
  };
  const openSlots = ALL_SLOTS.filter(canSee);
  const showForm = slot !== null && canSee(slot);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Hourly entry</h2>
          <p className="text-sm text-muted-foreground">One entry per clock-hour, 7:00 AM to 7:00 AM. Target {target} moulds/hour. Enter each hour after it closes. A remark is required for every hour. Lunch can be moved for the day, and a lunch hour can be worked and entered.</p>
        </div>
        <div className="space-y-1">
          <Label htmlFor="eday">Production day</Label>
          <Input id="eday" type="date" value={date} max={today} disabled={!canEdit} onChange={(e) => { setDate(e.target.value || today); setSlot(null); }} className="w-44" />
        </div>
      </div>

      {isOff && <p role="status" className="rounded-lg border border-dashed bg-muted p-3 text-sm font-medium">{date} is a week-off day. No entry is needed and no alerts are raised. Entry is disabled for the whole day.</p>}

      <div className="rounded-lg border bg-card p-3 text-sm">
        {myShift ? (
          <p><span className="font-medium">Your shift: Shift {myShift}</span> <span className="text-muted-foreground">({shiftRangeLabel(myShift, split)})</span></p>
        ) : canEdit ? (
          <p className="text-muted-foreground">You can enter any hour. Set shifts in the Shifts tab.</p>
        ) : (
          <p role="alert" className="text-destructive">You are not on a shift yet, so you can't enter hours. Ask your manager to assign you to Shift A or B.</p>
        )}
        <p className={cn("mt-1 text-xs text-muted-foreground", !canEdit && "hidden")}>Shift A: {names("A")} · Shift B: {names("B")}</p>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <Card className="p-4">
          <div className="space-y-4">
            {!canEdit && openSlots.length === 0 && <p className="text-sm text-muted-foreground">{blocked ? "Ask your manager to assign you to a shift." : isOff ? "Today is a week-off. No entry is needed." : "No hour is open for entry right now. The next hour opens when it ends."}</p>}
            {(["A", "B"] as Shift[]).filter((sh) => canEdit || openSlots.some((i) => shiftOfSlot(i, split) === sh)).map((sh) => (
              <div key={sh}>
                <p className={cn("mb-2 text-sm font-medium", !canEdit && "hidden")}>Shift {sh} <span className="font-normal text-muted-foreground">· {shiftRangeLabel(sh, split)}{myShift === sh ? " · your shift" : ""}</span></p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {ALL_SLOTS.filter((i) => shiftOfSlot(i, split) === sh && canSee(i)).map((i) => {
                    const status = statusOf(i);
                    const e = byKey.get(`${date}:${i}`);
                    return (
                      <button
                        key={i}
                        onClick={() => select(i)}
                        disabled={isOff}
                        aria-pressed={slot === i}
                        className={cn("min-h-[64px] rounded-lg border p-2 disabled:cursor-not-allowed disabled:opacity-60 text-left text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", STATUS_STYLE[status], status === "entered" && lunch.includes(i) && "border-dashed", !inShift(i) && "opacity-60", slot === i && "ring-2 ring-primary")}
                      >
                        <span className="block font-medium tabular-nums">{slotLabel12(i)}</span>
                        <span className="flex items-center gap-1 text-xs">
                          {status === "entered" && <CheckCircle2 className="h-3 w-3 text-chart-2" />}
                          {status === "entered" ? `${e?.moulds} moulds${lunch.includes(i) ? " · worked lunch" : ""}` : STATUS_TEXT[status]}
                        </span>
                        {e && (e.part_no || e.part_name) && <span className="block truncate text-xs text-muted-foreground">{tilePart(e)}</span>}
                        {e && e.stop_min > 0 && <span className="block truncate text-xs text-muted-foreground">Stop {e.stop_min} min{e.cause ? " · " + e.cause.split("|").join(", ") : ""}</span>}
                        {e && e.reason && <span className="block truncate text-xs italic text-muted-foreground">“{e.reason}”</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
          <p className={cn("mt-3 text-sm text-muted-foreground", !canEdit && "hidden")}>
            {dayEntries.length} hours entered · {total} moulds · {dayEntries.length ? (total / dayEntries.length).toFixed(1) : "0"} per entered hour
          </p>
        </Card>

        <Card className="p-4">
          {!showForm ? (
            <p className="text-sm text-muted-foreground">{blocked ? "Ask your manager to assign you to a shift." : "Pick an hour on the left."}</p>
          ) : (
            <form onSubmit={submit} className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0"><h3 className="font-semibold tabular-nums">{slotLabel12(slot)}</h3>{rowParts.length > 0 && <p className="truncate text-xs text-muted-foreground">{labelParts(rowParts)}</p>}</div>
                <span className="rounded-full border px-2 py-0.5 text-xs">Shift {shiftOfSlot(slot, split)} · {STATUS_TEXT[st!]}</span>
              </div>
              {!writable && (
                <p className="rounded-md bg-muted p-3 text-sm text-muted-foreground">
                  {wrongShift
                    ? myShift ? `This hour belongs to Shift ${shiftOfSlot(slot, split)}. You are on Shift ${myShift}, so you can't enter it.` : "You are not on a shift yet. Ask your manager to assign you."
                    : locked ? "Locked: more than 30 minutes have passed since this hour ended. Ask a manager to enter or correct it." : st === "weekoff" ? "Week-off day. Entry is disabled." : st === "entered" ? `Entered by ${existing?.entered_by ?? "someone"}.` : st === "lunch" ? "Lunch hour. You can enter it once it has started." : "This hour hasn't closed yet. You can enter it after it ends."}
                </p>
              )}
              {canLunch && !existing && (
                <div className="flex flex-wrap items-center gap-2 rounded-md border border-dashed p-2">
                  <Button type="button" size="sm" variant="outline" disabled={lunchBusy} onClick={() => void setLunch(lunch.includes(slot) ? lunch.filter((k) => k !== slot) : [slot])}>
                    {lunchBusy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Utensils className="mr-1.5 h-4 w-4" />}
                    {lunch.includes(slot) ? "Not lunch: we are working this hour" : "Make this hour lunch (replaces the current lunch hour)"}
                  </Button>
                  {customLunch && <Button type="button" size="sm" variant="ghost" disabled={lunchBusy} onClick={() => void setLunch(null)}>Reset to default lunch</Button>}
                </div>
              )}
              <fieldset disabled={!writable || busy} className="space-y-3 disabled:opacity-60">
                <div className="space-y-1.5">
                  <Label htmlFor="part">Part number / name *</Label>
                  <PartMulti id="part" parts={parts} value={rowParts} onToggle={(p) => {
                    partsTouched.current = true;
                    const next = togglePart(rowParts, p, pair.pairing, parts, pair.pairOf);
                    if (next.length > rowParts.length + 1) toast.info(`Paired parts selected together: ${next.slice(rowParts.length).map((x) => x.part_no).join(" + ")}. Enter the total moulds for the pair.`);
                    setRowParts(next);
                  }} disabled={!writable || busy} />
                  <p className="text-xs text-muted-foreground">{carried.length ? "Previous part is selected. Change it only if the part changed; Pattern change is then ticked for you." : "Choose one or more parts. A paired part brings its pair with it. They carry over to the next hour."}</p>
                  {pairCode && (
                    <p className="text-xs text-chart-2">
                      Pair {pairCode}{pairGroup?.patterns.length ? ` (pattern ${pairGroup.patterns.join(", ")})` : ""}: enter the moulds made. Each part counts every mould
                      {pairGroup && pairGroup.total_cavities !== null ? `; one mould gives ${pairGroup.parts.map((x) => `${x.cavity} × ${x.part_no}`).join(" + ")}` : ""}.
                    </p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="moulds">Moulds made</Label>
                  <Input id="moulds" inputMode="numeric" value={moulds} onChange={(e) => setMoulds(e.target.value.replace(/\D/g, ""))} />
                  {delta !== null && <p className={cn("text-xs", delta < 0 ? "text-destructive" : "text-chart-2")}>{delta >= 0 ? "+" : ""}{delta} vs target {target}</p>}
                </div>
                {multi && (
                  <div className="space-y-2 rounded-md border border-dashed p-3">
                    <p className="text-sm font-medium">Moulds per part *</p>
                    {rowParts.map((p, i) => (
                      <div key={p.part_no + p.part_name + i} className="flex items-center gap-2">
                        <Label htmlFor={"split" + i} className="min-w-0 flex-1 truncate text-xs font-normal">{p.part_no || p.part_name}{p.part_no && p.part_name ? " · " + p.part_name : ""}</Label>
                        <Input id={"split" + i} inputMode="numeric" className="w-24" value={pSplit[i] ?? ""} onChange={(e) => onSplit(i, e.target.value)} aria-label={"Moulds for " + (p.part_no || p.part_name)} />
                      </div>
                    ))}
                    <p className={cn("text-xs", splitOk ? "text-chart-2" : "text-muted-foreground")}>
                      {moulds === "" ? "Enter moulds made first." : `Allocated ${allocated} of ${mTotal}${allocated === mTotal ? " ✓" : ` · ${mTotal - allocated} left`}. The parts must add up to the total.`}
                    </p>
                  </div>
                )}
                <div className="space-y-1.5">
                  <Label htmlFor="stop">Stoppage (minutes, 0 to 60)</Label>
                  <Input id="stop" inputMode="numeric" value={stop} onChange={(e) => onStop(e.target.value)} />
                </div>
                <fieldset className="space-y-1.5">
                  <legend className="text-sm font-medium">Cause{needCause ? " *" : ""} <span className="font-normal text-muted-foreground">(choose one or more)</span></legend>
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    {CATEGORIES.map((c) => (
                      <label key={c} className="flex items-center gap-2 rounded-md border px-2 py-1.5 text-sm">
                        <input type="checkbox" className="h-4 w-4" checked={causes.includes(c)} disabled={c === "Pattern change"} onChange={(e) => toggleCause(c, e.target.checked)} />
                        {c}
                      </label>
                    ))}
                  </div>
                </fieldset>
                {isBreakdown && (
                  <div className="space-y-3 rounded-md border border-dashed p-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="bdcat">Breakdown category *</Label>
                      <select id="bdcat" required className={selectCls} value={bdCat} onChange={(e) => { setBdCat(e.target.value); setBdSub(""); }}>
                        <option value="">Choose a category</option>
                        {BREAKDOWN_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                      </select>
                    </div>
                    {subs.length > 0 && (
                      <div className="space-y-1.5">
                        <Label htmlFor="bdsub">Breakdown sub-category *</Label>
                        <select id="bdsub" required className={selectCls} value={bdSub} onChange={(e) => setBdSub(e.target.value)}>
                          <option value="">Choose a sub-category</option>
                          {BREAKDOWN[bdCat].map((c) => <option key={c}>{c}</option>)}
                        </select>
                      </div>
                    )}
                  </div>
                )}
                <div className="space-y-1.5">
                  <Label htmlFor="reason">Remark *</Label>
                  <Input id="reason" required aria-invalid={!reason.trim()} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. 60 HP motor failure, or running as planned" />
                  <p className="text-xs text-muted-foreground">Required for every hour.</p>
                </div>
              </fieldset>
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
              {writable && (
                <Button type="submit" className="w-full" disabled={busy}>
                  {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {existing ? "Save correction" : "Save entry"}
                </Button>
              )}
            </form>
          )}
        </Card>
      </div>

      {s.can("alerts.l2") && (
        <Card className="p-4">
          <h3 className="font-semibold">Below target on {date}</h3>
          <p className="mb-3 text-sm text-muted-foreground">Hours under {target} moulds, with the operator's cause and remark. Shown to managers; the admin is not messaged for these.</p>
          {belowList.length === 0 ? <p className="text-sm text-muted-foreground">No hour is below target.</p> : (
            <ul className="divide-y text-sm">
              {belowList.map((e) => (
                <li key={e.slot} className="space-y-0.5 py-2">
                  <p className="font-medium tabular-nums">{slotLabel12(e.slot)} <span className="font-normal text-destructive">· {e.moulds} of {target} (short {target - e.moulds})</span></p>
                  <p className="text-muted-foreground">
                    {e.stop_min > 0 ? `${e.stop_min} min stopped` : "No stoppage"}
                    {e.cause ? ` · ${e.cause}${e.breakdown_cat ? ` › ${e.breakdown_cat}${e.breakdown_sub ? ` › ${e.breakdown_sub}` : ""}` : ""}` : ""}
                    {e.reason ? ` · "${e.reason}"` : ""} · by {e.entered_by ?? "?"}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}
