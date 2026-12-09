import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, Modal, Search, Select, Table, Textarea, useAction } from "@/kit/ui";
import { parseTable } from "@/lib/model";
import { PartForm } from "./PartForm";

type Row = { part_no: string; description: string; category: string; material_code: string; status: string; rev: string; pending_rev: string; net_wt: number | null; gross_wt: number | null };

export const statusBadge = (s: string) => <Badge tone={s === "approved" ? "good" : s === "obsolete" ? "muted" : "warn"}>{s === "approved" ? "Approved" : s === "obsolete" ? "Obsolete" : "Draft"}</Badge>;

function Stat({ label, value, tone }: { label: string; value: number | string; tone?: string }) {
  return (
    <div className="rounded-lg border bg-card px-4 py-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`text-2xl font-semibold ${tone ?? ""}`}>{value}</p>
    </div>
  );
}

export function Parts() {
  const { can, settings } = useSession();
  const nav = useNavigate();
  const [rows, setRows] = useState<Row[]>([]);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("active");
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const load = useAction();
  const refresh = useCallback(() => load.run(async () => setRows((await api<{ parts: Row[] }>("parts.list")).parts)), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);

  const shown = useMemo(() => {
    const s = search.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (status === "all" || (status === "active" ? r.status !== "obsolete" : status === "pending" ? !!r.pending_rev : r.status === status)) &&
        (!s || `${r.part_no} ${r.description} ${r.material_code} ${r.category}`.toLowerCase().includes(s)),
    );
  }, [rows, search, status]);
  const unit = settings.weight_unit || "kg";

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Parts" value={rows.length} />
        <Stat label="Approved" value={rows.filter((r) => r.status === "approved").length} tone="text-emerald-700" />
        <Stat label="Drafts" value={rows.filter((r) => r.status === "draft").length} />
        <Stat label="Waiting for approval" value={rows.filter((r) => r.pending_rev).length} tone={rows.some((r) => r.pending_rev) ? "text-amber-700" : ""} />
      </div>
      <Card
        title="Parts"
        actions={
          can("parts.edit") && (
            <div className="flex gap-2">
              <Button size="sm" tone="outline" onClick={() => setImporting(true)}>Import</Button>
              <Button size="sm" onClick={() => setAdding(true)}>New part</Button>
            </div>
          )
        }
      >
        <div className="mb-3 flex flex-wrap gap-2">
          <Search value={search} onChange={setSearch} placeholder="Search part, description, grade" />
          <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-48">
            <option value="active">Active (not obsolete)</option>
            <option value="pending">Waiting for approval</option>
            <option value="approved">Approved</option>
            <option value="draft">Draft</option>
            <option value="obsolete">Obsolete</option>
            <option value="all">All</option>
          </Select>
        </div>
        <ErrorText>{load.error}</ErrorText>
        <Table
          rows={shown}
          rowKey="part_no"
          empty={rows.length ? "No parts match." : "No parts yet. Add one or import a list."}
          onRow={(r) => nav(`/parts/${encodeURIComponent(r.part_no)}`)}
          cols={[
            { key: "part_no", label: "Part number", render: (r) => <span className="font-medium">{r.part_no}</span> },
            { key: "description", label: "Description" },
            { key: "material_code", label: "Grade" },
            { key: "net_wt", label: `Net / gross (${unit})`, render: (r) => (r.net_wt === null && r.gross_wt === null ? "—" : `${r.net_wt ?? "—"} / ${r.gross_wt ?? "—"}`) },
            { key: "rev", label: "Rev", render: (r) => r.rev || "—" },
            { key: "status", label: "Status", render: (r) => <span className="flex gap-1">{statusBadge(r.status)}{r.pending_rev && <Badge tone="info">Rev {r.pending_rev} waiting</Badge>}</span> },
          ]}
        />
      </Card>
      <PartForm
        open={adding}
        onClose={() => setAdding(false)}
        onSaved={(pn) => {
          setAdding(false);
          toast.success(`${pn} added as a draft`);
          nav(`/parts/${encodeURIComponent(pn)}`);
        }}
      />
      <ImportParts open={importing} onClose={() => setImporting(false)} onDone={() => void refresh()} />
    </div>
  );
}

function ImportParts({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [textIn, setText] = useState("");
  const [result, setResult] = useState<{ created: number; skipped: number; errors: { row: number; part_no: string; error: string }[] }>();
  const act = useAction();
  const rows = useMemo(() => parseTable(textIn), [textIn]);
  return (
    <Modal
      open={open}
      wide
      title="Import parts"
      onClose={() => {
        setResult(undefined);
        setText("");
        onClose();
      }}
      footer={
        <Button
          disabled={act.busy || !rows.length}
          onClick={() =>
            void act.run(async () => {
              const r = await api("parts.import", { rows });
              setResult(r);
              onDone();
            })
          }
        >
          {act.busy ? "Importing…" : `Import ${rows.length} row(s)`}
        </Button>
      }
    >
      <div className="space-y-3 text-sm">
        <p>
          Paste rows from a spreadsheet, with a header row. Columns used: <code>part_no</code>, <code>description</code>, <code>category</code>, <code>material_code</code>, <code>net_wt</code>,{" "}
          <code>gross_wt</code>, <code>target_wt</code>. New parts come in as drafts with the standard route; existing part numbers are skipped.
        </p>
        <Textarea className="min-h-[180px] font-mono text-xs" value={textIn} onChange={(e) => setText(e.target.value)} placeholder={"part_no,description,material_code,net_wt,gross_wt\nPN-1001,Bracket,GRADE-1,4.2,5.1"} />
        <ErrorText>{act.error}</ErrorText>
        {result && (
          <div className="rounded-md border p-3">
            <p>
              Added {result.created}, skipped {result.skipped} that already existed{result.errors.length ? `, ${result.errors.length} with problems:` : "."}
            </p>
            {result.errors.length > 0 && (
              <ul className="mt-2 max-h-40 list-disc overflow-y-auto pl-5 text-xs text-red-700">
                {result.errors.map((e) => (
                  <li key={e.row}>
                    Row {e.row} ({e.part_no || "no part number"}): {e.error}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
