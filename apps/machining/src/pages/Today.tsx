import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, fmtDate, Table, useAction } from "@/kit/ui";
import { jobLink, JobTable, Stat } from "./common";
import { JobForm } from "./Forms";
import type { Job, LinkState, VendorStat } from "./types";

type Overview = {
  today: string;
  stats: { machined_today: number; rejected_today: number; jobs_done_today: number; open_inhouse: number; pieces_inhouse: number; at_vendor_jobs: number; pieces_at_vendor: number; overdue: number; to_finish: number };
  open: Job[];
  done: Job[];
  overdue: Job[];
  vendors: VendorStat[];
  partsNeeding: { part_no: string; description: string }[];
  partsState: LinkState;
};

export function VendorTable({ rows }: { rows: VendorStat[] }) {
  return (
    <Table
      rows={rows}
      rowKey="vendor"
      empty="No outsourced jobs yet."
      cols={[
        { key: "vendor", label: "Vendor", render: (r) => <span className="font-medium">{r.vendor}</span> },
        { key: "jobs", label: "Jobs", className: "text-right" },
        { key: "at_vendor_jobs", label: "Jobs out", className: "text-right" },
        { key: "pieces_at_vendor", label: "Pieces out", className: "text-right" },
        { key: "overdue", label: "Overdue", className: "text-right", render: (r) => (r.overdue ? <Badge tone="bad">{r.overdue}</Badge> : "0") },
        { key: "avg_turnaround_days", label: "Avg. turnaround (days)", className: "text-right", render: (r) => r.avg_turnaround_days ?? "—" },
        { key: "max_turnaround_days", label: "Longest (days)", className: "text-right", render: (r) => r.max_turnaround_days ?? "—" },
        { key: "pieces_sent", label: "Pieces sent", className: "text-right" },
        { key: "pieces_received", label: "Received back", className: "text-right" },
        { key: "rejected", label: "Rejected", className: "text-right" },
      ]}
    />
  );
}

export function Today() {
  const { can } = useSession();
  const nav = useNavigate();
  const [d, setD] = useState<Overview>();
  const [creating, setCreating] = useState(false);
  const load = useAction();
  const sync = useAction();
  const refresh = useCallback(() => load.run(async () => setD(await api<Overview>("overview"))), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);
  const edit = can("machining.edit");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">Today</h1>
        {d && <span className="text-sm text-muted-foreground">production day {d.today}</span>}
        <span className="flex-1" />
        {edit && <Button size="sm" onClick={() => setCreating(true)}>New job</Button>}
      </div>
      <ErrorText>{load.error || sync.error}</ErrorText>
      {!d ? (
        !load.error && <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <Stat label="Machined OK today" value={d.stats.machined_today} tone="text-emerald-700" hint={`${d.stats.jobs_done_today} job(s) finished`} />
            <Stat label="Rejected today" value={d.stats.rejected_today} tone={d.stats.rejected_today ? "text-amber-700" : ""} />
            <Stat label="In-house open" value={d.stats.pieces_inhouse} hint={`${d.stats.open_inhouse} job(s)`} />
            <Stat label="Pieces at vendors" value={d.stats.pieces_at_vendor} hint={`${d.stats.at_vendor_jobs} job(s); ${d.stats.to_finish} back, to finish`} />
            <Stat label="Overdue returns" value={d.stats.overdue} tone={d.stats.overdue ? "text-red-700" : ""} />
          </div>

          {d.overdue.length > 0 && (
            <Card title="Overdue from vendors">
              <JobTable rows={d.overdue} onRow={(j) => nav(jobLink(j))} />
            </Card>
          )}

          <Card title="Open jobs">
            <JobTable rows={d.open} onRow={(j) => nav(jobLink(j))} empty="No open jobs." />
          </Card>

          {d.done.length > 0 && (
            <Card title="Finished today">
              <JobTable rows={d.done} onRow={(j) => nav(jobLink(j))} />
            </Card>
          )}

          <div className="grid gap-4 lg:grid-cols-3">
            <Card title="Vendor turnaround (jobs of the last 180 days)" className="lg:col-span-2">
              <VendorTable rows={d.vendors} />
            </Card>
            <Card
              title="Parts that need machining"
              actions={
                edit && d.partsState.connected ? (
                  <Button size="sm" tone="ghost" disabled={sync.busy} onClick={() => void sync.run(async () => { await api("parts.sync"); toast.success("Parts updated"); await refresh(); })}>Update</Button>
                ) : undefined
              }
            >
              {!d.partsState.connected ? (
                <p className="text-sm text-muted-foreground">Product & Engineering isn't connected, so part routes aren't known.</p>
              ) : (
                <>
                  {d.partsState.error && <p className="mb-2 text-xs text-amber-700">Couldn't update: {d.partsState.error}</p>}
                  <Table rows={d.partsNeeding} rowKey="part_no" empty="No approved part has machining on its route." cols={[{ key: "part_no", label: "Part", render: (r) => <span className="font-medium">{r.part_no}</span> }, { key: "description", label: "Description" }]} />
                  <p className="mt-2 text-[11px] text-muted-foreground">From each part's route. Updated {d.partsState.syncedAt ? fmtDate(d.partsState.syncedAt) : "never"}.</p>
                </>
              )}
            </Card>
          </div>
        </>
      )}
      <JobForm open={creating} onClose={() => setCreating(false)} onSaved={(id) => { setCreating(false); nav(jobLink({ job_id: id })); }} />
    </div>
  );
}
