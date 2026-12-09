import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, Field, fmtDate, Input, Modal, Search, Select, Table, Textarea, useAction } from "@/kit/ui";
import { ASSET_TYPES, CRITICALITY, toCsv } from "@/lib/model";
import { BreakdownForm, BreakdownTable, CloseForm } from "./Breakdowns";
import { assetBadge, critBadge, download, fmtMin, Stat, typeLabel, useOptions, usePlant, type Asset, type Breakdown, type Plan, type Rel, type WorkOrder } from "./common";
import { PlanForm, PlanTable, WoCreateForm, WoModal, WoTable } from "./WorkOrders";

type AssetIn = { asset_id?: string; name: string; type: string; location: string; make: string; model: string; serial: string; install_date: string; criticality: string; notes: string };
const blank = (): AssetIn => ({ name: "", type: "", location: "", make: "", model: "", serial: "", install_date: "", criticality: "medium", notes: "" });

export function AssetForm({ value, onClose, onSaved }: { value?: AssetIn; onClose: () => void; onSaved: (id: string) => void }) {
  const { opts } = useOptions(!!value);
  const [v, setV] = useState<AssetIn>(blank());
  const save = useAction();
  useEffect(() => {
    if (value) {
      setV(value);
      save.setError(undefined);
    }
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof AssetIn) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  return (
    <Modal
      open={!!value}
      onClose={onClose}
      wide
      title={v.asset_id ? `Edit ${v.asset_id}` : "Add asset"}
      footer={
        <>
          <Button tone="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={save.busy} onClick={() => void save.run(async () => { const r = await api<{ asset_id: string }>("assets.save", v); toast.success(`${r.asset_id} saved`); onSaved(r.asset_id); })}>Save</Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name" className="sm:col-span-2"><Input value={v.name} onChange={set("name")} placeholder="Induction furnace 1" /></Field>
        <Field label="Type">
          <Select value={v.type} onChange={set("type")}>
            <option value="">Pick…</option>
            {ASSET_TYPES.map((t) => (
              <option key={t} value={t}>{typeLabel(t)}</option>
            ))}
          </Select>
        </Field>
        <Field label="Location">
          <Select value={v.location} onChange={set("location")}>
            <option value="">Pick…</option>
            {[...new Set([...(opts?.locations ?? []), ...(v.location ? [v.location] : [])])].map((l) => (
              <option key={l}>{l}</option>
            ))}
          </Select>
        </Field>
        <Field label="Make"><Input value={v.make} onChange={set("make")} /></Field>
        <Field label="Model"><Input value={v.model} onChange={set("model")} /></Field>
        <Field label="Serial number"><Input value={v.serial} onChange={set("serial")} /></Field>
        <Field label="Installed on"><Input type="date" value={v.install_date} onChange={set("install_date")} /></Field>
        <Field label="Criticality" hint="High: a breakdown stops production.">
          <Select value={v.criticality} onChange={set("criticality")}>
            {CRITICALITY.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </Select>
        </Field>
        <Field label="Notes" className="sm:col-span-2"><Textarea value={v.notes} onChange={set("notes")} /></Field>
      </div>
      <ErrorText>{save.error}</ErrorText>
    </Modal>
  );
}

type Row = Asset & { plans: number; wo_open: number; wo_overdue: number };
export function Assets() {
  const { can } = useSession();
  const nav = useNavigate();
  const [rows, setRows] = useState<Row[]>([]);
  const [s, setS] = useState("");
  const [type, setType] = useState("");
  const [status, setStatus] = useState("");
  const [edit, setEdit] = useState<AssetIn>();
  const load = useAction();
  const refresh = useCallback(() => load.run(async () => setRows((await api<{ rows: Row[] }>("assets.list")).rows)), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);
  const n = s.trim().toUpperCase();
  const list = rows.filter((a) => (!type || a.type === type) && (status ? a.status === status : a.status !== "retired") && (!n || `${a.asset_id} ${a.name} ${a.location} ${a.make} ${a.model}`.toUpperCase().includes(n)));
  const exportCsv = () =>
    download(
      "asset-register.csv",
      toCsv(list, [
        { key: "asset_id", label: "Asset" },
        { key: "name", label: "Name" },
        { key: "type", label: "Type", value: (r) => typeLabel(r.type) },
        { key: "location", label: "Location" },
        { key: "make", label: "Make" },
        { key: "model", label: "Model" },
        { key: "serial", label: "Serial" },
        { key: "install_date", label: "Installed" },
        { key: "criticality", label: "Criticality" },
        { key: "status", label: "Status" },
        { key: "running_hours", label: "Running hours" },
        { key: "plans", label: "Maintenance plans" },
        { key: "wo_open", label: "Open work orders" },
      ]),
    );
  return (
    <Card
      title="Asset register"
      actions={
        <>
          <Button size="sm" tone="outline" disabled={!list.length} onClick={exportCsv}>Export CSV</Button>
          {can("maint.approve") && <Button size="sm" onClick={() => setEdit(blank())}>Add asset</Button>}
        </>
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Search value={s} onChange={setS} placeholder="Search assets" />
        <Select value={type} onChange={(e) => setType(e.target.value)} className="w-40">
          <option value="">All types</option>
          {ASSET_TYPES.map((t) => (
            <option key={t} value={t}>{typeLabel(t)}</option>
          ))}
        </Select>
        <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-44">
          <option value="">In use (not retired)</option>
          <option value="running">Running</option>
          <option value="down">Down</option>
          <option value="maintenance">Under maintenance</option>
          <option value="retired">Retired</option>
        </Select>
      </div>
      <ErrorText>{load.error}</ErrorText>
      <Table
        rows={list}
        rowKey="asset_id"
        onRow={(a) => nav(`/assets/${encodeURIComponent(a.asset_id)}`)}
        empty={rows.length ? "No assets match." : "No assets yet."}
        cols={[
          { key: "asset_id", label: "Asset", render: (a) => <span className="font-medium">{a.asset_id}</span> },
          { key: "name", label: "Name" },
          { key: "type", label: "Type", render: (a) => typeLabel(a.type) },
          { key: "location", label: "Location" },
          { key: "criticality", label: "Criticality", render: (a) => critBadge(a.criticality) },
          { key: "running_hours", label: "Running hours", className: "text-right", render: (a) => (a.running_hours === null ? "—" : a.running_hours.toLocaleString()) },
          { key: "wo", label: "Work orders", render: (a) => (a.wo_open ? <span>{a.wo_open} open {a.wo_overdue > 0 && <Badge tone="bad">{a.wo_overdue} overdue</Badge>}</span> : "—") },
          { key: "status", label: "Status", render: (a) => assetBadge(a.status) },
        ]}
      />
      <AssetForm value={edit} onClose={() => setEdit(undefined)} onSaved={(id) => { setEdit(undefined); nav(`/assets/${encodeURIComponent(id)}`); }} />
    </Card>
  );
}

type Detail = {
  asset: Asset;
  breakdowns: Breakdown[];
  plans: Plan[];
  work_orders: WorkOrder[];
  hours: { date: string; hours: number; note: string; by: string; at: string }[];
  reliability: Rel & { from: string; to: string };
};
export function AssetDetail() {
  const { id = "" } = useParams();
  const { can } = useSession();
  const { tz } = usePlant();
  const [d, setD] = useState<Detail>();
  const [modal, setModal] = useState<"edit" | "hours" | "status" | "bd" | "plan" | "wo" | null>(null);
  const [plan, setPlan] = useState<Plan>();
  const [wo, setWo] = useState<WorkOrder>();
  const [closing, setClosing] = useState<Breakdown>();
  const [v, setV] = useState({ hours: "", note: "", status: "running" });
  const load = useAction();
  const act = useAction();
  const refresh = useCallback(() => load.run(async () => setD(await api<Detail>("assets.get", { asset_id: id }))), [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);
  if (!d) return <ErrorText>{load.error}</ErrorText>;
  const a = d.asset;
  const done = () => {
    setModal(null);
    setPlan(undefined);
    setWo(undefined);
    setClosing(undefined);
    void refresh();
  };
  const r = d.reliability;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Link to="/assets" className="text-sm text-muted-foreground hover:underline">Assets</Link>
        <span className="text-muted-foreground">/</span>
        <h1 className="text-xl font-semibold">{a.asset_id}</h1>
        <span className="text-sm">{a.name}</span>
        {assetBadge(a.status)}
        <span className="flex-1" />
        {can("maint.edit") && a.status !== "retired" && (
          <>
            <Button size="sm" tone="outline" onClick={() => { setV({ ...v, hours: a.running_hours === null ? "" : String(a.running_hours), note: "" }); act.setError(undefined); setModal("hours"); }}>Running hours</Button>
            <Button size="sm" tone="outline" onClick={() => setModal("wo")}>Work order</Button>
            <Button size="sm" tone="danger" onClick={() => setModal("bd")}>Report breakdown</Button>
          </>
        )}
        {can("maint.approve") && (
          <>
            <Button size="sm" tone="ghost" onClick={() => { setV({ ...v, status: a.status === "down" ? "retired" : a.status, note: "" }); act.setError(undefined); setModal("status"); }}>Change status</Button>
            <Button size="sm" tone="ghost" onClick={() => setModal("edit")}>Edit</Button>
          </>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Breakdowns (90 days)" value={r.breakdowns} />
        <Stat label="Downtime (90 days)" value={fmtMin(r.downtime_min)} />
        <Stat label="MTTR" value={r.mttr_min === null ? "—" : fmtMin(Math.round(r.mttr_min))} hint="downtime ÷ breakdowns" />
        <Stat label="MTBF" value={r.mtbf_hours === null ? "—" : `${r.mtbf_hours} h`} hint="calendar hours" />
        <Stat label="Availability" value={`${r.availability_pct}%`} hint={`${r.from} to ${r.to}`} />
      </div>
      <Card title="Details">
        <dl className="grid gap-3 text-sm sm:grid-cols-4">
          <div><dt className="text-xs text-muted-foreground">Type</dt><dd>{typeLabel(a.type)}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Location</dt><dd>{a.location}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Make / model</dt><dd>{[a.make, a.model].filter(Boolean).join(" / ") || "—"}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Serial</dt><dd>{a.serial || "—"}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Installed</dt><dd>{a.install_date || "—"}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Criticality</dt><dd>{critBadge(a.criticality)}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Running hours</dt><dd>{a.running_hours === null ? "—" : `${a.running_hours.toLocaleString()} h (${a.hours_date})`}</dd></div>
          {a.notes && <div className="sm:col-span-4"><dt className="text-xs text-muted-foreground">Notes</dt><dd className="whitespace-pre-wrap">{a.notes}</dd></div>}
        </dl>
      </Card>
      <Card title="Breakdowns (latest 200)">
        <BreakdownTable rows={d.breakdowns} tz={tz} showAsset={false} onRow={can("maint.edit") ? (b) => b.status === "open" && setClosing(b) : undefined} />
      </Card>
      <Card title="Maintenance plans" actions={can("maint.approve") && a.status !== "retired" && <Button size="sm" onClick={() => { setPlan(undefined); setModal("plan"); }}>New plan</Button>}>
        <PlanTable rows={d.plans} showAsset={false} onRow={can("maint.approve") ? (p) => { setPlan(p); setModal("plan"); } : undefined} />
      </Card>
      <Card title="Work orders (latest 200)">
        <WoTable rows={d.work_orders} showAsset={false} onRow={(w) => setWo({ ...w, running_hours: a.running_hours })} />
      </Card>
      {d.hours.length > 0 && (
        <Card title="Running-hours readings">
          <Table
            rows={d.hours}
            rowKey="at"
            cols={[
              { key: "date", label: "Production date" },
              { key: "hours", label: "Hours", className: "text-right", render: (h) => h.hours.toLocaleString() },
              { key: "note", label: "Note" },
              { key: "by", label: "By" },
              { key: "at", label: "Entered", render: (h) => fmtDate(h.at) },
            ]}
          />
        </Card>
      )}

      <AssetForm value={modal === "edit" ? a : undefined} onClose={() => setModal(null)} onSaved={done} />
      <BreakdownForm open={modal === "bd"} assetId={a.asset_id} onClose={() => setModal(null)} onSaved={done} />
      <CloseForm bd={closing} onClose={() => setClosing(undefined)} onSaved={done} />
      <PlanForm open={modal === "plan"} assetId={a.asset_id} plan={plan} onClose={() => setModal(null)} onSaved={done} />
      <WoCreateForm open={modal === "wo"} assetId={a.asset_id} onClose={() => setModal(null)} onSaved={done} />
      <WoModal wo={wo} onClose={() => setWo(undefined)} onSaved={done} />
      <Modal
        open={modal === "hours"}
        onClose={() => setModal(null)}
        title="Running-hours reading"
        footer={
          <>
            <Button tone="outline" onClick={() => setModal(null)}>Cancel</Button>
            <Button disabled={act.busy} onClick={() => void act.run(async () => { const res = await api<{ made: string[] }>("assets.hours", { asset_id: a.asset_id, hours: v.hours, note: v.note }); toast.success(res.made.length ? `Saved; ${res.made.join(", ")} is now due` : "Saved"); done(); })}>Save</Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Hour meter now" hint={a.running_hours !== null ? `Last: ${a.running_hours} h on ${a.hours_date}` : undefined}><Input inputMode="decimal" value={v.hours} onChange={(e) => setV({ ...v, hours: e.target.value })} /></Field>
          <Field label="Note" hint="Needed if the reading is lower than the last one (meter replaced)."><Input value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} /></Field>
          <ErrorText>{act.error}</ErrorText>
        </div>
      </Modal>
      <Modal
        open={modal === "status"}
        onClose={() => setModal(null)}
        title="Change status"
        footer={
          <>
            <Button tone="outline" onClick={() => setModal(null)}>Cancel</Button>
            <Button disabled={act.busy} onClick={() => void act.run(async () => { await api("assets.status", { asset_id: a.asset_id, status: v.status, note: v.note }); toast.success("Status changed"); done(); })}>Save</Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Status" hint="An asset goes down by reporting a breakdown, and back up by closing it.">
            <Select value={v.status} onChange={(e) => setV({ ...v, status: e.target.value })}>
              <option value="running">Running</option>
              <option value="maintenance">Under maintenance</option>
              <option value="retired">Retired</option>
            </Select>
          </Field>
          <Field label="Reason"><Textarea value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} /></Field>
          <ErrorText>{act.error}</ErrorText>
        </div>
      </Modal>
    </div>
  );
}
