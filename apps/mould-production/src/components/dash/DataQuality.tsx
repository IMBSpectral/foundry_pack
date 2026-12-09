import { AlertCircle, CheckCircle2 } from "lucide-react";
import { completeness } from "@/lib/analytics";
import type { DayRec } from "@/lib/data";
import { EmptyData, Section } from "./shared";

export default function DataQuality({ days, todayDate }: { days: DayRec[]; todayDate: string }) {
  if (!days.length) return <EmptyData />;
  const rows = completeness(days);
  return (
    <div className="space-y-4">
      <Section title="Hours entered per day" hint="Every scheduled hour (lunch excluded) should have an entry. Today is still in progress, so its missing hours are not an error yet.">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Day</th><th className="text-right">Entered</th><th className="text-right">Expected</th><th className="text-right">Missing</th><th /></tr></thead>
          <tbody>
            {rows.map((r) => {
              const live = r.date >= todayDate;
              return (
                <tr key={r.date} className="border-t">
                  <td className="py-1.5">{r.label}</td>
                  <td className="text-right">{r.entered}</td>
                  <td className="text-right">{r.expected}</td>
                  <td className="text-right font-medium">{r.missing}</td>
                  <td className="pl-3">{r.missing === 0 || live ? <CheckCircle2 className="h-4 w-4 text-chart-2" /> : <AlertCircle className="h-4 w-4 text-destructive" />}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Section>
      <Section title="How the numbers are defined">
        <ul className="list-disc space-y-1.5 pl-5 text-sm">
          <li>Boxes = moulds entered per hour. Running hours = entered hours minus the stoppage minutes.</li>
          <li>Scheduled time = 24 hours minus the lunch hours set in Admin (inside the hours selected in the filter).</li>
          <li>Gap = logged stoppages + hours with no entry + running-speed shortfall.</li>
          <li>Stoppage minutes and causes come straight from the hourly entry form (up to 60 minutes an hour).</li>
        </ul>
      </Section>
    </div>
  );
}
