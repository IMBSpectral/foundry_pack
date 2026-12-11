import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, Field, Input, Modal, Select, Table, Textarea, useAction } from "@/kit/ui";
import { addDays, isoToLocal, toCsv } from "@/lib/model";
import { download, fmtLocal, fmtMin, nowLocal, RangeBar, sparesText, SparesEditor, typeLabel, useOptions, usePlant, type Asset, type Breakdown, type Rel } from "./common";

/** "action" is the name of the API call itself, so the action taken travels as action_taken. */
const wire = <T extends { action: string }>({ action, ...rest }: T) => ({ ...rest, action_taken: action });

type SpareIn = { item: string; qty: string; uom: string };
const sparesIn = (b?: Breakdown): SpareIn[] => (b?.spares ?? []).map((s) => ({ item: s.item, qty: String(s.qty), uom: s.uom }));

/** Report a breakdown (open) or correct one. Leaving the end empty keeps it open and puts the asset down. */
export function BreakdownForm({ open, onClose, onSaved, assetId, bd }: { open: boolean; onClose: () => void; onSaved: () => void; assetId?: string; bd?: Breakdown }) {
  const { tz } = usePlant();
  const { opts, error: optErr } = useOptions(open);
  const [v, setV] = useState({ asset_id: "", start: "", end: "", cause: "", description: "", action: "" });
  const [spares, setSpares] = useState<SpareIn[]>([]);
  const save = useAction();
  useEffect(() => {
    if (!open) return;
    save.setError(undefined);
    setV(
      bd
        ? { asset_id: bd.asset_id, start: isoToLocal(bd.start_at, tz), end: isoToLocal(bd.end_at, tz), cause: bd.cause, description: bd.description, action: bd.action }
        : { asset_id: assetId ?? "", start: nowLocal(tz), end: "", cause: "", description: "", action: "" },
    );
    setSpares(sparesIn(bd));
  }, [open, bd]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={bd ? `Correct ${bd.bd_id}` : "Report a breakdown"}
      footer={
        <>
          <Button tone="outline" onClick={onClose}>Cancel</Button>
          <Button
            disabled={save.busy}
            onClick={() =>
              void save.run(async () => {
                if (bd) {
                  await api("bd.update", { bd_id: bd.bd_id, ...wire(v), spares });
                  toast.success(`${bd.bd_id} saved`);
                } else {
                  const r = await api<{ bd_id: string }>("bd.open", { ...wire(v), spares });
                  toast.success(v.end ? `${r.bd_id} recorded` : `${r.bd_id} open: the asset is marked down`);
                }
                onSaved();
              })
            }
          >
            {bd ? "Save" : v.end ? "Record breakdown" : "Report breakdown"}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Asset" className="sm:col-span-2">
          <Select value={v.asset_id} disabled={!!bd} onChange={set("asset_id")}>
            <option value="">Pick…</option>
            {(opts?.assets ?? []).filter((a) => a.status !== "retired" || a.asset_id === v.asset_id).map((a) => (
              <option key={a.asset_id} value={a.asset_id}>{a.asset_id} · {a.name} ({typeLabel(a.type)}, {a.location})</option>
            ))}
          </Select>
        </Field>
        <Field label="Started (plant time)"><Input type="datetime-local" value={v.start} onChange={set("start")} /></Field>
        <Field label="Ended" hint={bd ? (bd.status === "open" ? "Close it with “Close breakdown”." : undefined) : "Leave empty while the asset is still down."}>
          <Input type="datetime-local" value={v.end} disabled={bd?.status === "open"} onChange={set("end")} />
        </Field>
        <Field label="Cause">
          <Select value={v.cause} onChange={set("cause")}>
            <option value="">Pick…</option>
            {[...new Set([...(opts?.causes ?? []), ...(v.cause ? [v.cause] : [])])].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
        </Field>
        <Field label="What happened" className="sm:col-span-2"><Textarea value={v.description} onChange={set("description")} /></Field>
        <Field label="Action taken" className="sm:col-span-2"><Textarea value={v.action} onChange={set("action")} /></Field>
        <Field label="Spares used" className="sm:col-span-2"><SparesEditor value={spares} onChange={setSpares} /></Field>
      </div>
      <ErrorText>{optErr || save.error}</ErrorText>
    </Modal>
  );
}

/** Close an open breakdown: end time, action taken, spares used. The asset goes back to running. */
export function CloseForm({ bd, onClose, onSaved }: { bd?: Breakdown; onClose: () => void; onSaved: () => void }) {
  const { tz } = usePlant();
  const { opts } = useOptions(!!bd);
  const [v, setV] = useState({ end: "", action: "", cause: "" });
  const [spares, setSpares] = useState<SpareIn[]>([]);
  const save = useAction();
  useEffect(() => {
    if (!bd) return;
    save.setError(undefined);
    setV({ end: nowLocal(tz), action: bd.action, cause: bd.cause });
    setSpares(sparesIn(bd));
  }, [bd]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Modal
      open={!!bd}
      onClose={onClose}
      wide
      title={`Close ${bd?.bd_id ?? ""}`}
      footer={
        <>
          <Button tone="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={save.busy} onClick={() => void save.run(async () => { const r = await api<{ minutes: number }>("bd.close", { bd_id: bd!.bd_id, ...wire(v), spares }); toast.success(`${bd!.bd_id} closed: ${fmtMin(r.minutes)} down`); onSaved(); })}>
            Close breakdown
          </Button>
        </>
      }
    >
      {bd && (
        <div className="grid gap-3 sm:grid-cols-2">
          <p className="text-sm sm:col-span-2">
            {bd.asset_id} · {bd.asset_name} · down since {fmtLocal(bd.start_at, tz)} ({fmtMin(bd.minutes)})
            <span className="block text-xs text-muted-foreground">{bd.description}</span>
          </p>
          <Field label="Ended (plant time)"><Input type="datetime-local" value={v.end} onChange={(e) => setV({ ...v, end: e.target.value })} /></Field>
          <Field label="Cause">
            <Select value={v.cause} onChange={(e) => setV({ ...v, cause: e.target.value })}>
              {[...new Set([...(opts?.causes ?? []), v.cause])].filter(Boolean).map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          </Field>
          <Field label="Action taken" className="sm:col-span-2"><Textarea value={v.action} onChange={(e) => setV({ ...v, action: e.target.value })} /></Field>
          <Field label="Spares used" className="sm:col-span-2"><SparesEditor value={spares} onChange={setSpares} /></Field>
          <div className="sm:col-span-2"><ErrorText>{save.error}</ErrorText></div>
        </div>
      )}
    </Modal>
  );
}

export function BreakdownTable({ rows, onRow, tz, showAsset = true }: { rows: Breakdown[]; onRow?: (b: Breakdown) => void; tz: number; showAsset?: boolean }) {
  return (
    <Table
      rows={rows}
      rowKey="bd_id"
      onRow={onRow}
      empty="No breakdowns."
      cols={[
        { key: "bd_id", label: "Breakdown", render: (b) => <span className="font-medium">{b.bd_id}</span> },
        ...(showAsset ? [{ key: "asset_id", label: "Asset", render: (b: Breakdown) => <Link className="hover:underline" to={`/assets/${encodeURIComponent(b.asset_id)}`} onClick={(e) => e.stopPropagation()}>{b.asset_id} · {b.asset_name}</Link> }] : []),
        { key: "start_at", label: "Start", render: (b) => fmtLocal(b.start_at, tz) },
        { key: "end_at", label: "End", render: (b) => (b.end_at ? fmtLocal(b.end_at, tz) : <Badge tone="bad">Still down</Badge>) },
        { key: "minutes", label: "Downtime", className: "text-right", render: (b) => fmtMin(b.minutes) },
        { key: "cause", label: "Cause" },
        { key: "description", label: "What happened / action", render: (b) => <span className="text-xs">{b.description}{b.action && <span className="block text-muted-foreground">→ {b.action}</span>}</span> },
        { key: "spares", label: "Spares", render: (b) => <span className="text-xs">{sparesText(b.spares)}</span> },
      ]}
    />
  );
}

type ListRes = { from: string; to: string; rows: Breakdown[]; causes: string[] };
type RelRes = { from: string; to: string; rows: (Rel & Asset)[] };
export function Breakdowns() {
  const { can } = useSession();
  const { tz } = usePlant();
  const [f, setF] = useState({ from: "", to: "", asset: "", cause: "", status: "" });
  const [res, setRes] = useState<ListRes>();
  const [rel, setRel] = useState<RelRes>();
  const [modal, setModal] = useState<"new" | null>(null);
  const [closing, setClosing] = useState<Breakdown>();
  const [editing, setEditing] = useState<Breakdown>();
  const load = useAction();
  const search = useCallback(
    (x: typeof f) =>
      load.run(async () => {
        const [r, q] = await Promise.all([api<ListRes>("bd.list", x), api<RelRes>("reliability", { from: x.from, to: x.to })]);
        setRes(r);
        setRel(q);
        setF((y) => ({ ...y, from: r.from, to: r.to }));
      }),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );
  useEffect(() => {
    void load.run(async () => {
      const today = (await api<ListRes>("bd.list", {})).to;
      await search({ from: addDays(today, -29), to: today, asset: "", cause: "", status: "" });
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const refresh = () => void search(f);
  const total = res?.rows.reduce((s, r) => s + r.minutes, 0) ?? 0;
  const exportCsv = () =>
    res &&
    download(
      `breakdowns-${res.from}-to-${res.to}.csv`,
      toCsv(res.rows, [
        { key: "bd_id", label: "Breakdown" },
        { key: "date", label: "Production date" },
        { key: "asset_id", label: "Asset" },
        { key: "asset_name", label: "Asset name" },
        { key: "start_at", label: "Start (plant time)", value: (r) => fmtLocal(r.start_at, tz) },
        { key: "end_at", label: "End (plant time)", value: (r) => fmtLocal(r.end_at, tz) },
        { key: "minutes", label: "Downtime minutes (open: so far)" },
        { key: "status", label: "Status" },
        { key: "cause", label: "Cause" },
        { key: "description", label: "What happened" },
        { key: "action", label: "Action taken" },
        { key: "spares", label: "Spares used", value: (r) => sparesText(r.spares) },
        { key: "reported_by", label: "Reported by" },
        { key: "closed_by", label: "Closed by" },
      ]),
    );
  const exportRel = () =>
    rel &&
    download(
      `reliability-${rel.from}-to-${rel.to}.csv`,
      toCsv(rel.rows, [
        { key: "asset_id", label: "Asset" },
        { key: "name", label: "Name" },
        { key: "type", label: "Type", value: (r) => typeLabel(r.type) },
        { key: "breakdowns", label: "Breakdowns" },
        { key: "downtime_min", label: "Downtime minutes" },
        { key: "mttr_min", label: "MTTR minutes" },
        { key: "mtbf_hours", label: "MTBF hours" },
        { key: "availability_pct", label: "Availability %" },
      ]),
    );
  return (
    <div className="space-y-4">
      <Card title="Breakdowns" actions={can("maint.edit") && <Button size="sm" onClick={() => setModal("new")}>Report breakdown</Button>}>
        <RangeBar from={f.from} to={f.to} onChange={(from, to) => setF({ ...f, from, to })} onShow={refresh} busy={load.busy}>
          <Field label="Asset"><Input value={f.asset} onChange={(e) => setF({ ...f, asset: e.target.value })} placeholder="AS-0001" className="w-28" /></Field>
          <Field label="Cause">
            <Select value={f.cause} onChange={(e) => setF({ ...f, cause: e.target.value })} className="w-40">
              <option value="">All</option>
              {(res?.causes ?? []).map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          </Field>
          <Field label="Status">
            <Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} className="w-32">
              <option value="">All</option>
              <option value="open">Open</option>
              <option value="closed">Closed</option>
            </Select>
          </Field>
          <span className="flex-1" />
          <Button tone="outline" disabled={!res?.rows.length} onClick={exportCsv}>Export CSV</Button>
        </RangeBar>
        <ErrorText>{load.error}</ErrorText>
        {res && <p className="mb-2 text-xs text-muted-foreground">{res.rows.length} breakdown(s) started {res.from} to {res.to} · {fmtMin(total)} downtime. Click an open one to close it, a closed one to correct it.</p>}
        <BreakdownTable
          rows={res?.rows ?? []}
          tz={tz}
          onRow={(b) => {
            if (b.status === "open" && can("maint.edit")) setClosing(b);
            else if (b.status === "closed" && can("maint.approve")) setEditing(b);
          }}
        />
      </Card>
      <Card title="Reliability per asset" actions={<Button size="sm" tone="outline" disabled={!rel?.rows.length} onClick={exportRel}>Export CSV</Button>}>
        <p className="mb-2 text-xs text-muted-foreground">
          Over the same range, counted on calendar time (24 h a day). MTTR = downtime ÷ breakdowns. MTBF = (period − downtime) ÷ breakdowns. Availability = (period − downtime) ÷ period.
        </p>
        <Table
          rows={rel?.rows ?? []}
          rowKey="asset_id"
          empty="No assets."
          cols={[
            { key: "asset_id", label: "Asset", render: (r) => <Link className="font-medium hover:underline" to={`/assets/${encodeURIComponent(r.asset_id)}`}>{r.asset_id} · {r.name}</Link> },
            { key: "type", label: "Type", render: (r) => typeLabel(r.type) },
            { key: "breakdowns", label: "Breakdowns", className: "text-right" },
            { key: "downtime_min", label: "Downtime", className: "text-right", render: (r) => fmtMin(r.downtime_min) },
            { key: "mttr_min", label: "MTTR", className: "text-right", render: (r) => fmtMin(r.mttr_min === null ? null : Math.round(r.mttr_min)) },
            { key: "mtbf_hours", label: "MTBF", className: "text-right", render: (r) => (r.mtbf_hours === null ? "no breakdowns" : `${r.mtbf_hours.toLocaleString()} h`) },
            { key: "availability_pct", label: "Availability", className: "text-right", render: (r) => `${r.availability_pct}%` },
          ]}
        />
      </Card>
      <BreakdownForm open={modal === "new"} onClose={() => setModal(null)} onSaved={() => { setModal(null); refresh(); }} />
      <BreakdownForm open={!!editing} bd={editing} onClose={() => setEditing(undefined)} onSaved={() => { setEditing(undefined); refresh(); }} />
      <CloseForm bd={closing} onClose={() => setClosing(undefined)} onSaved={() => { setClosing(undefined); refresh(); }} />
    </div>
  );
}
