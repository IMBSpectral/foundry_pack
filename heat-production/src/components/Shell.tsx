import { useEffect, useMemo, useRef, useState } from "react";
import { Bell, BellRing, ClipboardList, Clock, Factory, Flame, History, Hash, LayoutDashboard, LogOut, Scale, ShieldCheck, TrendingDown, Users } from "lucide-react";
import { brand } from "@/brand";
import { toast } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { dateRange } from "@/lib/analytics";
import { dayKey, dayOf } from "@/lib/furnace";
import { useStore } from "@/lib/store";
import { useAuth } from "@/lib/auth";
import InstallButton from "@/components/InstallButton";
import Shifts from "@/components/ops/Shifts";
import UsersAccess from "@/components/ops/UsersAccess";
import EntryForm from "@/components/ops/EntryForm";
import FurnaceStatus, { AlertList } from "@/components/ops/FurnaceStatus";
import EntryLog from "@/components/ops/EntryLog";
import Overview from "@/components/dash/Overview";
import Furnaces from "@/components/dash/Furnaces";
import Hourly from "@/components/dash/Hourly";
import Losses from "@/components/dash/Losses";
import PartHeats from "@/components/dash/PartHeats";
import Tonnage from "@/components/dash/Tonnage";
import { DrillProvider } from "@/components/dash/DrillPanel";

const TABS = [
  { id: "entry", label: "Log heats", icon: ClipboardList, dash: false },
  { id: "furnaces", label: "Furnace status", icon: Flame, dash: false },
  { id: "log", label: "Entry log", icon: History, dash: false },
  { id: "overview", label: "Overview", icon: LayoutDashboard, dash: true },
  { id: "fa", label: "Furnaces", icon: Flame, dash: true },
  { id: "hourly", label: "Hourly", icon: Clock, dash: true },
  { id: "losses", label: "Losses", icon: TrendingDown, dash: true },
  { id: "parts", label: "Heats per part", icon: Hash, dash: true },
  { id: "tonnage", label: "Tonnage", icon: Scale, dash: true },
  { id: "shifts", label: "Shifts", icon: Users, dash: false },
  { id: "users", label: "Users & access", icon: ShieldCheck, dash: false },
];

export default function Shell() {
  const { data, alerts, now, baselineReady, sharedReady } = useStore();
  const { email, role, can, signOut } = useAuth();
  const tabs = TABS.filter((t) => can(t.id, "read"));
  const [tab, setTab] = useState("overview");
  const today = dayKey(now);
  const first = data.entries[0] ? dayOf(data.entries[0].ts) : today;
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const seen = useRef<Set<string> | null>(null);

  useEffect(() => {
    if (seen.current === null) seen.current = new Set();
    for (const a of alerts) {
      if (seen.current.has(a.id)) continue;
      seen.current.add(a.id);
      const t = a.level === "critical" ? toast.error : toast.warning;
      t(a.message, { description: a.standby, duration: 12000 });
      if ("Notification" in window && Notification.permission === "granted") new Notification(a.message, { body: a.standby });
    }
  }, [alerts]);

  const days = useMemo(() => dateRange(from <= to ? from : to, from <= to ? to : from), [from, to]);
  const entries = useMemo(() => data.entries.filter((e) => dayOf(e.ts) >= days[0] && dayOf(e.ts) <= days[days.length - 1]), [data.entries, days]);
  const cur = tabs.find((t) => t.id === tab) ?? tabs[0];
  const preset = (n: number) => {
    const d = new Date(now.getTime());
    d.setUTCDate(d.getUTCDate() - n + 1);
    setFrom(dayKey(d));
    setTo(today);
  };
  const notifOk = "Notification" in window && Notification.permission === "default";

  return (
    <DrillProvider>
      <div className="min-h-screen">
        {(!baselineReady || !sharedReady) && <div role="alert" className="bg-amber-100 p-3 text-sm font-medium text-amber-950">{!sharedReady ? "Live melting data unavailable, incomplete or refreshing. Do not rely on displayed records until reconciled." : "Furnace opening counters are not verified. Counter-based alerts are disabled; use approved maintenance records."}</div>}
        <header className="bg-sidebar text-sidebar-foreground">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground"><Factory className="h-5 w-5" /></span>
              <div>
                <h1 className="text-lg font-semibold leading-tight tracking-tight">{brand.title}</h1>
                <p className="text-xs opacity-70">4 furnaces · 2 run together · 2 heats per hour</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs opacity-80"><span className="rounded bg-white/15 px-1.5 py-0.5 font-medium capitalize">{role}</span> {email}</span>
              <InstallButton />
              <Button size="sm" variant="secondary" onClick={signOut}><LogOut className="mr-1.5 h-4 w-4" />Sign out</Button>
              {notifOk && <Button size="sm" variant="secondary" onClick={() => Notification.requestPermission().then(() => toast.success("Notifications updated"))}><BellRing className="mr-1.5 h-4 w-4" />Enable notifications</Button>}
              {can("furnaces", "read") && <button onClick={() => setTab("furnaces")} className="relative flex h-9 items-center gap-1.5 rounded-md bg-white/10 px-3 text-sm hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={`${alerts.length} furnace alerts`}>
                <Bell className="h-4 w-4" />{baselineReady && sharedReady ? `${alerts.length} alert${alerts.length === 1 ? "" : "s"}` : "Alerts unavailable"}
              </button>}
            </div>
          </div>
        </header>
        <nav className="sticky top-0 z-30 border-b border-white/30 bg-card/50 shadow-sm backdrop-blur-xl backdrop-saturate-150" aria-label="Pages">
          <div className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4">
            {tabs.map((t) => (
              <button key={t.id} onClick={() => setTab(t.id)} aria-current={t.id === cur.id ? "page" : undefined} className={cn("flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-3 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring", t.id === cur.id ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground", t.dash && t.id === "overview" && "ml-3 border-l pl-4")}>
                <t.icon className="h-4 w-4" />{t.label}
                {t.id === "furnaces" && alerts.length > 0 && <span className="rounded-full bg-destructive px-1.5 text-[10px] text-destructive-foreground">{alerts.length}</span>}
              </button>
            ))}
          </div>
        </nav>
        <main className="mx-auto max-w-7xl space-y-4 p-4">
          {alerts.length > 0 && cur.id !== "furnaces" && can("furnaces", "read") && (
            <div className="space-y-2">
              <AlertList />
            </div>
          )}
          {cur.dash && (
            <div className="flex flex-wrap items-end gap-3 glass-panel rounded-xl p-3">
              <label className="text-xs font-medium text-muted-foreground">From
                <input type="date" min={first} max={today} value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} className="mt-1 block h-9 rounded-md border border-input bg-background px-2 text-sm" />
              </label>
              <label className="text-xs font-medium text-muted-foreground">To
                <input type="date" min={first} max={today} value={to} onChange={(e) => e.target.value && setTo(e.target.value)} className="mt-1 block h-9 rounded-md border border-input bg-background px-2 text-sm" />
              </label>
              <div className="flex gap-1">
                <Button size="sm" variant="outline" onClick={() => preset(1)}>Today</Button>
                <Button size="sm" variant="outline" onClick={() => preset(7)}>Last 7 days</Button>
                <Button size="sm" variant="outline" onClick={() => { setFrom(`${today.slice(0, 8)}01`); setTo(today); }}>Month to date</Button>
              </div>
              <span className="ml-auto text-xs text-muted-foreground">{entries.length} entries · {days.length} day{days.length === 1 ? "" : "s"}</span>
            </div>
          )}
          {cur.id === "entry" && <EntryForm />}
          {cur.id === "furnaces" && <FurnaceStatus />}
          {cur.id === "log" && <EntryLog />}
          {cur.id === "overview" && <Overview entries={entries} days={days} />}
          {cur.id === "fa" && <Furnaces entries={entries} days={days} />}
          {cur.id === "hourly" && <Hourly entries={entries} days={days} />}
          {cur.id === "losses" && <Losses entries={entries} days={days} />}
          {cur.id === "parts" && <PartHeats entries={entries} />}
          {cur.id === "tonnage" && <Tonnage entries={entries} days={days} />}
          {cur.id === "shifts" && <Shifts />}
          {cur.id === "users" && <UsersAccess />}
        </main>
      </div>
    </DrillProvider>
  );
}
