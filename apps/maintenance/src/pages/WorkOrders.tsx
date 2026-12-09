import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, Field, fmtDate, Input, Modal, Select, Table, Textarea, useAction } from "@/kit/ui";
import { toCsv } from "@/lib/model";
import { download, dueText, useOptions, woBadge, type Plan, type WorkOrder } from "./common";

// ---- maintenance plan ----
export function PlanForm({ open, onClose, onSaved, assetId, plan }: { open: boolean; onClose: () => void; onSaved: () => void; assetId?: string; plan?: Plan }) {
  const { opts, error: optErr } = useOptions(open);
  const [v, setV] = useState({ asset_id: "", title: "", interval_kind: "days", interval_value: "", checklist: "", start_date: "", start_hours: "", active: true });
  const save = useAction();
  useEffect(() => {
    if (!open) return;
    save.setError(undefined);
    setV(
      plan
        ? { asset_id: plan.asset_id, title: plan.title, interval_kind: plan.interval_kind, interval_value: String(plan.interval_value), checklist: plan.checklist.join("\n"), start_date: plan.start_date, start_hours: plan.start_hours === null ? "" : String(plan.start_hours), active: plan.active }
        : { asset_id: assetId ?? "", title: "", interval_kind: "days", interval_value: "", checklist: "", start_date: opts?.today ?? "", start_hours: "", active: true },
    );
  }, [open, plan]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (open && !plan && opts && !v.start_date) setV((x) => ({ ...x, start_date: opts.today }));
  }, [opts]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const asset = opts?.assets.find((a) => a.asset_id === v.asset_id);
  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={plan ? "Edit maintenance plan" : "New maintenance plan"}
      footer={
        <>
          <Button tone="outline" onClick={onClose}>Cancel</Button>
          <Button
            disabled={save.busy}
            onClick={() =>
              void save.run(async () => {
                const r = await api<{ made: string[] }>("plans.save", { id: plan?.id, ...v, checklist: v.checklist.split("\n") });
                toast.success(r.made.length ? `Plan saved; ${r.made.join(", ")} made because it's due` : "Plan saved");
                onSaved();
              })
            }
          >
            Save plan
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Asset" className="sm:col-span-2">
          <Select value={v.asset_id} disabled={!!plan || !!assetId} onChange={set("asset_id")}>
            <option value="">Pick…</option>
            {(opts?.assets ?? []).filter((a) => a.status !== "retired").map((a) => (
              <option key={a.asset_id} value={a.asset_id}>{a.asset_id} · {a.name}</option>
            ))}
          </Select>
        </Field>
        <Field label="Maintenance" className="sm:col-span-2"><Input value={v.title} onChange={set("title")} placeholder="Monthly lining and coil check" /></Field>
        <Field label="Repeat">
          <Select value={v.interval_kind} onChange={set("interval_kind")}>
            <option value="days">Every N days</option>
            <option value="hours">Every N running hours</option>
          </Select>
        </Field>
        <Field label={v.interval_kind === "days" ? "Every (days)" : "Every (running hours)"}><Input inputMode="numeric" value={v.interval_value} onChange={set("interval_value")} /></Field>
        {v.interval_kind === "days" ? (
          <Field label="Count from" hint="When it was last done (or today)."><Input type="date" value={v.start_date} onChange={set("start_date")} /></Field>
        ) : (
          <Field label="Count from (running hours)" hint={asset?.running_hours !== null && asset?.running_hours !== undefined ? `Asset now at ${asset.running_hours} h.` : "No running-hours reading for this asset yet."}>
            <Input inputMode="decimal" value={v.start_hours} onChange={set("start_hours")} />
          </Field>
        )}
        <Field label="Checklist" hint="One item per line." className="sm:col-span-2"><Textarea value={v.checklist} onChange={set("checklist")} className="min-h-[120px]" placeholder={"Check refractory lining\nCheck coil cooling water flow\nClean busbars"} /></Field>
        {plan && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.active} onChange={(e) => setV({ ...v, active: e.target.checked })} /> Active</label>}
      </div>
      <ErrorText>{optErr || save.error}</ErrorText>
    </Modal>
  );
}

// ---- a corrective work order ----
export function WoCreateForm({ open, onClose, onSaved, assetId, bdId }: { open: boolean; onClose: () => void; onSaved: () => void; assetId?: string; bdId?: string }) {
  const { opts, error: optErr } = useOptions(open);
  const [v, setV] = useState({ asset_id: "", title: "", checklist: "", due_date: "", bd_id: "" });
  const save = useAction();
  useEffect(() => {
    if (!open) return;
    save.setError(undefined);
    setV({ asset_id: assetId ?? "", title: "", checklist: "", due_date: "", bd_id: bdId ?? "" });
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New work order"
      footer={
        <>
          <Button tone="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={save.busy} onClick={() => void save.run(async () => { const r = await api<{ wo_id: string }>("wo.create", { ...v, checklist: v.checklist.split("\n") }); toast.success(`${r.wo_id} made`); onSaved(); })}>
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Field label="Asset">
          <Select value={v.asset_id} disabled={!!assetId} onChange={set("asset_id")}>
            <option value="">Pick…</option>
            {(opts?.assets ?? []).filter((a) => a.status !== "retired").map((a) => (
              <option key={a.asset_id} value={a.asset_id}>{a.asset_id} · {a.name}</option>
            ))}
          </Select>
        </Field>
        <Field label="What needs doing"><Input value={v.title} onChange={set("title")} /></Field>
        <Field label="Steps" hint="One per line."><Textarea value={v.checklist} onChange={set("checklist")} /></Field>
        <Field label="Due date"><Input type="date" value={v.due_date} onChange={set("due_date")} /></Field>
        <Field label="For breakdown (optional)"><Input value={v.bd_id} onChange={set("bd_id")} placeholder="BD-2026-0001" /></Field>
      </div>
      <ErrorText>{optErr || save.error}</ErrorText>
    </Modal>
  );
}

/** One work order: start it, complete it with its checklist, or cancel it. */
export function WoModal({ wo, onClose, onSaved }: { wo?: WorkOrder; onClose: () => void; onSaved: () => void }) {
  const { can } = useSession();
  const [items, setItems] = useState<{ done: boolean; note: string }[]>([]);
  const [v, setV] = useState({ findings: "", minutes_spent: "", hours_at_done: "", done_date: "", note: "" });
  const [cancelling, setCancelling] = useState(false);
  const act = useAction();
  useEffect(() => {
    if (!wo) return;
    act.setError(undefined);
    setCancelling(false);
    setItems(wo.checklist.map((c) => ({ done: c.done, note: c.note })));
    setV({ findings: wo.findings, minutes_spent: wo.minutes_spent === null ? "" : String(wo.minutes_spent), hours_at_done: wo.running_hours === null || wo.running_hours === undefined ? "" : String(wo.running_hours), done_date: "", note: "" });
  }, [wo]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!wo) return null;
  const live = wo.status === "open" || wo.status === "in_progress";
  const edit = live && can("maint.edit");
  const run = (action: string, body: Record<string, unknown>, msg: string) =>
    void act.run(async () => {
      await api(action, { wo_id: wo.wo_id, ...body });
      toast.success(msg);
      onSaved();
    });
  return (
    <Modal
      open
      onClose={onClose}
      wide
      title={`${wo.wo_id} · ${wo.title}`}
      footer={
        <>
          {live && can("maint.approve") && !cancelling && <Button tone="ghost" className="mr-auto" onClick={() => setCancelling(true)}>Cancel work order</Button>}
          <Button tone="outline" onClick={onClose}>Close</Button>
          {cancelling && <Button tone="danger" disabled={act.busy} onClick={() => run("wo.cancel", { note: v.note }, `${wo.wo_id} cancelled`)}>Cancel it</Button>}
          {edit && !cancelling && wo.status === "open" && <Button tone="outline" disabled={act.busy} onClick={() => run("wo.start", {}, `${wo.wo_id} started`)}>Start work</Button>}
          {edit && !cancelling && <Button disabled={act.busy} onClick={() => run("wo.complete", { ...v, checklist: items }, `${wo.wo_id} done`)}>Complete</Button>}
        </>
      }
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {woBadge(wo)}
          <Badge tone={wo.kind === "preventive" ? "info" : "muted"}>{wo.kind === "preventive" ? "Preventive" : "Corrective"}</Badge>
          <Link className="hover:underline" to={`/assets/${encodeURIComponent(wo.asset_id)}`}>{wo.asset_id} · {wo.asset_name}</Link>
          <span className="text-muted-foreground">Due {dueText(wo)}</span>
          {wo.bd_id && <span className="text-muted-foreground">for {wo.bd_id}</span>}
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="w-10 px-2 py-1.5">Done</th>
              <th className="px-2 py-1.5">Item</th>
              <th className="px-2 py-1.5">Note (why not done, readings…)</th>
            </tr>
          </thead>
          <tbody>
            {wo.checklist.map((c, i) => (
              <tr key={i} className="border-b last:border-0">
                <td className="px-2 py-1"><input type="checkbox" disabled={!edit} checked={items[i]?.done ?? false} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, done: e.target.checked } : x)))} /></td>
                <td className="px-2 py-1">{c.item}</td>
                <td className="px-2 py-1">{edit ? <Input className="h-8" value={items[i]?.note ?? ""} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, note: e.target.value } : x)))} /> : c.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {cancelling ? (
          <Field label="Why cancel"><Textarea value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} /></Field>
        ) : edit ? (
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Done on" hint="Empty: today."><Input type="date" value={v.done_date} onChange={(e) => setV({ ...v, done_date: e.target.value })} /></Field>
            <Field label="Time spent (minutes)"><Input inputMode="numeric" value={v.minutes_spent} onChange={(e) => setV({ ...v, minutes_spent: e.target.value })} /></Field>
            <Field label="Running hours when done" hint={wo.due_hours !== null ? "Needed: the plan counts running hours." : "Optional."}><Input inputMode="decimal" value={v.hours_at_done} onChange={(e) => setV({ ...v, hours_at_done: e.target.value })} /></Field>
            <Field label="Findings" className="sm:col-span-3"><Textarea value={v.findings} onChange={(e) => setV({ ...v, findings: e.target.value })} /></Field>
          </div>
        ) : (
          <dl className="grid gap-2 text-sm sm:grid-cols-3">
            {wo.completed_at && <div><dt className="text-xs text-muted-foreground">{wo.status === "cancelled" ? "Cancelled" : "Completed"}</dt><dd>{fmtDate(wo.completed_at)} · {wo.completed_by}</dd></div>}
            {wo.minutes_spent !== null && <div><dt className="text-xs text-muted-foreground">Time spent</dt><dd>{wo.minutes_spent} min</dd></div>}
            {wo.hours_at_done !== null && <div><dt className="text-xs text-muted-foreground">Running hours</dt><dd>{wo.hours_at_done}</dd></div>}
            {wo.findings && <div className="sm:col-span-3"><dt className="text-xs text-muted-foreground">Findings</dt><dd className="whitespace-pre-wrap">{wo.findings}</dd></div>}
            {wo.cancel_note && <div className="sm:col-span-3"><dt className="text-xs text-muted-foreground">Why cancelled</dt><dd>{wo.cancel_note}</dd></div>}
          </dl>
        )}
        <ErrorText>{act.error}</ErrorText>
      </div>
    </Modal>
  );
}

export function WoTable({ rows, onRow, showAsset = true }: { rows: WorkOrder[]; onRow?: (w: WorkOrder) => void; showAsset?: boolean }) {
  return (
    <Table
      rows={rows}
      rowKey="wo_id"
      onRow={onRow}
      empty="No work orders."
      cols={[
        { key: "wo_id", label: "Work order", render: (w) => <span className="font-medium">{w.wo_id}</span> },
        ...(showAsset ? [{ key: "asset_id", label: "Asset", render: (w: WorkOrder) => `${w.asset_id} · ${w.asset_name}` }] : []),
        { key: "title", label: "Work", render: (w) => <span>{w.title} <span className="text-xs text-muted-foreground">{w.kind === "preventive" ? "(preventive)" : "(corrective)"}</span></span> },
        { key: "due", label: "Due", render: (w) => dueText(w) },
        { key: "checklist", label: "Checklist", render: (w) => `${w.checklist.filter((c) => c.done).length}/${w.checklist.length}` },
        { key: "status", label: "Status", render: (w) => woBadge(w) },
      ]}
    />
  );
}

export function PlanTable({ rows, onRow, showAsset = true }: { rows: Plan[]; onRow?: (p: Plan) => void; showAsset?: boolean }) {
  return (
    <Table
      rows={rows}
      onRow={onRow}
      empty="No maintenance plans."
      cols={[
        ...(showAsset ? [{ key: "asset_id", label: "Asset", render: (p: Plan) => `${p.asset_id} · ${p.asset_name ?? ""}` }] : []),
        { key: "title", label: "Maintenance", render: (p) => <span className="font-medium">{p.title}</span> },
        { key: "interval", label: "Every", render: (p) => `${p.interval_value.toLocaleString()} ${p.interval_kind === "days" ? "days" : "running hours"}` },
        { key: "last", label: "Last done", render: (p) => (p.interval_kind === "days" ? p.last_done_date ?? "—" : p.last_done_hours !== null ? `${p.last_done_hours} h` : "—") },
        { key: "next", label: "Next due", render: (p) => dueText(p) + (p.interval_kind === "hours" && p.running_hours !== null && p.running_hours !== undefined ? ` (now ${p.running_hours} h)` : "") },
        { key: "checklist", label: "Items", className: "text-right", render: (p) => p.checklist.length },
        { key: "open_wo", label: "Open work order", render: (p) => p.open_wo ?? "" },
        { key: "active", label: "", render: (p) => (!p.active ? <Badge>Inactive</Badge> : null) },
      ]}
    />
  );
}

export function WorkOrders() {
  const { can } = useSession();
  const [status, setStatus] = useState("");
  const [range, setRange] = useState({ from: "", to: "" });
  const [rows, setRows] = useState<WorkOrder[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [wo, setWo] = useState<WorkOrder>();
  const [plan, setPlan] = useState<Plan>();
  const [modal, setModal] = useState<"wo" | "plan" | null>(null);
  const load = useAction();
  const gen = useAction();
  const refresh = useCallback(
    () =>
      load.run(async () => {
        const [a, b] = await Promise.all([api<{ rows: WorkOrder[] }>("wo.list", { status, ...range }), api<{ rows: Plan[] }>("plans.list")]);
        setRows(a.rows);
        setPlans(b.rows);
      }),
    [status, range], // eslint-disable-line react-hooks/exhaustive-deps
  );
  useEffect(() => void refresh(), [refresh]);
  const closed = status === "done" || status === "cancelled";
  const exportCsv = () =>
    download(
      "work-orders.csv",
      toCsv(rows, [
        { key: "wo_id", label: "Work order" },
        { key: "date", label: "Made on" },
        { key: "asset_id", label: "Asset" },
        { key: "asset_name", label: "Asset name" },
        { key: "kind", label: "Kind" },
        { key: "title", label: "Work" },
        { key: "due", label: "Due", value: (r) => dueText(r) },
        { key: "status", label: "Status" },
        { key: "overdue", label: "Overdue", value: (r) => (r.overdue ? "yes" : "") },
        { key: "done", label: "Checklist done", value: (r) => `${r.checklist.filter((c) => c.done).length}/${r.checklist.length}` },
        { key: "minutes_spent", label: "Minutes spent" },
        { key: "completed_by", label: "Completed by" },
        { key: "findings", label: "Findings" },
      ]),
    );
  return (
    <div className="space-y-4">
      <Card
        title="Work orders"
        actions={
          <>
            {can("maint.edit") && (
              <Button size="sm" tone="ghost" disabled={gen.busy} onClick={() => void gen.run(async () => { const r = await api<{ made: string[] }>("wo.generate"); toast.success(r.made.length ? `Made ${r.made.join(", ")}` : "Nothing new is due"); await refresh(); })}>
                Check for due maintenance
              </Button>
            )}
            <Button size="sm" tone="outline" disabled={!rows.length} onClick={exportCsv}>Export CSV</Button>
            {can("maint.edit") && <Button size="sm" onClick={() => setModal("wo")}>New work order</Button>}
          </>
        }
      >
        <div className="mb-3 flex flex-wrap items-end gap-2">
          <Field label="Show">
            <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-44">
              <option value="">Open and in progress</option>
              <option value="open">Open</option>
              <option value="in_progress">In progress</option>
              <option value="done">Done</option>
              <option value="cancelled">Cancelled</option>
            </Select>
          </Field>
          {closed && (
            <>
              <Field label="From"><Input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} className="w-40" /></Field>
              <Field label="To"><Input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} className="w-40" /></Field>
            </>
          )}
        </div>
        <ErrorText>{load.error || gen.error}</ErrorText>
        <WoTable rows={rows} onRow={setWo} />
      </Card>
      <Card title="Preventive maintenance plans" actions={can("maint.approve") && <Button size="sm" onClick={() => { setPlan(undefined); setModal("plan"); }}>New plan</Button>}>
        <p className="mb-2 text-xs text-muted-foreground">A work order is made automatically when a plan comes due (a few days or running hours early, see Settings).</p>
        <PlanTable rows={plans} onRow={can("maint.approve") ? (p) => { setPlan(p); setModal("plan"); } : undefined} />
      </Card>
      <WoModal wo={wo} onClose={() => setWo(undefined)} onSaved={() => { setWo(undefined); void refresh(); }} />
      <WoCreateForm open={modal === "wo"} onClose={() => setModal(null)} onSaved={() => { setModal(null); void refresh(); }} />
      <PlanForm open={modal === "plan"} plan={plan} onClose={() => setModal(null)} onSaved={() => { setModal(null); void refresh(); }} />
    </div>
  );
}
