import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, Field, fmtDate, Input, Modal, Table, useAction } from "@/kit/ui";
import { FIELD_LABELS, ROUTE_OPS, type PartData } from "@/lib/model";
import { PartForm } from "./PartForm";
import { statusBadge } from "./Parts";

type Part = PartData & { part_no: string; status: string; rev: string; pending_rev: string; approved_at: string | null };
type Rev = { id: string; rev: string; status: string; note: string; changed: (keyof PartData)[]; snapshot: PartData | null; created_by: string; created_by_name: string; created_at: string; decided_by_name: string; decided_at: string | null; decision_note: string };
type Drawing = { id: string; drawing_no: string; rev: string; title: string; url: string; status: string; added_by: string; added_at: string };
type Cust = { id: string; customer_code: string; customer_name: string; customer_part_no: string; customer_drawing_no: string; notes: string };
type Detail = { part: Part; material: { code: string; family: string; standard: string } | null; revisions: Rev[]; drawings: Drawing[]; customers: Cust[]; fourEyes: boolean };

const opLabel = (k: string) => ROUTE_OPS.find((o) => o.key === k)?.label ?? k;
const REV_TONE: Record<string, "good" | "warn" | "bad" | "muted" | "info"> = { approved: "good", draft: "warn", rejected: "bad", superseded: "muted" };

function show(d: PartData, f: keyof PartData, unit: string) {
  const v = d[f];
  if (f === "route") return d.route.map((s) => opLabel(s.op) + (s.outsourced ? " (outsourced)" : "")).join(" → ") || "—";
  if (f === "quality") return d.quality.length ? `${d.quality.length} check(s)` : "—";
  if (f === "net_wt" || f === "gross_wt" || f === "target_wt") return v === null ? "—" : `${v} ${unit}`;
  return (v as string) || "—";
}

export function PartDetail() {
  const { partNo = "" } = useParams();
  const { can, me, settings } = useSession();
  const unit = settings.weight_unit || "kg";
  const [d, setD] = useState<Detail>();
  const [editing, setEditing] = useState(false);
  const [ask, setAsk] = useState<{ action: "parts.reject" | "parts.obsolete"; title: string }>();
  const [why, setWhy] = useState("");
  const [drawing, setDrawing] = useState<Partial<Drawing>>();
  const [cust, setCust] = useState<Partial<Cust>>();
  const load = useAction();
  const act = useAction();
  const refresh = useCallback(() => load.run(async () => setD(await api<Detail>("parts.get", { part_no: partNo }))), [partNo]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);

  if (!d) return load.error ? <ErrorText>{load.error}</ErrorText> : <p className="text-sm text-muted-foreground">Loading…</p>;
  const p = d.part;
  const draft = d.revisions.find((r) => r.status === "draft");
  const approved = p.status === "approved";
  const doit = (action: string, body: Record<string, unknown>, msg: string) =>
    act.run(async () => {
      await api(action, { part_no: p.part_no, ...body });
      toast.success(msg);
      await refresh();
    });
  const ownDraft = draft && draft.created_by === me?.uid;
  const canApprove = can("parts.approve") && draft && !(d.fourEyes && ownDraft);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link to="/" className="text-sm text-muted-foreground hover:underline">← Parts</Link>
        <h1 className="text-xl font-semibold">{p.part_no}</h1>
        {statusBadge(p.status)}
        {p.rev && <Badge tone="info">Rev {p.rev}</Badge>}
        <span className="flex-1" />
        {can("parts.edit") && p.status !== "obsolete" && (
          <Button size="sm" onClick={() => setEditing(true)}>{draft ? "Edit draft" : approved ? "Propose a change" : "Edit"}</Button>
        )}
        {can("parts.approve") && p.status !== "obsolete" && (
          <Button size="sm" tone="outline" onClick={() => setAsk({ action: "parts.obsolete", title: `Make ${p.part_no} obsolete` })}>Make obsolete</Button>
        )}
        {can("parts.approve") && p.status === "obsolete" && (
          <Button size="sm" tone="outline" disabled={act.busy} onClick={() => void doit("parts.reinstate", {}, "Reinstated")}>Reinstate</Button>
        )}
      </div>
      <ErrorText>{act.error}</ErrorText>

      {draft && (
        <Card
          title={<span>Revision {draft.rev} waiting for approval <span className="font-normal text-muted-foreground">· by {draft.created_by_name}, {fmtDate(draft.created_at)}</span></span>}
          className="border-amber-300"
          actions={
            <div className="flex gap-2">
              {(ownDraft || can("parts.approve")) && <Button size="sm" tone="ghost" disabled={act.busy} onClick={() => confirm("Discard this draft?") && void doit("parts.discard", {}, "Draft discarded")}>Discard</Button>}
              {can("parts.approve") && <Button size="sm" tone="outline" disabled={act.busy} onClick={() => setAsk({ action: "parts.reject", title: `Reject revision ${draft.rev}` })}>Reject</Button>}
              {can("parts.approve") && <Button size="sm" disabled={act.busy || !canApprove} title={canApprove ? undefined : "Someone else must approve a change you made."} onClick={() => void doit("parts.approve", {}, `Revision ${draft.rev} approved`)}>Approve</Button>}
            </div>
          }
        >
          {draft.note && <p className="mb-3 text-sm">“{draft.note}”</p>}
          {d.fourEyes && ownDraft && <p className="mb-3 text-xs text-muted-foreground">You made this change, so someone else approves it.</p>}
          {draft.snapshot && (
            <Table
              rows={draft.changed.map((f) => ({ id: f, f }))}
              empty="No field changes."
              cols={[
                { key: "f", label: "Field", render: (r) => FIELD_LABELS[r.f] },
                ...(approved ? [{ key: "was", label: `Rev ${p.rev} (approved)`, render: (r: { f: keyof PartData }) => <span className="text-muted-foreground">{show(p, r.f, unit)}</span> }] : []),
                { key: "now", label: `Rev ${draft.rev} (proposed)`, render: (r) => <span className="font-medium">{show(draft.snapshot!, r.f, unit)}</span> },
              ]}
            />
          )}
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title={approved ? `Approved revision ${p.rev}` : "Details (not approved yet)"} className="lg:col-span-2">
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            {(["description", "category", "material_code", "net_wt", "gross_wt", "target_wt"] as const).map((f) => (
              <div key={f}>
                <dt className="text-xs text-muted-foreground">{FIELD_LABELS[f]}</dt>
                <dd>{show(p, f, unit)}{f === "material_code" && d.material && <span className="text-muted-foreground"> · {d.material.family}{d.material.standard ? `, ${d.material.standard}` : ""}</span>}</dd>
              </div>
            ))}
          </dl>
          <h3 className="mb-2 mt-5 text-xs font-semibold text-muted-foreground">PROCESS ROUTE</h3>
          <ol className="flex flex-wrap gap-1.5 text-xs">
            {p.route.length ? p.route.map((s, i) => (
              <li key={s.op} className="rounded border px-2 py-1" title={s.note || undefined}>
                {i + 1}. {opLabel(s.op)}{s.outsourced && <span className="text-amber-700"> · outsourced</span>}
              </li>
            )) : <li className="text-muted-foreground">No route yet.</li>}
          </ol>
          <h3 className="mb-2 mt-5 text-xs font-semibold text-muted-foreground">QUALITY SPEC</h3>
          <Table
            rows={p.quality.map((q, i) => ({ ...q, id: i }))}
            empty="No inspection checks yet."
            cols={[
              { key: "characteristic", label: "Check" },
              { key: "method", label: "Method" },
              { key: "range", label: "Limits", render: (q) => `${q.min ?? "—"} to ${q.max ?? "—"} ${q.unit}` },
              { key: "frequency", label: "Frequency" },
            ]}
          />
          {p.spec_notes && <p className="mt-4 whitespace-pre-wrap rounded-md bg-muted/50 p-3 text-sm">{p.spec_notes}</p>}
        </Card>

        <div className="space-y-4">
          <Card title="Drawings" actions={can("drawings.edit") && <Button size="sm" tone="outline" onClick={() => setDrawing({})}>Add</Button>}>
            {!d.drawings.length && <p className="text-sm text-muted-foreground">No drawings listed.</p>}
            <ul className="space-y-2 text-sm">
              {d.drawings.map((x) => (
                <li key={x.id} className={`flex items-start gap-2 ${x.status === "superseded" ? "opacity-60" : ""}`}>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      {x.url ? <a href={x.url} target="_blank" rel="noreferrer" className="underline">{x.drawing_no}</a> : x.drawing_no} rev {x.rev}
                      {x.status === "superseded" && <span className="ml-1 text-xs">(superseded)</span>}
                    </p>
                    <p className="text-xs text-muted-foreground">{x.title}</p>
                  </div>
                  {can("drawings.edit") && <button className="text-xs text-muted-foreground hover:text-red-600" onClick={() => confirm("Remove this drawing from the list?") && void act.run(async () => { await api("drawings.remove", { id: x.id }); await refresh(); })}>Remove</button>}
                </li>
              ))}
            </ul>
          </Card>
          <Card title="Customer part numbers" actions={can("drawings.edit") && <Button size="sm" tone="outline" onClick={() => setCust({})}>Add</Button>}>
            {!d.customers.length && <p className="text-sm text-muted-foreground">None yet.</p>}
            <ul className="space-y-2 text-sm">
              {d.customers.map((x) => (
                <li key={x.id} className="cursor-pointer rounded px-1 hover:bg-muted/60" onClick={() => can("drawings.edit") && setCust(x)}>
                  <span className="font-medium">{x.customer_code}</span> → {x.customer_part_no}
                  <span className="block text-xs text-muted-foreground">{[x.customer_name, x.customer_drawing_no && `drg ${x.customer_drawing_no}`].filter(Boolean).join(" · ")}</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>

      <Card title="Revision history">
        <Table
          rows={d.revisions}
          cols={[
            { key: "rev", label: "Rev", render: (r) => <span className="font-medium">{r.rev}</span> },
            { key: "status", label: "Status", render: (r) => <Badge tone={REV_TONE[r.status]}>{r.status}</Badge> },
            { key: "changed", label: "Changed", render: (r) => r.changed.map((f) => FIELD_LABELS[f] ?? f).join(", ") },
            { key: "note", label: "Reason" },
            { key: "by", label: "Proposed", render: (r) => `${r.created_by_name}, ${fmtDate(r.created_at)}` },
            { key: "decided", label: "Decided", render: (r) => (r.decided_at ? `${r.decided_by_name}, ${fmtDate(r.decided_at)}${r.decision_note ? ` — ${r.decision_note}` : ""}` : "") },
          ]}
        />
      </Card>

      <PartForm
        open={editing}
        partNo={p.part_no}
        approved={approved}
        initial={draft?.snapshot ?? p}
        onClose={() => setEditing(false)}
        onSaved={() => {
          setEditing(false);
          toast.success(approved ? "Sent for approval" : "Saved");
          void refresh();
        }}
      />

      <Modal
        open={!!ask}
        title={ask?.title ?? ""}
        onClose={() => setAsk(undefined)}
        footer={
          <Button
            tone="danger"
            disabled={act.busy || !why.trim()}
            onClick={() =>
              void doit(ask!.action, { note: why }, ask!.action === "parts.reject" ? "Rejected" : "Made obsolete").then(() => {
                setAsk(undefined);
                setWhy("");
              })
            }
          >
            Confirm
          </Button>
        }
      >
        <Field label="Reason"><Input value={why} onChange={(e) => setWhy(e.target.value)} autoFocus /></Field>
      </Modal>

      <Modal
        open={!!drawing}
        title="Add drawing"
        onClose={() => setDrawing(undefined)}
        footer={<Button disabled={act.busy} onClick={() => void act.run(async () => { await api("drawings.add", { part_no: p.part_no, ...drawing }); setDrawing(undefined); await refresh(); })}>Add</Button>}
      >
        {drawing && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Drawing number"><Input value={drawing.drawing_no ?? ""} onChange={(e) => setDrawing({ ...drawing, drawing_no: e.target.value })} /></Field>
            <Field label="Revision"><Input value={drawing.rev ?? ""} onChange={(e) => setDrawing({ ...drawing, rev: e.target.value })} /></Field>
            <Field label="Title" className="sm:col-span-2"><Input value={drawing.title ?? ""} onChange={(e) => setDrawing({ ...drawing, title: e.target.value })} /></Field>
            <Field label="Link to the file (optional)" hint="Where the drawing is kept, e.g. a shared drive link." className="sm:col-span-2"><Input value={drawing.url ?? ""} onChange={(e) => setDrawing({ ...drawing, url: e.target.value })} /></Field>
            <p className="text-xs text-muted-foreground sm:col-span-2">An earlier revision of the same drawing number is marked superseded.</p>
            <ErrorText>{act.error}</ErrorText>
          </div>
        )}
      </Modal>

      <Modal
        open={!!cust}
        title={cust?.id ? "Edit customer part number" : "Add customer part number"}
        onClose={() => setCust(undefined)}
        footer={
          <>
            {cust?.id && <Button tone="danger" className="mr-auto" disabled={act.busy} onClick={() => void act.run(async () => { await api("customers.remove", { id: cust.id }); setCust(undefined); await refresh(); })}>Remove</Button>}
            <Button disabled={act.busy} onClick={() => void act.run(async () => { await api("customers.save", { part_no: p.part_no, ...cust }); setCust(undefined); await refresh(); })}>Save</Button>
          </>
        }
      >
        {cust && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Customer code"><Input value={cust.customer_code ?? ""} onChange={(e) => setCust({ ...cust, customer_code: e.target.value })} /></Field>
            <Field label="Customer name"><Input value={cust.customer_name ?? ""} onChange={(e) => setCust({ ...cust, customer_name: e.target.value })} /></Field>
            <Field label="Customer's part number"><Input value={cust.customer_part_no ?? ""} onChange={(e) => setCust({ ...cust, customer_part_no: e.target.value })} /></Field>
            <Field label="Customer's drawing number"><Input value={cust.customer_drawing_no ?? ""} onChange={(e) => setCust({ ...cust, customer_drawing_no: e.target.value })} /></Field>
            <Field label="Notes" className="sm:col-span-2"><Input value={cust.notes ?? ""} onChange={(e) => setCust({ ...cust, notes: e.target.value })} /></Field>
            <p className="text-xs text-muted-foreground sm:col-span-2">Customer codes will come from Customer & Order Management (app 01) once it's built.</p>
            <ErrorText>{act.error}</ErrorText>
          </div>
        )}
      </Modal>
    </div>
  );
}
