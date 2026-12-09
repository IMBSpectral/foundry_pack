import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Button, Card, ErrorText, Table, useAction } from "@/kit/ui";
import { BreakdownForm, BreakdownTable, CloseForm } from "./Breakdowns";
import { assetBadge, critBadge, fmtMin, Stat, typeLabel, usePlant, type Asset, type Breakdown, type Meter, type WorkOrder } from "./common";
import { WoModal, WoTable } from "./WorkOrders";

type Data = {
  today: string;
  down: Asset[];
  breakdowns: Breakdown[];
  work_orders: WorkOrder[];
  meters_unread: Meter[];
  stats: { assets: number; down: number; maintenance: number; open_breakdowns: number; breakdown_minutes_today: number; wo_open: number; wo_overdue: number; meters: number; meters_read: number };
};

export function Today() {
  const { can } = useSession();
  const { tz } = usePlant();
  const nav = useNavigate();
  const [d, setD] = useState<Data>();
  const [report, setReport] = useState(false);
  const [closing, setClosing] = useState<Breakdown>();
  const [wo, setWo] = useState<WorkOrder>();
  const load = useAction();
  const refresh = useCallback(() => load.run(async () => setD(await api<Data>("overview"))), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);
  const done = () => {
    setReport(false);
    setClosing(undefined);
    setWo(undefined);
    void refresh();
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">Today</h1>
        {d && <span className="text-sm text-muted-foreground">Production date {d.today}</span>}
        <span className="flex-1" />
        {can("maint.edit") && (
          <>
            <Button size="sm" tone="outline" onClick={() => nav("/utilities")}>Meter readings</Button>
            <Button size="sm" tone="danger" onClick={() => setReport(true)}>Report breakdown</Button>
          </>
        )}
      </div>
      <ErrorText>{load.error}</ErrorText>
      {!d ? (
        !load.error && <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
            <Stat label="Assets down" value={d.stats.down} tone={d.stats.down ? "text-red-700" : ""} hint={`of ${d.stats.assets} in use`} />
            <Stat label="Under maintenance" value={d.stats.maintenance} />
            <Stat label="Breakdown time today" value={fmtMin(d.stats.breakdown_minutes_today)} />
            <Stat label="Open work orders" value={d.stats.wo_open} />
            <Stat label="Overdue" value={d.stats.wo_overdue} tone={d.stats.wo_overdue ? "text-amber-700" : ""} />
            <Stat label="Meters read today" value={d.stats.meters ? `${d.stats.meters_read}/${d.stats.meters}` : "—"} />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Down or under maintenance">
              <Table
                rows={d.down}
                rowKey="asset_id"
                empty="Everything is running."
                onRow={(a) => nav(`/assets/${encodeURIComponent(a.asset_id)}`)}
                cols={[
                  { key: "asset_id", label: "Asset", render: (a) => <span><span className="font-medium">{a.asset_id}</span> {a.name}</span> },
                  { key: "type", label: "Type", render: (a) => typeLabel(a.type) },
                  { key: "criticality", label: "Criticality", render: (a) => critBadge(a.criticality) },
                  { key: "status", label: "", render: (a) => assetBadge(a.status) },
                ]}
              />
            </Card>
            <Card title="Meters not read today">
              {d.meters_unread.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">{d.stats.meters ? "All meters are read." : "No meters set up."}</p>
              ) : (
                <div className="flex flex-wrap gap-2 text-sm">
                  {d.meters_unread.map((m) => (
                    <Link key={m.code} to="/utilities" className="rounded-md border px-2 py-1 hover:bg-muted">{m.code} · {m.name}</Link>
                  ))}
                </div>
              )}
            </Card>
          </div>
          <Card title="Open breakdowns">
            <BreakdownTable rows={d.breakdowns} tz={tz} onRow={can("maint.edit") ? setClosing : undefined} />
            {d.breakdowns.length > 0 && can("maint.edit") && <p className="mt-2 text-xs text-muted-foreground">Click a breakdown to close it when the asset is running again.</p>}
          </Card>
          <Card title="Work orders to do">
            <WoTable rows={d.work_orders} onRow={setWo} />
          </Card>
        </>
      )}
      <BreakdownForm open={report} onClose={() => setReport(false)} onSaved={done} />
      <CloseForm bd={closing} onClose={() => setClosing(undefined)} onSaved={done} />
      <WoModal wo={wo} onClose={() => setWo(undefined)} onSaved={done} />
    </div>
  );
}
