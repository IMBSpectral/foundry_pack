// GENERATED from kit/web/revisions.tsx by scripts/sync-kit.mjs. Edit kit/, not this copy.
// Foundry module kit: the screens for change control (see functions/_kit/revisions.ts).
// Copied into src/kit/ by scripts/sync-kit.mjs.
import { useState, type ReactNode } from "react";
import { useSession } from "./session";
import { Badge, Button, Card, Field, fmtDate, Input, Modal, Table } from "./ui";

export type Rev<T = Record<string, unknown>> = {
  id: string;
  rev: string;
  status: string;
  note: string;
  changed: string[];
  snapshot: T | null;
  created_by: string;
  created_by_name: string;
  created_at: string;
  decided_by_name: string;
  decided_at: string | null;
  decision_note: string;
};

const TONE: Record<string, "good" | "warn" | "bad" | "muted"> = { approved: "good", draft: "warn", rejected: "bad", superseded: "muted" };
export const recordBadge = (s: string) => <Badge tone={s === "approved" ? "good" : s === "obsolete" ? "muted" : "warn"}>{s === "approved" ? "Approved" : s === "obsolete" ? "Retired" : "Draft"}</Badge>;

/** The waiting change: what it changes, compared with the approved revision, and the decision buttons. */
export function PendingChange<T>({
  draft,
  current,
  approved,
  currentRev,
  labels,
  show,
  approvePerm,
  fourEyes,
  busy,
  onApprove,
  onReject,
  onDiscard,
}: {
  draft: Rev<T>;
  current: T;
  approved: boolean;
  currentRev: string;
  labels: Record<string, string>;
  show: (d: T, field: string) => ReactNode;
  approvePerm: string;
  fourEyes: boolean;
  busy: boolean;
  onApprove: () => void;
  onReject: (why: string) => void;
  onDiscard: () => void;
}) {
  const { can, me } = useSession();
  const [asking, setAsking] = useState(false);
  const [why, setWhy] = useState("");
  const own = draft.created_by === me?.uid;
  const mayApprove = can(approvePerm) && !(fourEyes && own);
  return (
    <Card
      className="border-amber-300"
      title={<span>Revision {draft.rev} waiting for approval <span className="font-normal text-muted-foreground">· by {draft.created_by_name}, {fmtDate(draft.created_at)}</span></span>}
      actions={
        <div className="flex gap-2">
          {(own || can(approvePerm)) && <Button size="sm" tone="ghost" disabled={busy} onClick={() => confirm("Discard this draft?") && onDiscard()}>Discard</Button>}
          {can(approvePerm) && <Button size="sm" tone="outline" disabled={busy} onClick={() => setAsking(true)}>Reject</Button>}
          {can(approvePerm) && <Button size="sm" disabled={busy || !mayApprove} title={mayApprove ? undefined : "Someone else must approve a change you made."} onClick={onApprove}>Approve</Button>}
        </div>
      }
    >
      {draft.note && <p className="mb-3 text-sm">“{draft.note}”</p>}
      {fourEyes && own && <p className="mb-3 text-xs text-muted-foreground">You made this change, so someone else approves it.</p>}
      {draft.snapshot && (
        <Table
          rows={draft.changed.map((f) => ({ id: f, f }))}
          empty="No field changes."
          cols={[
            { key: "f", label: "Field", render: (r) => labels[r.f] ?? r.f },
            ...(approved ? [{ key: "was", label: `Rev ${currentRev} (approved)`, render: (r: { f: string }) => <span className="text-muted-foreground">{show(current, r.f)}</span> }] : []),
            { key: "now", label: `Rev ${draft.rev} (proposed)`, render: (r) => <span className="font-medium">{show(draft.snapshot as T, r.f)}</span> },
          ]}
        />
      )}
      <Modal
        open={asking}
        title={`Reject revision ${draft.rev}`}
        onClose={() => setAsking(false)}
        footer={<Button tone="danger" disabled={busy || !why.trim()} onClick={() => { onReject(why); setAsking(false); setWhy(""); }}>Reject</Button>}
      >
        <Field label="Reason"><Input value={why} onChange={(e) => setWhy(e.target.value)} autoFocus /></Field>
      </Modal>
    </Card>
  );
}

export function RevisionHistory<T>({ revisions, labels }: { revisions: Rev<T>[]; labels: Record<string, string> }) {
  return (
    <Card title="Revision history">
      <Table
        rows={revisions.map((r, i) => ({ ...r, first: i === revisions.length - 1 }))}
        cols={[
          { key: "rev", label: "Rev", render: (r) => <span className="font-medium">{r.rev}</span> },
          { key: "status", label: "Status", render: (r) => <Badge tone={TONE[r.status] ?? "muted"}>{r.status}</Badge> },
          { key: "changed", label: "Changed", render: (r) => (r.first ? "First issue" : r.changed.map((f) => labels[f] ?? f).join(", ")) },
          { key: "note", label: "Reason" },
          { key: "by", label: "Proposed", render: (r) => `${r.created_by_name}, ${fmtDate(r.created_at)}` },
          { key: "decided", label: "Decided", render: (r) => (r.decided_at ? `${r.decided_by_name}, ${fmtDate(r.decided_at)}${r.decision_note ? ` — ${r.decision_note}` : ""}` : "") },
        ]}
      />
    </Card>
  );
}
