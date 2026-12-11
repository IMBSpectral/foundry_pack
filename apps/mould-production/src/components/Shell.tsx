import { useEffect, useMemo, useRef, useState } from "react";
import { Bell, BellRing, Bot, CalendarDays, CalendarRange, ClipboardList, Clock, Download, Factory, History, LayoutDashboard, Link2, Loader2, LogOut, Boxes, ShieldAlert, ShieldCheck, Sparkles, Target, TrendingDown, Users } from "lucide-react";
import { brand } from "@/brand";
import { toast } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";
import { DEFAULT_TARGET } from "@/lib/analytics";
import { applyFilter, defaultFilter, entriesToDays, slotWindow, type DashFilter } from "@/lib/liveDays";
import { enableNotifications, notificationsSupported, pushLocal } from "@/lib/notify";
import { LEVEL_NAME, useOps } from "@/lib/ops";
import { printSections } from "@/lib/printPage";
import { lunchSlots, settingNum, useSession } from "@/lib/session";
import { usePlan } from "@/lib/usePlan";
import { productionDate, slotLabel } from "../../functions/_shared/shifts";
import TabNav from "@/components/TabNav";
import InstallButton from "@/components/InstallButton";
import FilterBar from "@/components/dash/FilterBar";
import Overview from "@/components/dash/Overview";
import Period from "@/components/dash/Period";
import Hourly from "@/components/dash/Hourly";
import Losses from "@/components/dash/Losses";
import DayDetail from "@/components/dash/DayDetail";
import Recommendations from "@/components/dash/Recommendations";
import Assistant from "@/components/dash/Assistant";
import DataQuality from "@/components/dash/DataQuality";
import HourlyEntry from "@/components/ops/HourlyEntry";
import EntryLog from "@/components/ops/EntryLog";
import PartTotals from "@/components/ops/PartTotals";
import PartPairing from "@/components/ops/PartPairing";
import Alerts from "@/components/ops/Alerts";
import Admin from "@/components/ops/Admin";
import Plan from "@/components/ops/Plan";
import Shifts from "@/components/ops/Shifts";
import GoalBanner from "@/components/ops/GoalBanner";

// "perm": any one of these permissions shows the tab (the server enforces the same rules on every write).
const TABS = [
  { id: "entry", label: "Hourly entry", icon: ClipboardList, perm: ["entry.create"], dash: false },
  { id: "goal", label: "Daily goal", icon: Target, perm: ["plan.view"], dash: false },
  { id: "alerts", label: "Alerts", icon: Bell, perm: ["alerts.l1", "alerts.l2", "alerts.l3"], dash: false },
  { id: "shifts", label: "Shifts", icon: Users, perm: ["entry.edit"], dash: false },
  { id: "log", label: "Entry log", icon: History, perm: ["entry.log"], dash: false },
  { id: "parts", label: "Moulds per part", icon: Boxes, perm: ["entry.log", "dashboard.view"], dash: false },
  { id: "pairing", label: "Part pairing", icon: Link2, perm: ["entry.log", "dashboard.view", "entry.edit", "admin.settings"], dash: false },
  { id: "overview", label: "Overview", icon: LayoutDashboard, perm: ["dashboard.view"], dash: true },
  { id: "period", label: "Week / date analysis", icon: CalendarRange, perm: ["dashboard.view"], dash: true },
  { id: "hourly", label: "Hourly", icon: Clock, perm: ["dashboard.view"], dash: true },
  { id: "losses", label: "Losses", icon: TrendingDown, perm: ["dashboard.view"], dash: true },
  { id: "day", label: "Day drill-down", icon: CalendarDays, perm: ["dashboard.view"], dash: true },
  { id: "recs", label: "AI recommendations", icon: Sparkles, perm: ["recs.view"], dash: true },
  { id: "assistant", label: "Assistant", icon: Bot, perm: ["assistant.use"], dash: true },
  { id: "quality", label: "Data quality", icon: ShieldAlert, perm: ["dashboard.view"], dash: true },
  { id: "admin", label: "Admin", icon: ShieldCheck, perm: ["admin.users", "admin.roles", "admin.settings"], dash: false },
];

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function Shell() {
  const s = useSession();
  const ops = useOps();
  const plan = usePlan();
  const tabs = TABS.filter((t) => s.canAny(t.perm));
  const [tab, setTab] = useState(tabs[0]?.id ?? "entry");
  // The target per hour is set by an admin in Admin → Target and escalation.
  const target = settingNum(s.settings, "target", DEFAULT_TARGET);
  const today = productionDate(ops.now, settingNum(s.settings, "tz", 330));
  const [filter, setFilter] = useState<DashFilter>(() => defaultFilter(today));
  const [date, setDate] = useState("");
  const lunch = (d: string) => lunchSlots(s.settings, d);
  const allDays = useMemo(() => entriesToDays(ops.entries, lunch), [ops.entries, s.settings]);
  const window = slotWindow(filter);
  const fdays = useMemo(() => entriesToDays(applyFilter(ops.entries, filter), lunch, slotWindow(filter)), [ops.entries, filter, s.settings]);
  const [exporting, setExporting] = useState(false);
  const [jump, setJump] = useState<{ date: string; slot: number } | null>(null);
  const [perm, setPerm] = useState<NotificationPermission | "unsupported">(notificationsSupported() ? Notification.permission : "unsupported");
  const pageRef = useRef<HTMLDivElement>(null);
  const pushed = useRef<Set<string> | null>(null);

  // If the role changes and the open tab is no longer allowed, fall back to the first allowed one.
  useEffect(() => {
    if (!tabs.some((t) => t.id === tab) && tabs[0]) setTab(tabs[0].id);
  }, [tabs, tab]);

  // Phone / desktop notification for each newly raised alert (the installed app shows it even when minimised).
  // Only for the person's own alert level (an admin gets the admin alert, not the earlier steps).
  useEffect(() => {
    if (!ops.loaded) return;
    if (pushed.current === null) {
      pushed.current = new Set(ops.notifyDue.map((d) => `${d.date}:${d.slot}`));
      return;
    }
    for (const d of ops.notifyDue) {
      const k = `${d.date}:${d.slot}`;
      if (pushed.current.has(k)) continue;
      pushed.current.add(k);
      void pushLocal(LEVEL_NAME[ops.notifyLevel], `${slotLabel(d.slot)} on ${d.date} has no entry`, `alert-${k}`);
    }
  }, [ops.notifyDue, ops.notifyLevel, ops.loaded]);

  const cur = tabs.find((t) => t.id === tab) ?? tabs[0];
  const pick = (d: string) => {
    setDate(d);
    setTab("day");
  };
  const goEntry = (d: string, slot: number) => {
    setJump({ date: d, slot });
    setTab("entry");
  };

  const turnOnNotifications = async () => {
    const r = await enableNotifications();
    setPerm(r);
    if (r === "granted") {
      toast.success("Notifications are on");
      void pushLocal("Notifications are on", "You will be told when an hour is missed or the day falls behind.", "welcome");
    } else toast.error("Notifications are blocked. Allow them in the browser's site settings.");
  };

  const exportCurrent = () => {
    if (!pageRef.current || !cur) return;
    printSections([{ title: cur.label, html: pageRef.current.innerHTML }], `${cur.label} report`);
  };

  const exportAll = async () => {
    const start = tab;
    setExporting(true);
    try {
      const out: { title: string; html: string }[] = [];
      for (const t of tabs.filter((x) => x.dash && x.id !== "assistant")) {
        setTab(t.id);
        await wait(900);
        if (pageRef.current) out.push({ title: t.label, html: pageRef.current.innerHTML });
      }
      setTab(start);
      printSections(out, `Production report · target ${target}/hour`);
    } catch {
      toast.error("Could not build the PDF");
    } finally {
      setExporting(false);
    }
  };

  if (!cur) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-sm">Your role ({s.me?.roleName}) has no pages yet. Ask an admin to give it permissions.</p>
        <InstallButton />
        <Button variant="outline" onClick={s.signOut}>Sign out</Button>
      </div>
    );
  }
  const showDashTools = cur.dash && cur.id !== "assistant";
  const canPdf = s.can("pdf.export");
  const canGoal = tabs.some((t) => t.id === "goal");

  return (
    <div className="min-h-screen bg-muted/30">
      <header className="bg-card">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground"><Factory className="h-5 w-5" /></span>
            <div>
              <h1 className="text-lg font-semibold leading-tight tracking-tight">{brand.title}</h1>
              <p className="text-xs text-muted-foreground">{brand.company ? `${brand.company} · ` : ""}target {target} boxes/hour</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            {showDashTools && canPdf && (
              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" onClick={exportCurrent} disabled={exporting}><Download className="mr-1.5 h-4 w-4" />This page PDF</Button>
                <Button size="sm" variant="outline" onClick={exportAll} disabled={exporting}>
                  {exporting ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Download className="mr-1.5 h-4 w-4" />}All pages PDF
                </Button>
              </div>
            )}
            <InstallButton />
            {perm === "default" && (
              <Button size="sm" variant="outline" onClick={turnOnNotifications}><BellRing className="mr-1.5 h-4 w-4" />Turn on notifications</Button>
            )}
            <div className="flex items-center gap-2 border-l pl-3">
              <div className="text-right leading-tight">
                <p className="text-sm font-medium">{s.me?.name}</p>
                <p className="text-xs text-muted-foreground">{s.me?.roleName}</p>
              </div>
              <Button size="icon" variant="ghost" aria-label="Sign out" onClick={s.signOut}><LogOut className="h-4 w-4" /></Button>
            </div>
          </div>
        </div>
      </header>
      <div className="sticky top-0 z-30 border-b bg-card/95 shadow-sm backdrop-blur">
        <TabNav
          tabs={tabs.map((t) => ({ id: t.id, label: t.label, icon: t.icon, badge: t.id === "alerts" ? ops.unreadCount : t.id === "goal" && plan.status === "behind" ? 1 : 0 }))}
          activeId={cur.id}
          onPick={setTab}
          disabled={exporting}
        />
      </div>
      <main className="mx-auto max-w-7xl p-4">
        {canGoal && cur.id !== "goal" && !exporting && <GoalBanner plan={plan} onOpen={() => setTab("goal")} />}
        <div ref={pageRef}>
          {cur.id === "entry" && <HourlyEntry jump={jump} onJumped={() => setJump(null)} />}
          {cur.id === "goal" && <Plan />}
          {cur.id === "shifts" && <Shifts />}
          {cur.id === "alerts" && <Alerts onEnter={goEntry} />}
          {cur.id === "log" && <EntryLog onEdit={goEntry} />}
          {cur.id === "parts" && <PartTotals />}
          {cur.id === "pairing" && <PartPairing />}
          {cur.id === "admin" && <Admin />}
          {(cur.id === "overview" || cur.id === "hourly") && <div className="mb-4"><FilterBar filter={filter} onChange={setFilter} today={today} /></div>}
          {cur.id === "overview" && <Overview target={target} days={fdays} onPick={pick} />}
          {cur.id === "hourly" && <Hourly target={target} days={fdays} window={window} onPick={pick} />}
          {cur.id === "period" && <Period target={target} days={allDays} today={today} onPick={pick} />}
          {cur.id === "losses" && <Losses target={target} days={allDays} onPick={pick} />}
          {cur.id === "day" && <DayDetail target={target} days={allDays} date={date} onPick={setDate} />}
          {cur.id === "recs" && <Recommendations target={target} days={allDays} />}
          {cur.id === "assistant" && <Assistant target={target} days={allDays} />}
          {cur.id === "quality" && <DataQuality days={allDays} todayDate={today} />}
        </div>
      </main>
    </div>
  );
}
