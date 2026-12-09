import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Button, Card, ErrorText, Field, Input, Modal, Select, Table, Textarea, useAction } from "@/kit/ui";
import { dnBadge, Stat, useOptions, type Dn, type PartTotal, type QualityRow } from "./common";
import { DnHeaderForm } from "./DnHeaderForm";

type Overview = {
  today: string;
  qualityState: { connected: boolean; error: string | null };
  stats: { on_hand: number; ready: number; received_today: number; dispatched_today: number; dns_today: number; pending_adjustments: number; waiting_from_quality: number | null };
  waiting: QualityRow[];
  drafts: Dn[];
  parts: PartTotal[];
};

export function PartTable({ rows }: { rows: PartTotal[] }) {
  const nav = useNavigate();
  return (
    <Table
      rows={rows}
      rowKey="part_no"
      onRow={(r) => nav(`/stock?part=${encodeURIComponent(r.part_no)}`)}
      empty="No finished goods in stock."
      cols={[
        { key: "part_no", label: "Part", render: (r) => <span className="font-medium">{r.part_no}</span> },
        { key: "lots", label: "Lots", className: "text-right" },
        { key: "on_hand", label: "On hand", className: "text-right", render: (r) => r.on_hand.toLocaleString() },
        { key: "reserved", label: "Picked for dispatch", className: "text-right", render: (r) => r.reserved.toLocaleString() },
        { key: "available", label: "Ready to dispatch", className: "text-right", render: (r) => <span className="font-semibold">{r.available.toLocaleString()}</span> },
      ]}
    />
  );
}

export function Today() {
  const nav = useNavigate();
  const { can } = useSession();
  const [d, setD] = useState<Overview>();
  const [receiving, setReceiving] = useState<QualityRow | "typed" | null>(null);
  const [newDn, setNewDn] = useState(false);
  const load = useAction();
  const refresh = useCallback(() => load.run(async () => setD(await api<Overview>("overview"))), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">Today</h1>
        {d && <span className="text-sm text-muted-foreground">production day {d.today}</span>}
        <span className="flex-1" />
        {can("stock.edit") && <Button size="sm" tone="outline" onClick={() => setReceiving("typed")}>Receive FG</Button>}
        {can("dispatch.edit") && <Button size="sm" onClick={() => setNewDn(true)}>New dispatch note</Button>}
      </div>
      <ErrorText>{load.error}</ErrorText>
      {!d ? (
        !load.error && <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Ready to dispatch" value={d.stats.ready} tone="text-emerald-700" hint={`${d.stats.on_hand.toLocaleString()} pieces on hand`} />
            <Stat label="Dispatched today" value={d.stats.dispatched_today} hint={`${d.stats.dns_today} dispatch note(s)`} />
            <Stat label="Received into FG today" value={d.stats.received_today} />
            <Stat label="Accepted, not yet in FG" value={d.stats.waiting_from_quality ?? "not connected"} hint={d.stats.waiting_from_quality === null ? "Quality isn't connected" : "pieces released by Quality"} tone={d.stats.waiting_from_quality ? "text-amber-700" : ""} />
          </div>
          {d.stats.pending_adjustments > 0 && (
            <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">
              {d.stats.pending_adjustments} stock adjustment(s) waiting for approval. <button className="underline" onClick={() => nav("/adjustments")}>Open</button>
            </p>
          )}
          {d.qualityState.connected && (
            <Card title="Accepted by Quality, waiting to come into FG">
              {d.qualityState.error && <ErrorText>Quality couldn't be reached: {d.qualityState.error}</ErrorText>}
              <Table
                rows={d.waiting.map((r) => ({ ...r, id: r.inspection_id }))}
                empty="Nothing waiting."
                cols={[
                  { key: "inspection_id", label: "Inspection lot", render: (r) => <span className="font-medium">{r.inspection_id}</span> },
                  { key: "lot_id", label: "Casting lot" },
                  { key: "part_no", label: "Part", render: (r) => <span className="font-medium">{r.part_no}</span> },
                  { key: "accepted", label: "Accepted", className: "text-right" },
                  { key: "taken", label: "Already in FG", className: "text-right", render: (r) => Math.max(r.taken, r.own_received) },
                  { key: "receivable", label: "To receive", className: "text-right", render: (r) => <span className="font-semibold">{r.receivable}</span> },
                  ...(can("stock.edit") ? [{ key: "x", label: "", render: (r: QualityRow) => <Button size="sm" tone="outline" onClick={() => setReceiving(r)}>Receive</Button> }] : []),
                ]}
              />
            </Card>
          )}
          {can("dispatch.view") && (
            <Card title="Dispatch notes not dispatched yet">
              <Table
                rows={d.drafts}
                rowKey="dispatch_id"
                onRow={(r) => nav(`/dispatches/${r.dispatch_id}`)}
                empty="No drafts."
                cols={[
                  { key: "dispatch_id", label: "Dispatch note", render: (r) => <span className="font-medium">{r.dispatch_id}</span> },
                  { key: "date", label: "Started" },
                  { key: "customer_name", label: "Customer" },
                  { key: "parts", label: "Parts", render: (r) => <span className="text-xs">{r.lines.map((l) => `${l.part_no} × ${l.pieces}`).join(", ") || "—"}</span> },
                  { key: "pieces", label: "Pieces", className: "text-right" },
                  { key: "vehicle_no", label: "Vehicle" },
                  { key: "status", label: "", render: (r) => dnBadge(r.status) },
                ]}
              />
            </Card>
          )}
          <Card title="Finished goods by part">
            <PartTable rows={d.parts} />
          </Card>
        </>
      )}
      <ReceiveForm open={receiving !== null} from={receiving && receiving !== "typed" ? receiving : undefined} onClose={() => setReceiving(null)} onSaved={() => { setReceiving(null); void refresh(); }} />
      <DnHeaderForm open={newDn} onClose={() => setNewDn(false)} onSaved={(id) => { setNewDn(false); nav(`/dispatches/${id}`); }} />
    </div>
  );
}

/** Receive an FG lot from Quality's accepted pieces, or typed when Quality isn't connected. */
export function ReceiveForm({ open, from, onClose, onSaved }: { open: boolean; from?: QualityRow; onClose: () => void; onSaved: (id: string) => void }) {
  const { opts, error: optErr } = useOptions(open);
  const [quality, setQuality] = useState<{ connected: boolean; error: string | null; rows: QualityRow[] }>();
  const [v, setV] = useState({ inspection_id: "", part_no: "", casting_lot_id: "", pieces: "", location: "", bin: "", notes: "" });
  const save = useAction();
  useEffect(() => {
    if (!open) return;
    save.setError(undefined);
    setV({ inspection_id: from?.inspection_id ?? "", part_no: from?.part_no ?? "", casting_lot_id: from?.lot_id ?? "", pieces: from ? String(from.receivable) : "", location: "", bin: "", notes: "" });
    setQuality(undefined);
    void api<{ connected: boolean; error: string | null; rows: QualityRow[] }>("quality.list").then(setQuality, (e) => save.setError((e as Error).message));
  }, [open, from]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (opts && !v.location && opts.locations.length) setV((x) => ({ ...x, location: opts.locations[0] }));
  }, [opts]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const fromQ = quality?.connected;
  const rows = (quality?.rows ?? []).filter((r) => r.receivable > 0);
  const hit = rows.find((r) => r.inspection_id === v.inspection_id);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Receive finished goods"
      footer={
        <>
          <Button tone="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={save.busy || !quality || (fromQ && !hit) || (!fromQ && opts?.requireQualityLink)} onClick={() => void save.run(async () => { const r = await api<{ fg_lot_id: string }>("fg.receive", v); toast.success(`${r.fg_lot_id} received`); onSaved(r.fg_lot_id); })}>Receive</Button>
        </>
      }
    >
      <div className="space-y-3">
        <ErrorText>{optErr}</ErrorText>
        {!quality ? (
          <p className="text-sm text-muted-foreground">Checking Quality…</p>
        ) : fromQ ? (
          <>
            {quality.error && <ErrorText>Quality couldn't be reached: {quality.error}</ErrorText>}
            <Field label="Inspection lot (accepted by Quality)">
              <Select value={v.inspection_id} onChange={(e) => { const r = rows.find((x) => x.inspection_id === e.target.value); setV({ ...v, inspection_id: e.target.value, part_no: r?.part_no ?? "", casting_lot_id: r?.lot_id ?? "", pieces: r ? String(r.receivable) : "" }); }}>
                <option value="">Pick…</option>
                {rows.map((r) => <option key={r.inspection_id} value={r.inspection_id}>{r.inspection_id} · {r.part_no} · {r.receivable} to receive</option>)}
              </Select>
            </Field>
            {hit && <p className="text-xs text-muted-foreground">Accepted {hit.accepted}, already in FG {Math.max(hit.taken, hit.own_received)}: at most {hit.receivable} piece(s) can come in.</p>}
          </>
        ) : opts?.requireQualityLink ? (
          <ErrorText>Quality isn't connected, and Settings say FG lots must come from Quality's accepted pieces.</ErrorText>
        ) : (
          <>
            <p className="rounded-md bg-muted/60 px-3 py-2 text-xs text-muted-foreground">Quality isn't connected: type the part and the accepted pieces. Only receive pieces released by quality.</p>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Part"><Input value={v.part_no} onChange={set("part_no")} placeholder="PN-1001" /></Field>
              <Field label="Inspection lot (optional)"><Input value={v.inspection_id} onChange={set("inspection_id")} placeholder="IL-20261210-001" /></Field>
              <Field label="Casting lot (optional)"><Input value={v.casting_lot_id} onChange={set("casting_lot_id")} placeholder="CL-20261208-003" /></Field>
            </div>
          </>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Pieces received"><Input inputMode="numeric" value={v.pieces} onChange={set("pieces")} /></Field>
          <Field label="Location">
            <Select value={v.location} onChange={set("location")}>
              {(opts?.locations ?? []).map((l) => <option key={l}>{l}</option>)}
            </Select>
          </Field>
          <Field label="Bin (optional)"><Input value={v.bin} onChange={set("bin")} placeholder="R2-B4" /></Field>
          <Field label="Notes" className="sm:col-span-3"><Textarea value={v.notes} onChange={set("notes")} /></Field>
        </div>
        <ErrorText>{save.error}</ErrorText>
      </div>
    </Modal>
  );
}
