import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, Field, fmtDate, Modal, Table, Textarea, useAction } from "@/kit/ui";
import { STAGE_LABEL, toCsv, type StageRecord } from "@/lib/model";
import { dash, download, stageName, SyncBar } from "./common";
import type { LotDetail as Data } from "./types";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2 border-b py-1.5 text-sm last:border-0">
      <span className="w-36 shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0 flex-1">{children}</span>
    </div>
  );
}

export function LotDetail() {
  const { lotId = "" } = useParams();
  const { can } = useSession();
  const [d, setD] = useState<Data>();
  const [modal, setModal] = useState<"watch" | "unwatch" | "note" | null>(null);
  const [text, setText] = useState("");
  const load = useAction();
  const act = useAction();
  const refresh = useCallback(() => load.run(async () => setD(await api<Data>("lots.get", { lot_id: lotId }))), [lotId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);
  const open = (m: "watch" | "unwatch" | "note") => {
    setText(m === "watch" ? d?.watch?.note ?? "" : "");
    act.setError(undefined);
    setModal(m);
  };
  const run = (action: string, body: Record<string, unknown>, msg: string) =>
    act.run(async () => {
      await api(action, body);
      toast.success(msg);
      setModal(null);
      await refresh();
    });
  const g = d?.genealogy;
  const edit = can("wip.edit");
  const exportCsv = () => {
    if (!g) return;
    download(
      `genealogy-${g.lot_id}.csv`,
      toCsv(g.records, [
        { key: "stage", label: "Stage", value: (r: StageRecord) => STAGE_LABEL[r.stage] },
        { key: "ref", label: "Record" },
        { key: "date", label: "Date" },
        { key: "pieces_in", label: "Pieces in" },
        { key: "pieces_out", label: "Pieces out", value: (r: StageRecord) => (r.pieces_out === null ? "in progress" : r.pieces_out) },
        { key: "rejected", label: "Rejected" },
        { key: "estimate", label: "Estimate", value: (r: StageRecord) => (r.estimate ? "estimate: moulds x cavities" : "") },
        { key: "status", label: "Status" },
        { key: "note", label: "Note" },
        { key: "flags", label: "Problems", value: (r: StageRecord) => r.flags.join("; ") },
      ]),
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Link to="/lots" className="text-sm text-muted-foreground hover:underline">Lots</Link>
        <span className="text-muted-foreground">/</span>
        <h1 className="text-xl font-semibold">{g?.lot_id ?? lotId}</h1>
        {d?.watch && <Badge tone="info">On watch</Badge>}
        {g && g.flags.length > 0 && <Badge tone="bad">{g.flags.length} problem(s)</Badge>}
        <span className="flex-1" />
        {d && <SyncBar lastSynced={d.lastSynced} onDone={() => void refresh()} />}
        {d && edit && (d.watch ? <Button size="sm" tone="outline" onClick={() => open("unwatch")}>Take off watch</Button> : <Button size="sm" onClick={() => open("watch")}>Put on watch</Button>)}
      </div>
      <ErrorText>{load.error}</ErrorText>
      {d && !d.known && <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">No source in the copy mentions this lot. It may be older than the copy, or a source isn't connected. Notes and watch still work.</p>}
      {d?.watch && (
        <p className="rounded-md bg-sky-50 px-3 py-2 text-sm text-sky-900">
          On watch since {fmtDate(d.watch.at)} by {d.watch.by}: {d.watch.note}
          {edit && <button className="ml-2 underline" onClick={() => open("watch")}>change</button>}
          <span className="block text-xs text-sky-800">This is a note in this app only; it doesn't stop other apps from moving the lot.</span>
        </p>
      )}
      {g && (
        <>
          <div className="grid gap-4 lg:grid-cols-3">
            <Card title="Lot">
              <Row label="Part">{dash(g.part_no)}</Row>
              <Row label="Lot date">{dash(g.date)}</Row>
              <Row label="Heat">{g.heat_no ? <Link className="hover:underline" to={`/lots?q=${encodeURIComponent(g.heat_no)}`}>{g.heat_no}</Link> : "—"}</Row>
              <Row label="Pour record">{g.pour_id ? <Link className="hover:underline" to={`/lots?q=${encodeURIComponent(g.pour_id)}`}>{g.pour_id}</Link> : "—"}</Row>
              <Row label="Pattern">{dash(g.pattern_code)}</Row>
              <Row label="Pair group">{g.pair_group_id ? <Link className="hover:underline" to={`/lots?q=${encodeURIComponent(g.pour_id)}`}>{g.pair_group_id}</Link> : "—"}</Row>
              <Row label="In Recovery">{g.found ? "yes" : <Badge tone="warn">not found</Badge>}</Row>
            </Card>
            <Card title="Where the pieces are" className="lg:col-span-2">
              <Table
                rows={g.totals}
                rowKey="stage"
                empty="No stage has recorded this lot yet."
                cols={[
                  { key: "stage", label: "Stage", render: (r) => <span className="font-medium">{STAGE_LABEL[r.stage]}</span> },
                  { key: "pieces_in", label: "In", className: "text-right" },
                  { key: "pieces_out", label: "Out", className: "text-right" },
                  { key: "in_process", label: "Being worked on", className: "text-right", render: (r) => r.in_process || "" },
                  { key: "taken_by_next", label: "Taken by next", className: "text-right", render: (r) => (r.stage === "fg" ? "" : r.taken_by_next) },
                  { key: "waiting", label: "Waiting", className: "text-right", render: (r) => (r.waiting ? <Badge tone="warn">{r.waiting}</Badge> : r.stage === "fg" ? "" : "0") },
                ]}
              />
              <p className="mt-2 text-xs text-muted-foreground">
                In WIP: {g.wip.toLocaleString()} piece(s){g.wip_stage ? ` (latest at ${stageName(g.wip_stage).toLowerCase()})` : ""} · FG on hand {g.fg_on_hand} · reserved {g.fg_reserved} · ready {g.fg_available} · approved adjustments {g.fg_adjusted === null ? "unknown" : g.fg_adjusted > 0 ? "+" + g.fg_adjusted : g.fg_adjusted} · dispatched {g.dispatched}{!g.fg_accounting_complete ? " (confirmed only; refresh needed)" : ""}
              </p>
            </Card>
          </div>

          {g.flags.length > 0 && (
            <Card title="What doesn't add up">
              <ul className="list-disc space-y-1 pl-5 text-sm text-red-800">{g.flags.map((f) => <li key={f}>{f}</li>)}</ul>
            </Card>
          )}

          <Card title="Genealogy" actions={<Button size="sm" tone="outline" onClick={exportCsv}>Export CSV</Button>}>
            <Table
              rows={g.records.map((r, i) => ({ ...r, id: `${i}` }))}
              cols={[
                { key: "stage", label: "Stage", render: (r) => <span className="font-medium">{STAGE_LABEL[r.stage]}</span> },
                { key: "ref", label: "Record" },
                { key: "date", label: "Date", render: (r) => dash(r.date) },
                { key: "pieces_in", label: "Pieces in", className: "text-right", render: (r) => dash(r.pieces_in) },
                { key: "pieces_out", label: "Pieces out", className: "text-right", render: (r) => (r.pieces_out === null ? <Badge tone="info">in progress</Badge> : r.estimate ? <span title="estimate: moulds × cavities">≈ {r.pieces_out.toLocaleString()} <Badge>estimate</Badge></span> : r.pieces_out.toLocaleString()) },
                { key: "rejected", label: "Rejected", className: "text-right", render: (r) => dash(r.rejected) },
                { key: "note", label: "Note", render: (r) => <span className="text-xs">{[r.status, r.note].filter(Boolean).join(" · ")}</span> },
                { key: "flags", label: "", render: (r) => (r.flags.length ? <Badge tone="bad">{r.flags.join("; ")}</Badge> : null) },
              ]}
            />
            <p className="mt-2 text-[11px] text-muted-foreground">The pour's figure is an estimate (moulds poured × cavities), not counted pieces. Recovery's "in" is recovered + rejected at shakeout.</p>
          </Card>

          {d.partDispatches.length > 0 && (
            <Card title={`Dispatches of ${g.part_no} (not tied to a lot)`}>
              <p className="mb-2 text-xs text-muted-foreground">These dispatches don't say which FG lot they came from, so they can't be pinned to this lot.</p>
              <Table
                rows={d.partDispatches}
                rowKey="dispatch_id"
                cols={[
                  { key: "dispatch_id", label: "Dispatch", render: (r) => <Link className="hover:underline" to={`/lots?q=${encodeURIComponent(r.dispatch_id)}`}>{r.dispatch_id}</Link> },
                  { key: "date", label: "Date" },
                  { key: "pieces", label: "Pieces", className: "text-right" },
                  { key: "customer_id", label: "Customer", render: (r) => dash(r.customer_id) },
                  { key: "invoice_no", label: "Invoice", render: (r) => dash(r.invoice_no) },
                ]}
              />
            </Card>
          )}

          <Card title="Notes" actions={edit ? <Button size="sm" tone="outline" onClick={() => open("note")}>Add note</Button> : undefined}>
            <Table
              rows={d.notes}
              empty="No notes."
              cols={[
                { key: "at", label: "When", render: (r) => fmtDate(r.at) },
                { key: "by", label: "By" },
                { key: "note", label: "Note", render: (r) => <span className="whitespace-pre-wrap">{r.note}</span> },
                ...(edit
                  ? [{ key: "x", label: "", render: (r: { id: string }) => <Button size="sm" tone="ghost" disabled={act.busy} onClick={() => { if (confirm("Remove this note?")) void run("notes.remove", { id: r.id }, "Note removed"); }}>✕</Button> }]
                  : []),
              ]}
            />
            {d.watchHistory.filter((w) => !w.active).length > 0 && (
              <div className="mt-3 text-xs text-muted-foreground">
                <p className="font-medium">Earlier watches</p>
                {d.watchHistory.filter((w) => !w.active).map((w) => (
                  <p key={w.id}>{w.at.slice(0, 10)} {w.by}: {w.note} · taken off {w.cleared_at?.slice(0, 10)} by {w.cleared_by}{w.clear_note ? `: ${w.clear_note}` : ""}</p>
                ))}
              </div>
            )}
          </Card>
        </>
      )}

      <Modal
        open={!!modal}
        onClose={() => setModal(null)}
        title={modal === "watch" ? `Put ${lotId} on watch` : modal === "unwatch" ? `Take ${lotId} off watch` : `Note on ${lotId}`}
        footer={
          <>
            <Button tone="ghost" onClick={() => setModal(null)}>Cancel</Button>
            <Button
              disabled={act.busy}
              onClick={() =>
                void (modal === "watch"
                  ? run("watch.set", { lot_id: lotId, note: text }, "On watch")
                  : modal === "unwatch"
                    ? run("watch.clear", { lot_id: lotId, note: text }, "Taken off watch")
                    : run("notes.add", { lot_id: lotId, note: text }, "Note added"))
              }
            >
              Save
            </Button>
          </>
        }
      >
        <Field label={modal === "watch" ? "Why is it on watch?" : modal === "unwatch" ? "Why is it off watch? (optional)" : "Note"}>
          <Textarea value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        {modal === "watch" && <p className="mt-2 text-xs text-muted-foreground">Only a mark in this app. It doesn't block the lot anywhere else.</p>}
        <ErrorText>{act.error}</ErrorText>
      </Modal>
    </div>
  );
}
