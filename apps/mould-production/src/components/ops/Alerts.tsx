import { useEffect, useRef } from "react";
import { BellRing, CheckCheck, CheckCircle2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { LEVEL_NAME, useOps } from "@/lib/ops";
import { settingNum, useSession } from "@/lib/session";
import { slotEndMs, slotLabel } from "../../../functions/_shared/shifts";

export default function Alerts({ onEnter }: { onEnter: (date: string, slot: number) => void }) {
  const s = useSession();
  const ops = useOps();
  const off = settingNum(s.settings, "tz", 330);
  // Opening the Alerts tab marks what is listed as read when the person leaves it.
  const latest = useRef<string[]>([]);
  latest.current = ops.openAlerts.map((a) => a.id);
  useEffect(() => () => ops.markRead(latest.current), []); // eslint-disable-line react-hooks/exhaustive-deps
  const mins = (a: { date: string; slot: number }) => Math.floor((ops.now - slotEndMs(a.date, a.slot, off)) / 60000);
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold tracking-tight">Alerts</h2>
        <p className="text-sm text-muted-foreground">
          An hour with no entry alerts the operator {settingNum(s.settings, "esc1", 10)} min after it closes, the manager {settingNum(s.settings, "esc2", 10)} min after that, then the admin {settingNum(s.settings, "esc3", 10)} min after that. An alert clears when the hour is entered.
        </p>
      </div>
      {ops.unreadCount > 0 && (
        <button className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline" onClick={() => ops.markRead(latest.current)}>
          <CheckCheck className="h-4 w-4" />Mark all as read ({ops.unreadCount})
        </button>
      )}
      {ops.openAlerts.length === 0 ? (
        <Card className="flex items-center gap-3 p-6 text-sm text-muted-foreground"><CheckCircle2 className="h-5 w-5 text-chart-2" />No open alerts for your role.</Card>
      ) : (
        <div className="space-y-2">
          {ops.openAlerts.map((a) => (
            <Card key={a.id} className={"flex flex-wrap items-center justify-between gap-3 p-4 " + (ops.isRead(a.id) ? "opacity-60" : "border-primary/40")}>
              <div className="flex items-center gap-3">
                <BellRing className={a.level === 3 ? "h-5 w-5 text-destructive" : a.level === 2 ? "h-5 w-5 text-chart-3" : "h-5 w-5 text-chart-1"} />
                <div>
                  <p className="font-medium">{LEVEL_NAME[a.level]}: {slotLabel(a.slot)} on {a.date}{!ops.isRead(a.id) && <span className="ml-2 rounded bg-primary px-1.5 py-0.5 text-[10px] font-semibold uppercase text-primary-foreground">New</span>}</p>
                  <p className="text-xs text-muted-foreground">No entry, {mins(a)} min after the hour closed. Raised {new Date(a.raised_at).toLocaleTimeString()}.</p>
                </div>
              </div>
              <div className="flex items-center gap-3">
              {!ops.isRead(a.id) && <button className="text-sm text-muted-foreground hover:text-foreground" onClick={() => ops.markRead([a.id])}>Mark read</button>}
              {s.can("entry.create") && <button className="text-sm font-medium text-primary underline-offset-4 hover:underline" onClick={() => onEnter(a.date, a.slot)}>Enter this hour</button>}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
