import { useCallback, useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, Field, fmtDate, Input, Modal, Table, useAction } from "@/kit/ui";
import { AllocForm, ExceptionForm, PourForm, ReasonModal } from "./Forms";
import { layoutText, usePlant } from "./Pickers";
import { estimateText, PourTable, Stat, statusBadge } from "./Today";
import type { Alloc, Exc, Heat, Pour } from "./types";

const kg = (v: number | null) => (v === null ? "—" : `${v.toLocaleString()} kg`);

export function HeatDetail() {
  const { heatNo = "" } = useParams();
  const [params] = useSearchParams();
  const date = params.get("date") ?? "";
  const { can } = useSession();
  const { tz } = usePlant();
  const [h, setH] = useState<Heat>();
  const [pour, setPour] = useState<Pour | "new">();
  const [alloc, setAlloc] = useState<Alloc | "new">();
  const [exc, setExc] = useState<Exc | "new">();
  const [removing, setRemoving] = useState<Pour>();
  const [closing, setClosing] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [info, setInfo] = useState<{ furnace: string; grade: string; tapped_kg: string }>();
  const load = useAction();
  const act = useAction();
  const refresh = useCallback(() => load.run(async () => setH((await api<{ heat: Heat }>("heats.get", { heat_no: heatNo, date })).heat)), [heatNo, date]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);

  if (!h) return load.error ? <div className="space-y-3"><Link to="/" className="text-sm text-muted-foreground hover:underline">← Today</Link><ErrorText>{load.error}</ErrorText></div> : <p className="text-sm text-muted-foreground">Loading…</p>;
  const open = h.status === "open";
  const edit = can("pours.edit") && open;
  const ref = { heat_no: h.heat_no, date: h.date };
  const r = h.recon;
  const done = async () => {
    setPour(undefined);
    setAlloc(undefined);
    setExc(undefined);
    await refresh();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link to={`/?date=${h.date}`} className="text-sm text-muted-foreground hover:underline">← {h.date}</Link>
        <h1 className="text-xl font-semibold">Heat {h.heat_no}</h1>
        {statusBadge(h.status)}
        {h.from_melting ? <Badge tone="info">From Melting</Badge> : <Badge>Typed heat</Badge>}
        <span className="text-sm text-muted-foreground">{h.date} · {h.furnace || "—"}{h.grade ? ` · ${h.grade}` : ""}</span>
        <span className="flex-1" />
        {edit && !h.from_melting && <Button size="sm" tone="ghost" onClick={() => setInfo({ furnace: h.furnace, grade: h.grade, tapped_kg: h.tapped_kg === null ? "" : String(h.tapped_kg) })}>Edit heat</Button>}
        {edit && <Button size="sm" tone="outline" onClick={() => setAlloc("new")}>Allocate</Button>}
        {edit && <Button size="sm" tone="outline" onClick={() => setExc("new")}>Exception</Button>}
        {edit && <Button size="sm" onClick={() => setPour("new")}>Record pour</Button>}
        {can("pours.approve") && open && <Button size="sm" tone="outline" onClick={() => setClosing(true)}>Close heat</Button>}
        {can("pours.approve") && !open && <Button size="sm" tone="outline" onClick={() => setReopening(true)}>Reopen</Button>}
      </div>
      <ErrorText>{act.error}</ErrorText>
      {!open && (
        <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          Closed by {h.closed_by || "—"} {h.closed_at && `on ${fmtDate(h.closed_at)}`}{h.close_note && `: ${h.close_note}`}. It can't be changed unless someone who can close heats reopens it.
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Moulds poured" value={h.moulds_poured} tone="text-emerald-700" />
        <Stat label="Estimated pieces" value={h.estimated_pieces} hint="Estimate: moulds × cavities." />
        <Stat label="Moulds scrapped" value={r.scrapped} tone={r.scrapped ? "text-amber-700" : ""} />
        <Stat label="Exceptions" value={h.exceptions.length} tone={h.exceptions.length ? "text-amber-700" : ""} />
      </div>

      <Card title="Reconciliation" actions={r.balanced ? <Badge tone="good">Balanced</Badge> : <Badge tone="warn">Check</Badge>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Table
              rows={r.by_pattern}
              rowKey="pattern_code"
              empty="No allocations or pours."
              cols={[
                { key: "pattern_code", label: "Pattern", render: (x) => <span className="font-medium">{x.pattern_code}</span> },
                { key: "allocated", label: "Allocated", className: "text-right" },
                { key: "poured", label: "Poured", className: "text-right" },
                { key: "scrapped", label: "Scrapped", className: "text-right" },
                { key: "unaccounted", label: "Not accounted", className: "text-right", render: (x) => (x.allocated ? <span className={x.unaccounted ? "font-medium text-amber-700" : ""}>{x.unaccounted}</span> : "—") },
              ]}
            />
            <p className="mt-2 text-sm">Total: allocated {r.allocated} · poured {r.poured} · scrapped {r.scrapped}{r.allocated ? ` · not accounted ${r.unaccounted}` : " · nothing allocated"}</p>
          </div>
          <div className="space-y-1 text-sm">
            <p>Tapped weight: <span className="font-medium">{kg(r.tapped_kg)}</span></p>
            <p>Metal used (sum of pour lines): <span className="font-medium">{kg(r.metal_used_kg)}</span></p>
            <p>Left over: <span className={r.metal_left_kg !== null && r.metal_left_kg < 0 ? "font-medium text-red-700" : "font-medium"}>{kg(r.metal_left_kg)}</span></p>
            {r.issues.length > 0 && (
              <ul className="mt-2 list-disc pl-5 text-amber-800">
                {r.issues.map((i) => <li key={i}>{i}</li>)}
              </ul>
            )}
          </div>
        </div>
      </Card>

      <Card title="Pour lines">
        <PourTable rows={h.pours} tz={tz} onRow={edit ? (p) => setPour(p) : undefined} />
        {edit && h.pours.length > 0 && <p className="mt-2 text-[11px] text-muted-foreground">Click a line to edit it.</p>}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Parts from this heat (estimate)">
          <Table
            rows={h.parts}
            rowKey="part_no"
            empty="Nothing poured yet."
            cols={[
              { key: "part_no", label: "Part", render: (x) => <span className="font-medium">{x.part_no}</span> },
              { key: "moulds_poured", label: "Moulds poured", className: "text-right" },
              { key: "estimated_pieces", label: "Estimated pieces", className: "text-right", render: (x) => x.estimated_pieces.toLocaleString() },
            ]}
          />
          {h.pair_groups.length > 0 && (
            <p className="mt-2 text-xs text-muted-foreground">Pair groups: {h.pair_groups.map((g) => `${g.key} (${g.value} moulds, ≈${g.pieces.toLocaleString()} pcs)`).join(" · ")}</p>
          )}
        </Card>
        <Card title="Mould allocation">
          <Table
            rows={h.allocations}
            empty="No moulds allocated to this heat."
            onRow={edit ? (a) => setAlloc(a) : undefined}
            cols={[
              { key: "pattern_code", label: "Pattern", render: (a) => <span><span className="font-medium">{a.pattern_code}</span> {a.pair_group_id && <Badge tone="info">Pair</Badge>}<span className="block text-xs text-muted-foreground">{layoutText(a.layout)}</span></span> },
              { key: "moulds", label: "Moulds", className: "text-right" },
              { key: "note", label: "Note" },
              ...(edit ? [{ key: "x", label: "", render: (a: Alloc) => <Button size="sm" tone="ghost" disabled={act.busy} onClick={(e) => { e.stopPropagation(); if (confirm(`Remove the allocation of ${a.pattern_code}?`)) void act.run(async () => { await api("alloc.remove", { id: a.id }); toast.success("Removed"); await refresh(); }); }}>✕</Button> }] : []),
            ]}
          />
        </Card>
      </div>

      <Card title="Pouring exceptions">
        <Table
          rows={h.exceptions}
          empty="No exceptions."
          onRow={edit ? (x) => setExc(x) : undefined}
          cols={[
            { key: "reason", label: "What happened", render: (x) => <Badge tone="warn">{x.reason}</Badge> },
            { key: "moulds_affected", label: "Moulds affected", className: "text-right" },
            { key: "pour_id", label: "Pour line", render: (x) => x.pour_id ?? "Whole heat" },
            { key: "note", label: "Note" },
            { key: "by", label: "By", render: (x) => <span className="text-xs">{x.by}<span className="block text-muted-foreground">{fmtDate(x.at)}</span></span> },
            ...(edit ? [{ key: "x", label: "", render: (x: Exc) => <Button size="sm" tone="ghost" disabled={act.busy} onClick={(e) => { e.stopPropagation(); if (confirm("Delete this exception?")) void act.run(async () => { await api("exceptions.remove", { id: x.id }); toast.success("Deleted"); await refresh(); }); }}>✕</Button> }] : []),
          ]}
        />
      </Card>

      <PourForm open={!!pour} onClose={() => setPour(undefined)} onSaved={() => void done()} date={h.date} heat={ref} pour={pour === "new" ? undefined : pour} onDelete={() => { if (pour && pour !== "new") setRemoving(pour); setPour(undefined); }} />
      <AllocForm open={!!alloc} onClose={() => setAlloc(undefined)} onSaved={() => void done()} date={h.date} heat={ref} alloc={alloc === "new" ? undefined : alloc} />
      <ExceptionForm open={!!exc} onClose={() => setExc(undefined)} onSaved={() => void done()} date={h.date} heat={ref} exc={exc === "new" ? undefined : exc} pours={h.pours} />

      <ReasonModal
        open={!!removing}
        title={`Delete ${removing?.pour_id ?? ""}`}
        label="Why is it being deleted?"
        action="Delete"
        danger
        onClose={() => setRemoving(undefined)}
        onDone={async (note) => {
          await api("pours.remove", { id: removing!.id, note });
          toast.success(`${removing!.pour_id} deleted`);
          setRemoving(undefined);
          await refresh();
        }}
      >
        {removing && <p className="text-sm">{removing.pattern_code}: {removing.moulds_poured} moulds ({estimateText(removing)}, estimate)</p>}
      </ReasonModal>
      <ReasonModal
        open={closing}
        title={`Close heat ${h.heat_no}`}
        label={r.balanced ? "Note (optional)" : "Why close it with these differences?"}
        action="Close heat"
        required={!r.balanced}
        onClose={() => setClosing(false)}
        onDone={async (note) => {
          await api("heats.close", { ...ref, note });
          toast.success(`Heat ${h.heat_no} closed`);
          setClosing(false);
          await refresh();
        }}
      >
        <p className="text-sm">Allocated {r.allocated} · poured {r.poured} · scrapped {r.scrapped}. Once closed, the heat's pours, allocations and exceptions are locked.</p>
        {r.issues.length > 0 && <ul className="list-disc pl-5 text-sm text-amber-800">{r.issues.map((i) => <li key={i}>{i}</li>)}</ul>}
      </ReasonModal>
      <ReasonModal
        open={reopening}
        title={`Reopen heat ${h.heat_no}`}
        label="Why is it being reopened?"
        action="Reopen"
        onClose={() => setReopening(false)}
        onDone={async (note) => {
          await api("heats.reopen", { ...ref, note });
          toast.success(`Heat ${h.heat_no} reopened`);
          setReopening(false);
          await refresh();
        }}
      />
      <Modal
        open={!!info}
        title={`Heat ${h.heat_no}`}
        onClose={() => setInfo(undefined)}
        footer={
          <>
            <Button tone="outline" onClick={() => setInfo(undefined)}>Cancel</Button>
            <Button
              disabled={act.busy}
              onClick={() =>
                void act.run(async () => {
                  await api("heats.update", { ...ref, ...info });
                  toast.success("Saved");
                  setInfo(undefined);
                  await refresh();
                })
              }
            >
              Save
            </Button>
          </>
        }
      >
        {info && (
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Furnace"><Input value={info.furnace} onChange={(e) => setInfo({ ...info, furnace: e.target.value })} /></Field>
            <Field label="Grade"><Input value={info.grade} onChange={(e) => setInfo({ ...info, grade: e.target.value })} /></Field>
            <Field label="Tapped weight, kg"><Input inputMode="numeric" value={info.tapped_kg} onChange={(e) => setInfo({ ...info, tapped_kg: e.target.value })} /></Field>
            <ErrorText>{act.error}</ErrorText>
          </div>
        )}
      </Modal>
    </div>
  );
}
