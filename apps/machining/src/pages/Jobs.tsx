import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "@/kit/cloud";
import { Button, Card, ErrorText, Field, Input, Select, useAction } from "@/kit/ui";
import { addDays, BASIS_LABEL, STATUS_LABEL, STATUSES, toCsv } from "@/lib/model";
import { download, jobLink, JobTable } from "./common";
import { VendorTable } from "./Today";
import type { Job, VendorStat } from "./types";

type Result = { from: string; to: string; today: string; rows: Job[]; vendors: VendorStat[] };
type Filters = { from: string; to: string; part: string; lot: string; vendor: string; status: string; mode: string };

export function Jobs({ vendorsOnly }: { vendorsOnly?: boolean }) {
  const nav = useNavigate();
  const [f, setF] = useState<Filters>({ from: "", to: "", part: "", lot: "", vendor: "", status: "", mode: vendorsOnly ? "outsourced" : "" });
  const [res, setRes] = useState<Result>();
  const load = useAction();
  const search = useCallback(
    (x: Filters) =>
      load.run(async () => {
        const r = await api<Result>("jobs.list", x);
        setRes(r);
        setF((y) => ({ ...y, from: r.from, to: r.to }));
      }),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );
  useEffect(() => {
    void load.run(async () => {
      const today = (await api<Result>("jobs.list", {})).today;
      await search({ ...f, from: addDays(today, vendorsOnly ? -89 : -29), to: today });
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof Filters) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const exportCsv = () => {
    if (!res) return;
    download(
      `machining-jobs-${res.from}-to-${res.to}.csv`,
      toCsv(res.rows, [
        { key: "job_id", label: "Job" },
        { key: "date", label: "Job date" },
        { key: "lot_id", label: "Casting lot" },
        { key: "from_lot", label: "Lot from Shakeout & Recovery", value: (r) => (r.from_lot ? "yes" : "no (typed)") },
        { key: "part_no", label: "Part" },
        { key: "heat_no", label: "Heat" },
        { key: "basis", label: "Pieces checked against", value: (r) => (r.basis ? BASIS_LABEL[r.basis] : "not checked") },
        { key: "mode", label: "In-house / outsourced", value: (r) => (r.mode === "outsourced" ? "outsourced" : "in-house") },
        { key: "machine", label: "Machine" },
        { key: "operation", label: "Operation" },
        { key: "operator", label: "Operator" },
        { key: "vendor", label: "Vendor" },
        { key: "challan_no", label: "Challan" },
        { key: "sent_date", label: "Sent on" },
        { key: "expected_date", label: "Expected back" },
        { key: "received_date", label: "Received on" },
        { key: "pieces_in", label: "Pieces in / sent" },
        { key: "pieces_received", label: "Pieces received back" },
        { key: "machined_ok", label: "Machined OK" },
        { key: "rejected", label: "Rejected" },
        { key: "reject_reason", label: "Rejection reason" },
        { key: "not_returned", label: "Not returned by vendor" },
        { key: "unaccounted", label: "Unaccounted" },
        { key: "rate", label: "Rate per piece" },
        { key: "cost", label: "Cost (rate x pieces in)" },
        { key: "status", label: "Status", value: (r) => STATUS_LABEL[r.status] },
        { key: "done_date", label: "Finished on" },
        { key: "overdue", label: "Overdue", value: (r) => (r.overdue ? "yes" : "") },
        { key: "notes", label: "Notes" },
      ]),
    );
  };

  const sum = (k: "pieces_in" | "machined_ok" | "rejected") => res?.rows.reduce((s, r) => s + (r[k] ?? 0), 0) ?? 0;
  return (
    <div className="space-y-4">
      <Card title={vendorsOnly ? "Outsourced jobs" : "Machining jobs"}>
        <div className="mb-3 flex flex-wrap items-end gap-2">
          <Field label="From"><Input type="date" value={f.from} onChange={set("from")} className="w-40" /></Field>
          <Field label="To"><Input type="date" value={f.to} onChange={set("to")} className="w-40" /></Field>
          <Field label="Part"><Input value={f.part} onChange={set("part")} placeholder="PN-1001" className="w-28" /></Field>
          <Field label="Lot"><Input value={f.lot} onChange={set("lot")} placeholder="CL-…" className="w-36" /></Field>
          <Field label="Vendor"><Input value={f.vendor} onChange={set("vendor")} className="w-36" /></Field>
          <Field label="Status">
            <Select value={f.status} onChange={set("status")} className="w-36">
              <option value="">Any</option>
              {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
            </Select>
          </Field>
          {!vendorsOnly && (
            <Field label="Where">
              <Select value={f.mode} onChange={set("mode")} className="w-32">
                <option value="">Any</option>
                <option value="inhouse">In-house</option>
                <option value="outsourced">Outsourced</option>
              </Select>
            </Field>
          )}
          <Button disabled={load.busy} onClick={() => void search(f)}>Show</Button>
          <span className="flex-1" />
          <Button tone="outline" disabled={!res?.rows.length} onClick={exportCsv}>Export CSV</Button>
        </div>
        <ErrorText>{load.error}</ErrorText>
        {res && (
          <p className="mb-2 text-xs text-muted-foreground">
            {res.rows.length} job(s) dated {res.from} to {res.to} · {sum("pieces_in").toLocaleString()} pieces in · {sum("machined_ok").toLocaleString()} machined OK · {sum("rejected").toLocaleString()} rejected
          </p>
        )}
        <JobTable rows={res?.rows ?? []} onRow={(j) => nav(jobLink(j))} />
      </Card>
      {res && (
        <Card title="Vendor turnaround for these jobs">
          <VendorTable rows={res.vendors} />
        </Card>
      )}
    </div>
  );
}
