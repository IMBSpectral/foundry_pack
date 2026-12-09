import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "@/kit/cloud";
import { Badge, Button, Card, ErrorText, Input, Table, useAction } from "@/kit/ui";
import { STAGE_LABEL, toCsv } from "@/lib/model";
import { download, LotTable, lotLink, SourcesTable, Stat, SyncBar } from "./common";
import type { Overview as Data } from "./types";

export function Overview() {
  const nav = useNavigate();
  const [d, setD] = useState<Data>();
  const [q, setQ] = useState("");
  const load = useAction();
  const refresh = useCallback(() => load.run(async () => setD(await api<Data>("overview"))), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);
  const errors = d?.sources.filter((s) => s.error) ?? [];
  const exportWip = () => {
    if (!d) return;
    download(
      `wip-by-stage-${d.today}.csv`,
      toCsv(d.wip.rows, [
        { key: "stage", label: "Stage", value: (r) => STAGE_LABEL[r.stage] },
        { key: "part_no", label: "Part" },
        { key: "pieces", label: "Pieces" },
        { key: "lots", label: "Lots" },
        { key: "oldest_lot", label: "Oldest lot" },
        { key: "oldest_date", label: "Waiting since" },
        { key: "age_days", label: "Age (days)" },
      ]),
    );
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">Work in progress</h1>
        {d && <span className="text-sm text-muted-foreground">production day {d.today}</span>}
        <span className="flex-1" />
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (q.trim()) nav(`/lots?q=${encodeURIComponent(q.trim())}`); }}>
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Lot, heat, pour, part or dispatch" className="w-64" />
          <Button type="submit" size="sm">Find</Button>
        </form>
      </div>
      {d && <SyncBar lastSynced={d.lastSynced} onDone={() => void refresh()} />}
      <ErrorText>{load.error}</ErrorText>
      {d && errors.length > 0 && (
        <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">
          {errors.map((s) => s.label).join(", ")} couldn't be read on the last refresh; their last good copy is shown. See "Sources" below.
        </p>
      )}
      {!d ? (
        !load.error && <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {d.lotsConnected ? (
              <>
                <Stat label="Pieces in WIP" value={d.wip.total} hint={`lots of the last ${d.days} days`} />
                <Stat label="Lots in WIP" value={d.wip.lots} />
              </>
            ) : (
              <>
                <Stat label="Pieces in WIP" value="—" hint="Shakeout & Recovery not connected" />
                <Stat label="Lots in WIP" value="—" hint="Shakeout & Recovery not connected" />
              </>
            )}
            <Stat label="Lots that don't add up" value={d.flagged.length} tone={d.flagged.length ? "text-red-700" : ""} />
            <Stat label="Lots on watch" value={d.watches.length} tone={d.watches.length ? "text-sky-700" : ""} />
          </div>

          <Card title="WIP by stage" actions={<Button size="sm" tone="outline" disabled={!d.wip.rows.length} onClick={exportWip}>Export CSV</Button>}>
            <Table
              rows={d.wip.rows.map((r) => ({ ...r, id: `${r.stage}|${r.part_no}` }))}
              empty={d.lotsConnected ? "Nothing waiting between stages." : "No lots read yet."}
              cols={[
                { key: "stage", label: "Waiting at / in", render: (r) => <span className="font-medium">{STAGE_LABEL[r.stage]}</span> },
                { key: "part_no", label: "Part" },
                { key: "pieces", label: "Pieces", className: "text-right", render: (r) => r.pieces.toLocaleString() },
                { key: "lots", label: "Lots", className: "text-right" },
                { key: "oldest_lot", label: "Oldest lot", render: (r) => <Link to={lotLink(r.oldest_lot)} className="hover:underline">{r.oldest_lot}</Link> },
                { key: "age_days", label: "Waiting (days)", className: "text-right", render: (r) => (r.age_days > d.ageWarnDays ? <Badge tone="warn">{r.age_days}</Badge> : r.age_days) },
              ]}
            />
            <p className="mt-2 text-[11px] text-muted-foreground">
              Pieces out of a stage not yet taken by the next stage, plus pieces being worked on (a loaded furnace, a machining job, a lot on hold or rework). Finished goods stock isn't WIP.
            </p>
          </Card>

          {d.flagged.length > 0 && (
            <Card title="Lots whose pieces don't add up">
              <LotTable rows={d.flagged} onRow={(l) => nav(lotLink(l.lot_id))} />
            </Card>
          )}

          {d.watches.length > 0 && (
            <Card title="On watch">
              <Table
                rows={d.watches}
                cols={[
                  { key: "lot_id", label: "Lot", render: (r) => <Link to={lotLink(r.lot_id)} className="font-medium hover:underline">{r.lot_id}</Link> },
                  { key: "note", label: "Why" },
                  { key: "by", label: "By" },
                  { key: "at", label: "Since", render: (r) => r.at.slice(0, 10) },
                ]}
              />
            </Card>
          )}

          <Card title="Sources">
            <SourcesTable rows={d.sources} />
          </Card>
        </>
      )}
    </div>
  );
}
