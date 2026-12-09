import { useCallback, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, Input, Table, useAction } from "@/kit/ui";
import { addDays, type Chemistry, type Status } from "@/lib/model";
import { fmtTime, heatLink, LinkState, sampleLabel, Stat, StatusBadge, usePlant, type HeatBase, type LinkSt, type MasterState, type MeltHeat } from "./common";
import { SampleForm } from "./Forms";

type HeatRow = HeatBase & { samples: number; tested_at: string | null; latest_type: string | null; chemistry: Chemistry; ce: number | null; temp_c: number | null; nodularity_pct: number | null; out: number; has_spec: boolean };
type Day = {
  date: string;
  today: string;
  heats: HeatRow[];
  untested: MeltHeat[];
  heatsState: LinkSt;
  materialsState: MasterState;
  elements: string[];
  stats: { tested: number; samples: number; approved: number; held: number; rejected: number; pending: number; untested: number | null };
};

export function Today() {
  const { can } = useSession();
  const { tz } = usePlant();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [d, setD] = useState<Day>();
  const [sample, setSample] = useState<{ heat?: { heat_no: string; date: string } } | null>(null);
  const load = useAction();
  const date = params.get("date") ?? "";
  const refresh = useCallback(() => load.run(async () => setD(await api<Day>("day.get", date ? { date } : {}))), [date]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);
  const setDate = (v: string) => setParams(v && v !== d?.today ? { date: v } : {});
  const edit = can("lab.edit");
  const order: Record<Status, number> = { held: 0, pending: 1, rejected: 2, approved: 3 };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">{d && d.date === d.today ? "Today" : "Lab day"}</h1>
        {d && (
          <>
            <Button size="sm" tone="ghost" onClick={() => setDate(addDays(d.date, -1))} aria-label="Previous day">←</Button>
            <Input type="date" value={d.date} onChange={(e) => e.target.value && setDate(e.target.value)} className="w-40" />
            <Button size="sm" tone="ghost" onClick={() => setDate(addDays(d.date, 1))} aria-label="Next day">→</Button>
            {d.date !== d.today && <Button size="sm" tone="outline" onClick={() => setDate("")}>Today</Button>}
          </>
        )}
        <span className="flex-1" />
        {edit && d && <Button size="sm" onClick={() => setSample({})}>Record sample</Button>}
      </div>
      <ErrorText>{load.error}</ErrorText>
      {!d ? (
        !load.error && <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            <LinkState name="Melting (heats)" state={d.heatsState} />
            <LinkState name="Product & Engineering (grade specs)" state={d.materialsState} />
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <Stat label="Heats tested" value={d.stats.tested} hint={`${d.stats.samples} sample(s)`} />
            <Stat label="Approved" value={d.stats.approved} tone="text-emerald-700" />
            <Stat label="Held" value={d.stats.held} tone={d.stats.held ? "text-amber-700" : ""} />
            <Stat label="Rejected" value={d.stats.rejected} tone={d.stats.rejected ? "text-red-700" : ""} />
            <Stat label="Waiting for decision" value={d.stats.pending} hint={d.stats.untested === null ? "Melting not connected" : `${d.stats.untested} heat(s) from Melting not tested yet`} />
          </div>
          <Card title="Heats">
            <Table
              rows={[...d.heats].sort((a, b) => order[a.status] - order[b.status] || a.heat_no.localeCompare(b.heat_no, undefined, { numeric: true }))}
              rowKey="heat_key"
              onRow={(h) => nav(heatLink(h))}
              empty="No heats tested this day."
              cols={[
                { key: "heat_no", label: "Heat", render: (r) => <span className="font-medium">{r.heat_no} {!r.from_melting && <Badge>Typed</Badge>}</span> },
                { key: "furnace", label: "Furnace" },
                { key: "grade", label: "Grade", render: (r) => <span>{r.grade || "—"} {r.grade && !r.has_spec && <Badge tone="warn">No spec</Badge>}</span> },
                { key: "samples", label: "Samples", className: "text-right" },
                { key: "latest", label: "Latest sample", render: (r) => (r.latest_type ? `${sampleLabel(r.latest_type)} · ${fmtTime(r.tested_at, tz)}` : "—") },
                { key: "out", label: "Chemistry", render: (r) => (!r.samples ? "—" : !r.has_spec ? <span className="text-xs text-muted-foreground">not checked</span> : r.out ? <Badge tone="bad">{r.out} out of range</Badge> : <Badge tone="good">In range</Badge>) },
                { key: "ce", label: "CE", className: "text-right", render: (r) => r.ce ?? "—" },
                { key: "temp_c", label: "°C", className: "text-right", render: (r) => r.temp_c ?? "—" },
                { key: "nodularity_pct", label: "Nodularity %", className: "text-right", render: (r) => r.nodularity_pct ?? "—" },
                { key: "status", label: "Decision", render: (r) => <span><StatusBadge status={r.status} />{r.reason && <span className="block text-[11px] text-muted-foreground">{r.reason}</span>}</span> },
              ]}
            />
          </Card>
          {d.untested.length > 0 && (
            <Card title="Heats from Melting not tested yet">
              <Table
                rows={d.untested}
                rowKey="heat_no"
                cols={[
                  { key: "heat_no", label: "Heat", render: (r) => <span className="font-medium">{r.heat_no}</span> },
                  { key: "furnace", label: "Furnace" },
                  { key: "grade", label: "Grade", render: (r) => r.grade ?? "—" },
                  { key: "status", label: "Melting status" },
                  ...(edit ? [{ key: "x", label: "", render: (r: MeltHeat) => <Button size="sm" tone="outline" onClick={() => setSample({ heat: { heat_no: r.heat_no, date: d.date } })}>Record sample</Button> }] : []),
                ]}
              />
            </Card>
          )}
          <SampleForm open={!!sample} onClose={() => setSample(null)} onSaved={(r) => { setSample(null); nav(heatLink(r)); }} date={d.date} heat={sample?.heat} known={d.heats.map((h) => h.heat_no)} />
        </>
      )}
    </div>
  );
}
