import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, fmtDate, Table, useAction } from "@/kit/ui";
import { isLocked } from "@/lib/model";
import { CheckCell, fmtTime, limitText, LinkState, sampleLabel, StatusBadge, usePlant, type HeatFull, type MasterState, type Mech, type Sample } from "./common";
import { CorrectionForm, DecideModal, HeatEditForm, MechForm, ReasonModal, SampleForm } from "./Forms";

export function HeatDetail() {
  const { heatNo = "" } = useParams();
  const [params] = useSearchParams();
  const date = params.get("date") ?? "";
  const nav = useNavigate();
  const { can, settings } = useSession();
  const { tz } = usePlant();
  const [d, setD] = useState<{ heat: HeatFull; materialsState: MasterState; fourEyes: boolean }>();
  const [modal, setModal] = useState<{ kind: "sample" | "corr" | "mech" | "decide" | "edit" | "delSample" | "delMech"; sample?: Sample; mech?: Mech; to?: "approved" | "held" | "rejected"; testId?: string } | null>(null);
  const load = useAction();
  const act = useAction();
  const refresh = useCallback(() => load.run(async () => setD(await api("heats.get", { heat_no: heatNo, date }))), [heatNo, date]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);
  const done = () => {
    setModal(null);
    void refresh();
  };
  const h = d?.heat;
  const edit = can("lab.edit");
  const mgr = can("lab.approve");
  const locked = h ? isLocked(h.status) : true;
  const elements = h ? [...new Set([...(settings.elements ?? "").split(",").map((x) => x.trim()).filter(Boolean), ...h.samples.flatMap((s) => Object.keys(s.chemistry)), ...Object.keys(h.grade_info?.spec ?? {})])] : [];
  const reasons = (settings.hold_reasons ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const isSG = /SG|GJS|ductile|nodular/i.test(`${h?.grade_info?.family ?? ""} ${h?.grade ?? ""}`);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" tone="ghost" onClick={() => nav(`/?date=${date}`)}>←</Button>
        <h1 className="text-xl font-semibold">Heat {h?.heat_no ?? heatNo}</h1>
        {h && <StatusBadge status={h.status} />}
        <span className="text-sm text-muted-foreground">{date}{h?.furnace ? ` · ${h.furnace}` : ""}{h?.grade ? ` · ${h.grade}` : ""}</span>
        <span className="flex-1" />
        {h && edit && !locked && <Button size="sm" tone="ghost" onClick={() => setModal({ kind: "edit" })}>Grade / furnace</Button>}
        {h && edit && !locked && <Button size="sm" tone="outline" onClick={() => setModal({ kind: "sample" })}>Record sample</Button>}
      </div>
      <ErrorText>{load.error || act.error}</ErrorText>
      {h && d && (
        <>
          <Card title="Decision">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={h.status} />
              {h.reason && <span className="text-sm">{h.reason}</span>}
              {h.decided_by && <span className="text-xs text-muted-foreground">by {h.decided_by} · {fmtDate(h.decided_at)}</span>}
              {h.status === "held" && d.fourEyes && h.held_by && <span className="text-xs text-muted-foreground">Held by {h.held_by}; another manager must release it.</span>}
              <span className="flex-1" />
              {edit && h.status !== "approved" && (h.status === "pending" || mgr) && <Button size="sm" onClick={() => setModal({ kind: "decide", to: "approved" })}>{h.status === "held" ? "Release" : "Approve"}</Button>}
              {edit && h.status !== "held" && (h.status === "pending" || mgr) && <Button size="sm" tone="outline" onClick={() => setModal({ kind: "decide", to: "held" })}>Hold</Button>}
              {mgr && h.status !== "rejected" && <Button size="sm" tone="danger" onClick={() => setModal({ kind: "decide", to: "rejected" })}>Reject</Button>}
            </div>
            {h.latest && h.grade_info && (
              <p className={`mt-2 text-sm ${h.latest.out ? "text-red-700" : "text-emerald-700"}`}>
                Latest sample {h.latest.test_id} ({sampleLabel(h.latest.sample_type)}): {h.latest.out ? `${h.latest.out} element(s) out of ${h.grade_info.code}'s range` : `in ${h.grade_info.code}'s range`}
                {h.latest.missing > 0 && <span className="text-amber-700"> · {h.latest.missing} element(s) the grade limits weren't measured</span>}
              </p>
            )}
            {!h.grade_info && <p className="mt-2 text-sm text-amber-700">{h.grade ? `No spec for grade ${h.grade}` : "No grade on this heat"}: the chemistry isn't checked. <LinkState name="Product & Engineering" state={d.materialsState} /></p>}
          </Card>

          <Card title="Samples (spectro chemistry, %)">
            <Table
              rows={h.samples}
              onRow={edit && !locked ? (sample) => setModal({ kind: "sample", sample }) : undefined}
              empty="No samples yet."
              cols={[
                { key: "test_id", label: "Test", render: (r) => <span className="font-medium">{r.test_id}<span className="block text-[11px] font-normal text-muted-foreground">{sampleLabel(r.sample_type)} · {fmtTime(r.tested_at, tz)}</span></span> },
                ...elements.map((el) => ({
                  key: `el_${el}`,
                  label: el,
                  className: "text-right",
                  render: (r: HeatFull["samples"][number]) => {
                    const c = r.check.rows.find((x) => x.el === el);
                    return c ? <CheckCell value={c.value} state={c.state} min={c.min} max={c.max} /> : "—";
                  },
                })),
                { key: "ce", label: "CE", className: "text-right", render: (r) => r.ce ?? "—" },
                { key: "temp_c", label: "°C", className: "text-right", render: (r) => r.temp_c ?? "—" },
                ...(isSG || h.samples.some((x) => x.nodularity_pct !== null) ? [{ key: "nod", label: "Nodularity %", className: "text-right", render: (r: Sample) => r.nodularity_pct ?? "—" }] : []),
                { key: "eq", label: "Equipment", render: (r) => (r.equipment ? <span>{r.equipment} {r.cal_overdue && <Badge tone="warn">Calibration overdue</Badge>}</span> : "—") },
                ...(edit && !locked ? [{ key: "x", label: "", render: (r: Sample) => <Button size="sm" tone="ghost" onClick={(e) => { e.stopPropagation(); setModal({ kind: "corr", testId: r.test_id }); }}>Correction</Button> }] : []),
              ]}
            />
            {h.grade_info && (
              <p className="mt-2 text-[11px] text-muted-foreground">
                {h.grade_info.code} limits: {Object.entries(h.grade_info.spec).map(([el, l]) => `${el} ${limitText(l.min, l.max)}`).join(" · ") || "none"}. Red = out of range, amber = not measured.
              </p>
            )}
            {h.samples.some((x) => x.microstructure || x.notes || x.operator) && (
              <ul className="mt-3 space-y-1 text-xs">
                {h.samples.filter((x) => x.microstructure || x.notes || x.operator).map((x) => (
                  <li key={x.id}><span className="font-medium">{x.test_id}:</span> {[x.microstructure && `Microstructure: ${x.microstructure}`, x.operator && `by ${x.operator}`, x.notes].filter(Boolean).join(" · ")}</li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Corrections (additions)">
            <Table
              rows={h.samples.flatMap((x) => x.corrections)}
              empty="No corrections logged."
              cols={[
                { key: "test_id", label: "After sample" },
                { key: "material", label: "Added" },
                { key: "qty_kg", label: "kg", className: "text-right" },
                { key: "note", label: "Note" },
                { key: "by", label: "By", render: (r) => `${r.by} · ${fmtTime(r.at, tz)}` },
                ...(mgr && !locked ? [{ key: "x", label: "", render: (r: { id: string }) => <Button size="sm" tone="ghost" disabled={act.busy} onClick={() => confirm("Remove this correction?") && void act.run(async () => { await api("corrections.remove", { id: r.id }); toast.success("Removed"); await refresh(); })}>✕</Button> }] : []),
              ]}
            />
          </Card>

          <Card title="Mechanical tests" actions={edit && <Button size="sm" tone="outline" onClick={() => setModal({ kind: "mech" })}>Add result</Button>}>
            <Table
              rows={h.mech}
              onRow={edit ? (mech) => setModal({ kind: "mech", mech }) : undefined}
              empty="No mechanical tests."
              cols={[
                { key: "test_ref", label: "Test bar", render: (r) => <span className="font-medium">{r.test_ref || "—"}</span> },
                ...["tensile_mpa", "yield_mpa", "elongation_pct", "hardness"].map((k) => ({
                  key: k,
                  label: { tensile_mpa: "Tensile MPa", yield_mpa: "Yield MPa", elongation_pct: "Elongation %", hardness: "Hardness" }[k] as string,
                  className: "text-right",
                  render: (r: Mech) => {
                    const c = r.check.rows.find((x) => x.key === k)!;
                    return <CheckCell value={c.value} state={c.state} min={c.min} max={c.max} />;
                  },
                })),
                { key: "check", label: "", render: (r) => (!h.grade_info ? "" : r.check.out ? <Badge tone="bad">{r.check.out} out of spec</Badge> : <Badge tone="good">In spec</Badge>) },
                { key: "by", label: "By", render: (r) => `${r.by} · ${fmtDate(r.at)}` },
                ...(mgr ? [{ key: "x", label: "", render: (r: Mech) => <Button size="sm" tone="ghost" onClick={(e) => { e.stopPropagation(); setModal({ kind: "delMech", mech: r }); }}>✕</Button> }] : []),
              ]}
            />
            {h.grade_info && (
              <p className="mt-2 text-[11px] text-muted-foreground">
                {h.grade_info.code}: tensile {limitText(h.grade_info.mech.tensile_min ?? null, null) || "—"} · yield {limitText(h.grade_info.mech.yield_min ?? null, null) || "—"} · elongation {limitText(h.grade_info.mech.elongation_min ?? null, null) || "—"} · hardness {limitText(h.grade_info.mech.hardness_min ?? null, h.grade_info.mech.hardness_max ?? null) || "—"} {h.grade_info.mech.hardness_unit ?? ""}
              </p>
            )}
          </Card>

          <Card title="Decision history">
            <Table
              rows={[...h.decisions].reverse()}
              empty="No decisions yet."
              cols={[
                { key: "at", label: "When", render: (r) => fmtDate(r.at) },
                { key: "change", label: "Change", render: (r) => <span><StatusBadge status={r.from_status} /> → <StatusBadge status={r.to_status} /></span> },
                { key: "reason", label: "Reason" },
                { key: "out_of_spec", label: "Out of range then", className: "text-right", render: (r) => r.out_of_spec || "" },
                { key: "by", label: "By" },
              ]}
            />
          </Card>

          <SampleForm
            open={modal?.kind === "sample"}
            onClose={() => setModal(null)}
            onSaved={done}
            onDelete={mgr && modal?.sample ? () => setModal({ kind: "delSample", sample: modal.sample }) : undefined}
            date={h.date}
            heat={{ heat_no: h.heat_no, date: h.date }}
            sample={modal?.sample}
          />
          <CorrectionForm open={modal?.kind === "corr"} onClose={() => setModal(null)} onSaved={done} testId={modal?.testId} date={h.date} />
          <MechForm open={modal?.kind === "mech"} onClose={() => setModal(null)} onSaved={done} heat={{ heat_no: h.heat_no, date: h.date }} mech={modal?.mech} unit={h.grade_info?.mech.hardness_unit} />
          {modal?.to && <DecideModal open={modal.kind === "decide"} onClose={() => setModal(null)} onDone={done} heat={h} to={modal.to} outOfSpec={h.latest?.out ?? 0} reasons={reasons} />}
          <HeatEditForm open={modal?.kind === "edit"} onClose={() => setModal(null)} onSaved={done} heat={h} />
          <ReasonModal
            open={modal?.kind === "delSample"}
            title={`Delete sample ${modal?.sample?.test_id ?? ""}`}
            label="Why is it deleted?"
            action="Delete"
            onClose={() => setModal(null)}
            onDone={async (note) => {
              await api("tests.remove", { id: modal!.sample!.id, note });
              toast.success("Deleted");
              done();
            }}
          />
          <ReasonModal
            open={modal?.kind === "delMech"}
            title="Delete mechanical test"
            label="Why is it deleted?"
            action="Delete"
            onClose={() => setModal(null)}
            onDone={async (note) => {
              await api("mech.remove", { id: modal!.mech!.id, note });
              toast.success("Deleted");
              done();
            }}
          />
        </>
      )}
    </div>
  );
}
