import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, Field, fmtDate, Input, Modal, Select, Table, useAction } from "@/kit/ui";
import { toCsv } from "@/lib/model";
import { adjBadge, dnBadge, download, placeText, useOptions, type Adjustment, type Lot, type PartTotal } from "./common";
import { PartTable, ReceiveForm } from "./Today";

export function LotTable({ rows }: { rows: Lot[] }) {
  const nav = useNavigate();
  return (
    <Table
      rows={rows}
      rowKey="fg_lot_id"
      onRow={(l) => nav(`/lots/${l.fg_lot_id}`)}
      empty="No lots."
      cols={[
        { key: "fg_lot_id", label: "FG lot", render: (l) => <span className="font-medium">{l.fg_lot_id}</span> },
        { key: "date", label: "Received" },
        { key: "part_no", label: "Part", render: (l) => <span className="font-medium">{l.part_no}</span> },
        { key: "inspection_id", label: "Inspection lot", render: (l) => <span>{l.inspection_id ?? "—"} {!l.from_quality && <Badge tone="warn">Typed</Badge>}</span> },
        { key: "place", label: "Location / bin", render: (l) => placeText(l) },
        { key: "received", label: "Received", className: "text-right" },
        { key: "on_hand", label: "On hand", className: "text-right", render: (l) => l.on_hand.toLocaleString() },
        { key: "reserved", label: "Picked", className: "text-right", render: (l) => (l.reserved ? l.reserved.toLocaleString() : "—") },
        { key: "available", label: "Ready", className: "text-right", render: (l) => <span className={l.available < 0 ? "font-semibold text-red-700" : "font-semibold"}>{l.available.toLocaleString()}</span> },
      ]}
    />
  );
}

export function Stock() {
  const { can } = useSession();
  const [params] = useSearchParams();
  const { opts } = useOptions(true);
  const [f, setF] = useState({ part: params.get("part") ?? "", location: "", show_empty: false });
  const [res, setRes] = useState<{ lots: Lot[]; parts: PartTotal[] }>();
  const [receiving, setReceiving] = useState(false);
  const load = useAction();
  const search = useCallback((q: typeof f) => load.run(async () => setRes(await api("stock.list", q))), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void search(f), []); // eslint-disable-line react-hooks/exhaustive-deps
  const exportCsv = () =>
    res &&
    download(
      "fg-stock.csv",
      toCsv(res.lots, [
        { key: "fg_lot_id", label: "FG lot" },
        { key: "date", label: "Received (production date)" },
        { key: "part_no", label: "Part" },
        { key: "inspection_id", label: "Inspection lot" },
        { key: "casting_lot_id", label: "Casting lot" },
        { key: "from_quality", label: "From Quality", value: (r) => (r.from_quality ? "yes" : "no (typed)") },
        { key: "location", label: "Location" },
        { key: "bin", label: "Bin" },
        { key: "received", label: "Pieces received" },
        { key: "adjusted", label: "Pieces adjusted" },
        { key: "dispatched", label: "Pieces dispatched" },
        { key: "on_hand", label: "Pieces on hand" },
        { key: "reserved", label: "Pieces picked for dispatch" },
        { key: "available", label: "Pieces ready to dispatch" },
      ]),
    );
  return (
    <div className="space-y-4">
      <Card title="Finished goods stock" actions={can("stock.edit") && <Button size="sm" onClick={() => setReceiving(true)}>Receive FG</Button>}>
        <div className="mb-3 flex flex-wrap items-end gap-2">
          <Field label="Part"><Input value={f.part} onChange={(e) => setF({ ...f, part: e.target.value })} placeholder="PN-1001" className="w-32" /></Field>
          <Field label="Location">
            <Select value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} className="w-44">
              <option value="">All</option>
              {(opts?.locations ?? []).map((l) => <option key={l}>{l}</option>)}
            </Select>
          </Field>
          <label className="flex h-9 items-center gap-2 text-sm"><input type="checkbox" checked={f.show_empty} onChange={(e) => setF({ ...f, show_empty: e.target.checked })} /> Show empty lots</label>
          <Button disabled={load.busy} onClick={() => void search(f)}>Show</Button>
          <span className="flex-1" />
          <Button tone="outline" disabled={!res?.lots.length} onClick={exportCsv}>Export CSV</Button>
        </div>
        <ErrorText>{load.error}</ErrorText>
        <LotTable rows={res?.lots ?? []} />
        <p className="mt-2 text-[11px] text-muted-foreground">On hand = received ± approved adjustments − dispatched. Ready = on hand − pieces picked on dispatch notes not dispatched yet.</p>
      </Card>
      {res && res.parts.length > 0 && (
        <Card title="By part">
          <PartTable rows={res.parts} />
        </Card>
      )}
      <ReceiveForm open={receiving} onClose={() => setReceiving(false)} onSaved={() => { setReceiving(false); void search(f); }} />
    </div>
  );
}

type LotDetailData = {
  lot: Lot & { cancel_note: string };
  adjustments: Adjustment[];
  picks: { dispatch_id: string; line_no: number; pieces: number; status: "draft" | "dispatched" | "cancelled"; date: string }[];
  events: { id: string; kind: string; note: string; by: string; at: string }[];
  fourEyes: boolean;
};

export function LotDetail() {
  const { lotId = "" } = useParams();
  const { can, me } = useSession();
  const { opts } = useOptions(true);
  const [d, setD] = useState<LotDetailData>();
  const [moving, setMoving] = useState<{ location: string; bin: string }>();
  const [adjusting, setAdjusting] = useState<{ delta: string; reason: string; note: string }>();
  const [cancelling, setCancelling] = useState(false);
  const [why, setWhy] = useState("");
  const load = useAction();
  const act = useAction();
  const refresh = useCallback(() => load.run(async () => setD(await api<LotDetailData>("lots.get", { fg_lot_id: lotId }))), [lotId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);
  if (!d) return load.error ? <ErrorText>{load.error}</ErrorText> : <p className="text-sm text-muted-foreground">Loading…</p>;
  const l = d.lot;
  const ok = l.status === "ok";
  const doit = (action: string, body: Record<string, unknown>, msg: string, after?: () => void) =>
    act.run(async () => {
      await api(action, body);
      toast.success(msg);
      after?.();
      await refresh();
    });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link to="/stock" className="text-sm text-muted-foreground hover:underline">← Stock</Link>
        <h1 className="text-xl font-semibold">{l.fg_lot_id}</h1>
        <span className="text-sm">{l.part_no}</span>
        {!ok && <Badge tone="bad">Receipt cancelled</Badge>}
        {!l.from_quality && <Badge tone="warn">Typed (not from Quality)</Badge>}
        <span className="flex-1" />
        {ok && can("stock.edit") && <Button size="sm" tone="outline" onClick={() => setMoving({ location: l.location, bin: l.bin })}>Move</Button>}
        {ok && can("stock.edit") && <Button size="sm" tone="outline" onClick={() => setAdjusting({ delta: "", reason: opts?.reasons[0] ?? "", note: "" })}>Adjust stock</Button>}
        {ok && can("stock.approve") && <Button size="sm" tone="ghost" onClick={() => setCancelling(true)}>Cancel receipt</Button>}
      </div>
      <ErrorText>{act.error}</ErrorText>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Lot">
          <dl className="space-y-3 text-sm">
            <div><dt className="text-xs text-muted-foreground">Received</dt><dd>{l.date} · {l.received} pieces · by {l.created_by}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Inspection lot / casting lot</dt><dd>{l.inspection_id ?? "—"} / {l.casting_lot_id ?? "—"}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Location / bin</dt><dd>{placeText(l)}</dd></div>
            {l.notes && <div><dt className="text-xs text-muted-foreground">Notes</dt><dd className="whitespace-pre-wrap">{l.notes}</dd></div>}
            {!ok && <div><dt className="text-xs text-muted-foreground">Cancelled</dt><dd>{l.cancel_note}</dd></div>}
          </dl>
        </Card>
        <Card title="Pieces" className="lg:col-span-2">
          <div className="grid grid-cols-3 gap-3 text-sm sm:grid-cols-6">
            {([["Received", l.received], ["Adjusted", l.adjusted], ["Dispatched", l.dispatched], ["On hand", l.on_hand], ["Picked", l.reserved], ["Ready", l.available]] as const).map(([k, n]) => (
              <div key={k} className="rounded-md border px-3 py-2"><p className="text-xs text-muted-foreground">{k}</p><p className="text-lg font-semibold">{k === "Adjusted" && n > 0 ? `+${n}` : n}</p></div>
            ))}
          </div>
        </Card>
      </div>
      <Card title="Stock adjustments">
        <AdjTable rows={d.adjustments} fourEyes={d.fourEyes} meUid={me?.uid} canApprove={can("stock.approve")} busy={act.busy} onDecide={(id, approve, note) => void doit(approve ? "adjust.approve" : "adjust.reject", { id, note }, approve ? "Approved" : "Rejected")} />
      </Card>
      <Card title="On dispatch notes">
        <Table
          rows={d.picks.map((p, i) => ({ ...p, id: String(i) }))}
          empty="Not picked on any dispatch note."
          cols={[
            { key: "dispatch_id", label: "Dispatch note", render: (p) => <Link className="font-medium hover:underline" to={`/dispatches/${p.dispatch_id}`}>{p.dispatch_id}</Link> },
            { key: "line_no", label: "Line" },
            { key: "date", label: "Date" },
            { key: "pieces", label: "Pieces", className: "text-right" },
            { key: "status", label: "Status", render: (p) => dnBadge(p.status) },
          ]}
        />
      </Card>
      {d.events.length > 0 && (
        <Card title="Moves">
          <Table rows={d.events} cols={[{ key: "at", label: "When", render: (e) => fmtDate(e.at) }, { key: "kind", label: "What" }, { key: "note", label: "Detail" }, { key: "by", label: "By" }]} />
        </Card>
      )}

      <Modal open={!!moving} title={`Move ${l.fg_lot_id}`} onClose={() => setMoving(undefined)} footer={<Button disabled={act.busy} onClick={() => void doit("fg.move", { fg_lot_id: l.fg_lot_id, ...moving }, "Moved", () => setMoving(undefined))}>Move</Button>}>
        {moving && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Location">
              <Select value={moving.location} onChange={(e) => setMoving({ ...moving, location: e.target.value })}>
                {[...new Set([...(opts?.locations ?? []), ...(moving.location ? [moving.location] : [])])].map((x) => <option key={x}>{x}</option>)}
              </Select>
            </Field>
            <Field label="Bin"><Input value={moving.bin} onChange={(e) => setMoving({ ...moving, bin: e.target.value })} /></Field>
            <div className="sm:col-span-2"><ErrorText>{act.error}</ErrorText></div>
          </div>
        )}
      </Modal>
      <Modal open={!!adjusting} title={`Adjust stock of ${l.fg_lot_id}`} onClose={() => setAdjusting(undefined)} footer={<Button disabled={act.busy} onClick={() => void doit("adjust.request", { fg_lot_id: l.fg_lot_id, ...adjusting }, "Sent for approval", () => setAdjusting(undefined))}>Ask for approval</Button>}>
        {adjusting && (
          <div className="space-y-3">
            <Field label="Pieces" hint={`+ for pieces found, − for pieces lost or damaged. ${l.available} ready now.`}><Input inputMode="numeric" value={adjusting.delta} onChange={(e) => setAdjusting({ ...adjusting, delta: e.target.value })} placeholder="-2" /></Field>
            <Field label="Reason">
              <Select value={adjusting.reason} onChange={(e) => setAdjusting({ ...adjusting, reason: e.target.value })}>
                {(opts?.reasons ?? []).map((x) => <option key={x}>{x}</option>)}
              </Select>
            </Field>
            <Field label="What was found"><Input value={adjusting.note} onChange={(e) => setAdjusting({ ...adjusting, note: e.target.value })} /></Field>
            <p className="text-xs text-muted-foreground">The stock changes only when a manager approves.</p>
            <ErrorText>{act.error}</ErrorText>
          </div>
        )}
      </Modal>
      <Modal open={cancelling} title={`Cancel receipt ${l.fg_lot_id}`} onClose={() => setCancelling(false)} footer={<Button tone="danger" disabled={act.busy || !why.trim()} onClick={() => void doit("fg.cancel", { fg_lot_id: l.fg_lot_id, note: why }, "Receipt cancelled", () => setCancelling(false))}>Cancel receipt</Button>}>
        <div className="space-y-3">
          <p className="text-sm">Only for a receipt made by mistake. The pieces go back to Quality's "to receive" list.</p>
          <Field label="Reason"><Input value={why} onChange={(e) => setWhy(e.target.value)} autoFocus /></Field>
          <ErrorText>{act.error}</ErrorText>
        </div>
      </Modal>
    </div>
  );
}

function AdjTable({ rows, fourEyes, meUid, canApprove, busy, onDecide, showLot }: { rows: Adjustment[]; fourEyes: boolean; meUid?: string; canApprove: boolean; busy: boolean; onDecide: (id: string, approve: boolean, note: string) => void; showLot?: boolean }) {
  const [rejecting, setRejecting] = useState<Adjustment>();
  const [why, setWhy] = useState("");
  return (
    <>
      <Table
        rows={rows}
        empty="No adjustments."
        cols={[
          ...(showLot ? [{ key: "fg_lot_id", label: "FG lot", render: (a: Adjustment) => <Link className="font-medium hover:underline" to={`/lots/${a.fg_lot_id}`}>{a.fg_lot_id}</Link> }, { key: "part_no", label: "Part" }] : []),
          { key: "delta", label: "Pieces", className: "text-right", render: (a) => <span className={a.delta < 0 ? "text-red-700" : "text-emerald-700"}>{a.delta > 0 ? `+${a.delta}` : a.delta}</span> },
          { key: "reason", label: "Reason", render: (a) => <span>{a.reason}<span className="block text-xs text-muted-foreground">{a.note}</span></span> },
          { key: "requested_by", label: "Asked by", render: (a) => `${a.requested_by}, ${fmtDate(a.requested_at)}` },
          { key: "status", label: "Status", render: (a) => <span>{adjBadge(a.status)}{a.decided_by && <span className="block text-xs text-muted-foreground">{a.decided_by}{a.decision_note ? ` — ${a.decision_note}` : ""}</span>}</span> },
          {
            key: "x",
            label: "",
            render: (a) =>
              a.status === "pending" && canApprove ? (
                <span className="flex gap-1">
                  <Button size="sm" tone="outline" disabled={busy} onClick={() => setRejecting(a)}>Reject</Button>
                  <Button size="sm" disabled={busy || (fourEyes && a.requested_by_uid === meUid)} title={fourEyes && a.requested_by_uid === meUid ? "Someone else must approve an adjustment you asked for." : undefined} onClick={() => onDecide(a.id, true, "")}>Approve</Button>
                </span>
              ) : null,
          },
        ]}
      />
      <Modal open={!!rejecting} title="Reject adjustment" onClose={() => setRejecting(undefined)} footer={<Button tone="danger" disabled={!why.trim()} onClick={() => { onDecide(rejecting!.id, false, why); setRejecting(undefined); setWhy(""); }}>Reject</Button>}>
        <Field label="Reason"><Input value={why} onChange={(e) => setWhy(e.target.value)} autoFocus /></Field>
      </Modal>
    </>
  );
}

export function Adjustments() {
  const { can, me } = useSession();
  const [status, setStatus] = useState("pending");
  const [d, setD] = useState<{ adjustments: Adjustment[]; fourEyes: boolean }>();
  const load = useAction();
  const act = useAction();
  const refresh = useCallback(() => load.run(async () => setD(await api("adjust.list", { status }))), [status]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);
  return (
    <Card
      title="Stock adjustments"
      actions={
        <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-40">
          <option value="pending">Waiting</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
        </Select>
      }
    >
      <ErrorText>{load.error || act.error}</ErrorText>
      <AdjTable
        rows={d?.adjustments ?? []}
        fourEyes={!!d?.fourEyes}
        meUid={me?.uid}
        canApprove={can("stock.approve")}
        busy={act.busy}
        showLot
        onDecide={(id, approve, note) => void act.run(async () => { await api(approve ? "adjust.approve" : "adjust.reject", { id, note }); toast.success(approve ? "Approved" : "Rejected"); await refresh(); })}
      />
    </Card>
  );
}
