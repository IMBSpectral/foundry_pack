import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { PendingChange, recordBadge, RevisionHistory, type Rev } from "@/kit/revisions";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, Field, fmtDate, Input, Modal, Select, Table, useAction } from "@/kit/ui";
import { CONDITION_LABEL, CONDITIONS, EVENT_LABEL, FIELD_LABELS, parseList, type EventKind, type PatternData } from "@/lib/model";
import { PatternForm } from "./PatternForm";
import { conditionBadge, lifeText, type PatternRow } from "./Patterns";

type Pattern = PatternRow & PatternData & { owner: string; owner_customer: string };
type Ev = { id: string; kind: EventKind; note: string; cycles: number | null; location: string | null; condition: string | null; by: string; at: string };
type Detail = {
  pattern: Pattern;
  revisions: Rev<PatternData>[];
  events: Ev[];
  parts: Record<string, { description: string; status: string; rev: string }>;
  partsState: { connected: boolean; syncedAt: string | null; error: string | null };
  fourEyes: boolean;
};

function show(d: PatternData, f: string) {
  const v = d[f as keyof PatternData];
  if (f === "layout") return d.layout.map((l) => `${l.part_no} ×${l.cavities}`).join(", ") || "—";
  if (f === "life_limit") return v === null ? "Not tracked" : `${Number(v).toLocaleString()} moulds`;
  if (f === "warn_pct") return `${v}%`;
  return (v as string) || "—";
}

export function PatternDetail() {
  const { code = "" } = useParams();
  const { can, settings } = useSession();
  const locations = parseList(settings.locations);
  const [d, setD] = useState<Detail>();
  const [editing, setEditing] = useState(false);
  const [logging, setLogging] = useState<{ kind: EventKind; note: string; cycles: string; location: string; condition: string }>();
  const [infoEdit, setInfoEdit] = useState<{ location: string; owner: string; owner_customer: string }>();
  const [retiring, setRetiring] = useState(false);
  const [why, setWhy] = useState("");
  const load = useAction();
  const act = useAction();
  const refresh = useCallback(() => load.run(async () => setD(await api<Detail>("patterns.get", { code }))), [code]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);

  if (!d) return load.error ? <ErrorText>{load.error}</ErrorText> : <p className="text-sm text-muted-foreground">Loading…</p>;
  const p = d.pattern;
  const draft = d.revisions.find((r) => r.status === "draft");
  const approved = p.status === "approved";
  const doit = (action: string, body: Record<string, unknown>, msg: string) =>
    act.run(async () => {
      await api(action, { code: p.pattern_code, ...body });
      toast.success(msg);
      await refresh();
    });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link to="/" className="text-sm text-muted-foreground hover:underline">← Patterns</Link>
        <h1 className="text-xl font-semibold">{p.pattern_code}</h1>
        {recordBadge(p.status)}
        {p.rev && <Badge tone="info">Rev {p.rev}</Badge>}
        {conditionBadge(p.condition)}
        {p.pair_group_id && <Badge tone="info">Pair group {p.pair_group_id}</Badge>}
        <span className="flex-1" />
        {can("tooling.log") && p.status !== "obsolete" && <Button size="sm" tone="outline" onClick={() => setLogging({ kind: "repair", note: "", cycles: "", location: locations[0] ?? "", condition: p.condition })}>Log</Button>}
        {can("patterns.edit") && p.status !== "obsolete" && <Button size="sm" onClick={() => setEditing(true)}>{draft ? "Edit draft" : approved ? "Propose a change" : "Edit"}</Button>}
        {can("patterns.approve") && p.status !== "obsolete" && <Button size="sm" tone="outline" onClick={() => setRetiring(true)}>Retire</Button>}
        {can("patterns.approve") && p.status === "obsolete" && <Button size="sm" tone="outline" disabled={act.busy} onClick={() => void doit("patterns.reinstate", {}, "Reinstated")}>Reinstate</Button>}
      </div>
      <ErrorText>{act.error}</ErrorText>

      {draft && (
        <PendingChange
          draft={draft}
          current={p}
          approved={approved}
          currentRev={p.rev}
          labels={FIELD_LABELS}
          show={show}
          approvePerm="patterns.approve"
          fourEyes={d.fourEyes}
          busy={act.busy}
          onApprove={() => void doit("patterns.approve", {}, `Revision ${draft.rev} approved`)}
          onReject={(note) => void doit("patterns.reject", { note }, "Rejected")}
          onDiscard={() => void doit("patterns.discard", {}, "Draft discarded")}
        />
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title={approved ? `Approved layout · rev ${p.rev}` : "Layout (not approved yet)"} className="lg:col-span-2">
          <dl className="mb-4 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
            {(["description", "pattern_type", "material", "flask_size"] as const).map((f) => (
              <div key={f}>
                <dt className="text-xs text-muted-foreground">{FIELD_LABELS[f]}</dt>
                <dd>{show(p, f)}</dd>
              </div>
            ))}
          </dl>
          {!d.partsState.connected && <p className="mb-2 text-xs text-amber-700">Product & Engineering isn't connected, so part details can't be shown.</p>}
          <Table
            rows={p.layout.map((l) => ({ ...l, id: l.part_no }))}
            empty="No parts in the layout yet."
            cols={[
              { key: "part_no", label: "Part", render: (l) => <span className="font-medium">{l.part_no}</span> },
              { key: "desc", label: "Description", render: (l) => d.parts[l.part_no.toUpperCase()]?.description ?? <span className="text-amber-700">Not in Product & Engineering</span> },
              { key: "pstatus", label: "In Product & Engineering", render: (l) => { const x = d.parts[l.part_no.toUpperCase()]; return x ? <Badge tone={x.status === "approved" ? "good" : "warn"}>{x.status}{x.rev ? ` · rev ${x.rev}` : ""}</Badge> : "—"; } },
              { key: "cavities", label: "Pieces per mould", className: "text-right", render: (l) => <span className="font-semibold">{l.cavities}</span> },
            ]}
          />
          <p className="mt-2 text-right text-xs text-muted-foreground">{p.total_cavities} cavities per mould</p>
          {p.gating && <p className="mt-3 whitespace-pre-wrap rounded-md bg-muted/50 p-3 text-sm"><span className="block text-xs text-muted-foreground">Gating & risering</span>{p.gating}</p>}
        </Card>

        <Card title="Tooling" actions={can("patterns.edit") && p.status !== "obsolete" && <Button size="sm" tone="ghost" onClick={() => setInfoEdit({ location: p.location, owner: p.owner, owner_customer: p.owner_customer })}>Edit</Button>}>
          <dl className="space-y-3 text-sm">
            <div><dt className="text-xs text-muted-foreground">Kept at</dt><dd>{p.location || "—"}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Owned by</dt><dd>{p.owner === "customer" ? `Customer: ${p.owner_customer}` : "Us"}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Moulds made / life</dt><dd>{lifeText(p)}</dd></div>
            {p.life_limit && (
              <div className="h-2 overflow-hidden rounded bg-muted">
                <div className={`h-full ${p.life_tone === "bad" ? "bg-red-500" : p.life_tone === "warn" ? "bg-amber-500" : "bg-emerald-500"}`} style={{ width: `${Math.min(100, p.life_used ?? 0)}%` }} />
              </div>
            )}
          </dl>
        </Card>
      </div>

      <Card title="Tooling log">
        <Table
          rows={d.events}
          empty="Nothing logged yet."
          cols={[
            { key: "at", label: "When", className: "whitespace-nowrap", render: (e) => fmtDate(e.at) },
            { key: "kind", label: "What", render: (e) => EVENT_LABEL[e.kind] ?? e.kind },
            { key: "detail", label: "Detail", render: (e) => [e.cycles !== null ? `${e.cycles > 0 ? "+" : ""}${e.cycles} moulds` : "", e.condition ? `→ ${CONDITION_LABEL[e.condition as keyof typeof CONDITION_LABEL] ?? e.condition}` : "", e.note].filter(Boolean).join(" · ") },
            { key: "by", label: "By" },
          ]}
        />
      </Card>

      <RevisionHistory revisions={d.revisions} labels={FIELD_LABELS} />

      <PatternForm open={editing} code={p.pattern_code} approved={approved} initial={draft?.snapshot ?? p} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); toast.success(approved ? "Sent for approval" : "Saved"); void refresh(); }} />

      <Modal
        open={!!logging}
        title={`Log for ${p.pattern_code}`}
        onClose={() => setLogging(undefined)}
        footer={
          <Button
            disabled={act.busy}
            onClick={() =>
              void act.run(async () => {
                const l = logging!;
                await api("tooling.log", { code: p.pattern_code, kind: l.kind, note: l.note, cycles: l.kind === "cycles" ? Number(l.cycles) : undefined, location: l.location, condition: ["condition", "repair", "damage"].includes(l.kind) ? l.condition : undefined });
                setLogging(undefined);
                toast.success("Logged");
                await refresh();
              })
            }
          >
            Save
          </Button>
        }
      >
        {logging && (
          <div className="space-y-3">
            <Field label="What happened">
              <Select value={logging.kind} onChange={(e) => setLogging({ ...logging, kind: e.target.value as EventKind })}>
                {(["repair", "damage", "inspection", "cycles", "move", "condition"] as EventKind[]).map((k) => <option key={k} value={k}>{EVENT_LABEL[k]}</option>)}
              </Select>
            </Field>
            {logging.kind === "cycles" && <Field label="Moulds made" hint="Added to the total. Use a negative number to correct a mistake."><Input inputMode="numeric" value={logging.cycles} onChange={(e) => setLogging({ ...logging, cycles: e.target.value })} /></Field>}
            {logging.kind === "move" && (
              <Field label="Moved to">
                <Select value={logging.location} onChange={(e) => setLogging({ ...logging, location: e.target.value })}>
                  {locations.map((l) => <option key={l}>{l}</option>)}
                </Select>
              </Field>
            )}
            {["condition", "repair", "damage"].includes(logging.kind) && (
              <Field label="Condition now">
                <Select value={logging.condition} onChange={(e) => setLogging({ ...logging, condition: e.target.value })}>
                  {CONDITIONS.filter((c) => c !== "retired").map((c) => <option key={c} value={c}>{CONDITION_LABEL[c]}</option>)}
                </Select>
              </Field>
            )}
            <Field label={["repair", "damage", "inspection"].includes(logging.kind) ? "What was found or done" : "Note (optional)"}><Input value={logging.note} onChange={(e) => setLogging({ ...logging, note: e.target.value })} /></Field>
            <ErrorText>{act.error}</ErrorText>
          </div>
        )}
      </Modal>

      <Modal open={!!infoEdit} title="Where it's kept and who owns it" onClose={() => setInfoEdit(undefined)} footer={<Button disabled={act.busy} onClick={() => void act.run(async () => { await api("patterns.info", { code: p.pattern_code, ...infoEdit }); setInfoEdit(undefined); await refresh(); })}>Save</Button>}>
        {infoEdit && (
          <div className="space-y-3">
            <Field label="Kept at">
              <Select value={infoEdit.location} onChange={(e) => setInfoEdit({ ...infoEdit, location: e.target.value })}>
                <option value="">—</option>
                {locations.map((l) => <option key={l}>{l}</option>)}
              </Select>
            </Field>
            <Field label="Owned by">
              <Select value={infoEdit.owner} onChange={(e) => setInfoEdit({ ...infoEdit, owner: e.target.value })}>
                <option value="own">Us</option>
                <option value="customer">A customer</option>
              </Select>
            </Field>
            {infoEdit.owner === "customer" && <Field label="Customer"><Input value={infoEdit.owner_customer} onChange={(e) => setInfoEdit({ ...infoEdit, owner_customer: e.target.value })} /></Field>}
            <ErrorText>{act.error}</ErrorText>
          </div>
        )}
      </Modal>

      <Modal open={retiring} title={`Retire ${p.pattern_code}`} onClose={() => setRetiring(false)} footer={<Button tone="danger" disabled={act.busy || !why.trim()} onClick={() => void doit("patterns.retire", { note: why }, "Retired").then(() => { setRetiring(false); setWhy(""); })}>Retire</Button>}>
        <p className="mb-3 text-sm">Moulding and Pouring will no longer see this layout. Its history is kept.</p>
        <Field label="Reason"><Input value={why} onChange={(e) => setWhy(e.target.value)} autoFocus /></Field>
      </Modal>
    </div>
  );
}
