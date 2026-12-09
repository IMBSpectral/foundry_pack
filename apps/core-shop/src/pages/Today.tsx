import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, Input, Table, useAction } from "@/kit/ui";
import { addDays } from "@/lib/model";
import { batchLink, boxLink, rejectsText, Stat, type Batch, type Move } from "./common";
import { BatchForm, MoveForm } from "./Forms";

type Day = {
  date: string;
  today: string;
  batches: Batch[];
  moves: Move[];
  by_part: { part_no: string; core_box: string; made: number; ok: number; rejected: number }[];
  by_reason: { reason: string; qty: number }[];
  stats: { made: number; ok: number; rejected: number; awaiting: number; issued: number; scrapped: number };
};

export function BatchTable({ rows, onRow, showDate }: { rows: Batch[]; onRow?: (b: Batch) => void; showDate?: boolean }) {
  return (
    <Table
      rows={rows}
      onRow={onRow}
      empty="No core batches."
      cols={[
        { key: "batch_id", label: "Batch", render: (r) => <span className="font-medium">{r.batch_id}</span> },
        ...(showDate ? [{ key: "date", label: "Date" }] : []),
        { key: "shift", label: "Shift" },
        { key: "core_box", label: "Core box", render: (r) => <Link className="hover:underline" to={boxLink(r.core_box)} onClick={(e) => e.stopPropagation()}>{r.core_box}</Link> },
        { key: "part_no", label: "Part" },
        { key: "made", label: "Made", className: "text-right" },
        { key: "ok", label: "OK", className: "text-right", render: (r) => <span className="text-emerald-700">{r.ok}</span> },
        { key: "rejected", label: "Rejected", className: "text-right", render: (r) => (r.rejected ? <span className="text-red-700" title={rejectsText(r.rejects)}>{r.rejected}</span> : "0") },
        { key: "awaiting", label: "Not inspected", className: "text-right", render: (r) => (r.awaiting ? <Badge tone="warn">{r.awaiting}</Badge> : "") },
        { key: "sand_ref", label: "Sand mix" },
        { key: "operator", label: "Operator" },
        { key: "curing_min", label: "Curing (min)", className: "text-right", render: (r) => r.curing_min ?? "—" },
      ]}
    />
  );
}

export function MoveTable({ rows, onRemove, showDate }: { rows: Move[]; onRemove?: (m: Move) => void; showDate?: boolean }) {
  return (
    <Table
      rows={rows}
      empty="No cores issued or scrapped."
      cols={[
        ...(showDate ? [{ key: "date", label: "Date" }] : []),
        { key: "kind", label: "", render: (r: Move) => (r.kind === "scrap" ? <Badge tone="bad">Scrapped</Badge> : <Badge tone="info">Issued</Badge>) },
        { key: "core_box", label: "Core box" },
        { key: "part_no", label: "Part" },
        { key: "qty", label: "Cores", className: "text-right" },
        { key: "mould_ref", label: "Moulds / pattern", render: (r: Move) => [r.mould_ref, r.pattern_code].filter(Boolean).join(" · ") || "—" },
        { key: "note", label: "Note" },
        { key: "by", label: "By" },
        ...(onRemove ? [{ key: "x", label: "", render: (r: Move) => <Button size="sm" tone="ghost" onClick={() => onRemove(r)}>✕</Button> }] : []),
      ]}
    />
  );
}

export function Today() {
  const { can } = useSession();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [d, setD] = useState<Day>();
  const [modal, setModal] = useState<"batch" | "issue" | "scrap" | null>(null);
  const load = useAction();
  const date = params.get("date") ?? "";
  const refresh = useCallback(() => load.run(async () => setD(await api<Day>("day.get", date ? { date } : {}))), [date]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);
  const setDate = (v: string) => setParams(v && v !== d?.today ? { date: v } : {});
  const saved = () => {
    setModal(null);
    void refresh();
  };
  const edit = can("cores.edit");
  const rate = d && d.stats.made ? Math.round((d.stats.rejected / d.stats.made) * 1000) / 10 : 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">{d && d.date === d.today ? "Today" : "Core shop day"}</h1>
        {d && (
          <>
            <Button size="sm" tone="ghost" onClick={() => setDate(addDays(d.date, -1))} aria-label="Previous day">←</Button>
            <Input type="date" value={d.date} onChange={(e) => e.target.value && setDate(e.target.value)} className="w-40" />
            <Button size="sm" tone="ghost" onClick={() => setDate(addDays(d.date, 1))} aria-label="Next day">→</Button>
            {d.date !== d.today && <Button size="sm" tone="outline" onClick={() => setDate("")}>Today</Button>}
          </>
        )}
        <span className="flex-1" />
        {edit && d && (
          <>
            <Button size="sm" tone="outline" onClick={() => setModal("issue")}>Issue cores</Button>
            <Button size="sm" onClick={() => setModal("batch")}>Record batch</Button>
          </>
        )}
      </div>
      <ErrorText>{load.error}</ErrorText>
      {!d ? (
        !load.error && <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <Stat label="Cores made" value={d.stats.made} />
            <Stat label="OK cores" value={d.stats.ok} tone="text-emerald-700" />
            <Stat label="Rejected" value={d.stats.rejected} tone={d.stats.rejected ? "text-red-700" : ""} hint={d.stats.made ? `${rate}% of cores made` : undefined} />
            <Stat label="Not yet inspected" value={d.stats.awaiting} tone={d.stats.awaiting ? "text-amber-700" : ""} />
            <Stat label="Issued to moulding" value={d.stats.issued} hint={d.stats.scrapped ? `${d.stats.scrapped} scrapped from stock` : undefined} />
          </div>
          <Card title="Core batches">
            <BatchTable rows={d.batches} onRow={(b) => nav(batchLink(b.batch_id))} />
          </Card>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="By part and core box">
              <Table
                rows={d.by_part.map((r) => ({ ...r, id: `${r.part_no}|${r.core_box}` }))}
                empty="Nothing made this day."
                cols={[
                  { key: "part_no", label: "Part", render: (r) => <span className="font-medium">{r.part_no}</span> },
                  { key: "core_box", label: "Core box" },
                  { key: "made", label: "Made", className: "text-right" },
                  { key: "ok", label: "OK", className: "text-right" },
                  { key: "rejected", label: "Rejected", className: "text-right" },
                ]}
              />
            </Card>
            <Card title="Rejections by reason">
              <Table rows={d.by_reason} rowKey="reason" empty="No rejected cores." cols={[{ key: "reason", label: "Reason" }, { key: "qty", label: "Cores", className: "text-right" }]} />
            </Card>
          </div>
          <Card title="Cores issued and scrapped">
            <MoveTable rows={d.moves} />
          </Card>
        </>
      )}
      {d && (
        <>
          <BatchForm open={modal === "batch"} onClose={() => setModal(null)} onSaved={saved} date={d.date} />
          <MoveForm open={modal === "issue"} onClose={() => setModal(null)} onSaved={saved} date={d.date} kind="issue" />
        </>
      )}
    </div>
  );
}
