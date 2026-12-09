import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, ErrorText, Field, Input, Modal, Select, Textarea, useAction } from "@/kit/ui";
import { DISPOSITION_LABEL, DISPOSITIONS, NDT_LABEL, NDT_METHODS, NDT_RESULTS, STAGE_LABEL, STAGES, suggestDisposition, type Disposition, type Stage } from "@/lib/model";
import { LinkNote, NAMES, pendingText, sourceText, StageLine } from "./Common";
import type { Inspection, LotCheck, Options } from "./types";

/** The inspection queue, defect codes and link states. Loaded when a form opens. */
export function useOptions(open: boolean) {
  const [opts, setOpts] = useState<Options>();
  const load = useAction();
  const refresh = useCallback(() => load.run(async () => setOpts(await api<Options>("options"))), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (open) void refresh();
  }, [open, refresh]);
  return { opts, error: load.error, refresh };
}

type Values = { date: string; lot_id: string; part_no: string; stage: Stage; pieces_inspected: string; accepted: string; rejected: string; rework: string; disposition: Disposition; inspector: string; notes: string };
type DefLine = { code: string; count: string };
type NdtRow = { method: string; result: string; value: string; report_no: string };
const n = (s: string) => (s.trim() === "" ? 0 : Number(s));

export function InspectionForm({ open, onClose, onSaved, date, inspection, preset }: { open: boolean; onClose: () => void; onSaved: (id: string) => void; date: string; inspection?: Inspection; preset?: { lot_id: string; stage: Stage } }) {
  const { me, can } = useSession();
  const { opts, error: optErr, refresh } = useOptions(open);
  const [v, setV] = useState<Values>({ date, lot_id: "", part_no: "", stage: "final", pieces_inspected: "", accepted: "", rejected: "0", rework: "0", disposition: "accepted", inspector: "", notes: "" });
  const [defects, setDefects] = useState<DefLine[]>([]);
  const [ndt, setNdt] = useState<NdtRow[]>([]);
  const [chk, setChk] = useState<LotCheck>();
  const touched = useRef({ stage: false, disposition: false });
  const save = useAction();
  const check = useAction();
  const sync = useAction();

  useEffect(() => {
    if (!open) return;
    save.setError(undefined);
    setChk(undefined);
    const i = inspection;
    touched.current = { stage: !!i || !!preset, disposition: !!i };
    setV(
      i
        ? { date: i.date, lot_id: i.lot_id, part_no: i.part_no, stage: i.stage, pieces_inspected: String(i.pieces_inspected), accepted: String(i.accepted), rejected: String(i.rejected), rework: String(i.rework), disposition: i.disposition, inspector: i.inspector, notes: i.notes }
        : { date, lot_id: preset?.lot_id ?? "", part_no: "", stage: preset?.stage ?? "final", pieces_inspected: "", accepted: "", rejected: "0", rework: "0", disposition: "accepted", inspector: me?.name ?? "", notes: "" },
    );
    setDefects(i ? i.defects.map((d) => ({ code: d.code, count: String(d.count) })) : []);
    setNdt(i ? i.ndt.map((t) => ({ method: t.method, result: t.result, value: t.value, report_no: t.report_no })) : []);
  }, [open, inspection, preset, date]); // eslint-disable-line react-hooks/exhaustive-deps

  // Look the lot up (with a short pause while typing) whenever the lot or the stage changes.
  useEffect(() => {
    if (!open || !v.lot_id.trim()) {
      setChk(undefined);
      return;
    }
    const t = setTimeout(() => {
      void check.run(async () => {
        const r = await api<{ lot: LotCheck }>("lots.check", { lot_id: v.lot_id.trim(), stage: touched.current.stage ? v.stage : undefined, inspection_id: inspection?.inspection_id });
        setChk(r.lot);
        if (!touched.current.stage) setV((x) => ({ ...x, stage: r.lot.stage }));
      });
    }, 400);
    return () => clearTimeout(t);
  }, [open, v.lot_id, v.stage]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k: keyof Values) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  // The disposition follows the counts until someone picks one.
  const setCount = (k: "pieces_inspected" | "accepted" | "rejected" | "rework") => (e: { target: { value: string } }) => {
    const next = { ...v, [k]: e.target.value };
    const c = { pieces_inspected: n(next.pieces_inspected), accepted: n(next.accepted), rejected: n(next.rejected), rework: n(next.rework) };
    if (!touched.current.disposition && c.pieces_inspected > 0 && c.accepted + c.rejected + c.rework === c.pieces_inspected) next.disposition = suggestDisposition(c);
    setV(next);
  };
  const sum = n(v.accepted) + n(v.rejected) + n(v.rework);
  const mismatch = v.pieces_inspected.trim() !== "" && sum !== n(v.pieces_inspected);
  const over = chk && chk.available !== null && n(v.pieces_inspected) > chk.available;
  const codes = [...new Set([...(opts?.defectCodes.map((d) => d.code) ?? []), ...defects.map((d) => d.code).filter(Boolean)])];
  const desc = (code: string) => opts?.defectCodes.find((d) => d.code === code)?.description ?? "";
  const linked = chk?.found === "linked";

  const submit = () =>
    save.run(async () => {
      const body = {
        ...(inspection ? { inspection_id: inspection.inspection_id } : { date: v.date, lot_id: v.lot_id.trim() }),
        part_no: v.part_no,
        stage: v.stage,
        pieces_inspected: v.pieces_inspected,
        accepted: v.accepted || "0",
        rejected: v.rejected || "0",
        rework: v.rework || "0",
        disposition: v.disposition,
        inspector: v.inspector,
        notes: v.notes,
        defects: defects.filter((d) => d.code).map((d) => ({ code: d.code, count: d.count })),
        ndt: ndt.filter((t) => t.method).map((t) => ({ ...t })),
      };
      const r = await api<{ inspection_id: string }>("inspections.save", body);
      toast.success(inspection ? `${r.inspection_id} saved` : `${r.inspection_id} recorded`);
      onSaved(r.inspection_id);
    });

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={inspection ? `Edit ${inspection.inspection_id}` : "Record an inspection lot"}
      footer={
        <>
          <Button tone="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={save.busy} onClick={() => void submit()}>{inspection ? "Save" : "Record"}</Button>
        </>
      }
    >
      <div className="space-y-3">
        <ErrorText>{optErr}</ErrorText>
        <div className="flex flex-wrap gap-3">
          {opts && (["recovery", "fettling", "treatment", "machining"] as const).map((k) => <LinkNote key={k} name={NAMES[k]} s={opts.links[k]} />)}
          <span className="flex-1" />
          {opts?.parts.connected && can("quality.edit") && (
            <Button type="button" size="sm" tone="ghost" disabled={sync.busy} onClick={() => void sync.run(async () => { await api("parts.sync"); toast.success("Part routes refreshed"); await refresh(); })}>Refresh parts</Button>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {!inspection && <Field label="Inspection date"><Input type="date" value={v.date} onChange={set("date")} /></Field>}
          <Field label="Casting lot">
            <Input value={v.lot_id} onChange={set("lot_id")} list="queue-lots" placeholder="CL-20261210-001" disabled={!!inspection} />
            <datalist id="queue-lots">{opts?.queue.map((l) => <option key={l.lot_id} value={l.lot_id}>{`${l.part_no} · ${STAGE_LABEL[l.stage]} · ${l.available ?? "?"} to inspect`}</option>)}</datalist>
          </Field>
          <Field label="Stage">
            <Select value={v.stage} onChange={(e) => { touched.current.stage = true; setV({ ...v, stage: e.target.value as Stage }); }}>
              {STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
            </Select>
          </Field>
          {chk && !linked && (
            <Field label="Part number"><Input value={v.part_no} onChange={set("part_no")} placeholder="PN-1001" /></Field>
          )}
        </div>
        {chk && (
          <div className="space-y-1 rounded-md border p-3 text-sm">
            {linked ? (
              <>
                <p>Lot <span className="font-medium">{chk.lot_id}</span> · part <span className="font-medium">{chk.part_no || "—"}</span>{chk.lot_date ? ` · cast ${chk.lot_date}` : ""}</p>
                <StageLine o={chk.outputs} />
                <p className={over ? "text-red-700" : ""}>
                  {STAGE_LABEL[chk.stage]}: {sourceText(chk.input, chk.input_from)} · {chk.inspected} already inspected · <span className="font-medium">{chk.available === null ? "not known" : `${chk.available} to inspect`}</span>
                </p>
                {chk.unreachable.length > 0 && <p className="text-xs text-amber-700">{chk.unreachable.map((u) => NAMES[u]).join(", ")} couldn't be reached.</p>}
                {chk.pending.length > 0 && v.stage === "final" && <p className="text-xs text-amber-700">{pendingText(chk.pending)}.</p>}
              </>
            ) : (
              <p className="text-xs">
                <Badge tone="warn">Typed lot</Badge>{" "}
                {chk.found === "missing" ? "Shakeout & Recovery doesn't have this lot." : "Shakeout & Recovery isn't connected."} {opts?.requireLotLink ? "Settings say lots must come from it." : "Type the part number; the pieces can't be checked."}
              </p>
            )}
          </div>
        )}
        {check.error && <ErrorText>{check.error}</ErrorText>}

        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="Pieces inspected"><Input inputMode="numeric" value={v.pieces_inspected} onChange={setCount("pieces_inspected")} /></Field>
          <Field label="Accepted"><Input inputMode="numeric" value={v.accepted} onChange={setCount("accepted")} /></Field>
          <Field label="Rejected"><Input inputMode="numeric" value={v.rejected} onChange={setCount("rejected")} /></Field>
          <Field label="Rework"><Input inputMode="numeric" value={v.rework} onChange={setCount("rework")} /></Field>
        </div>
        {mismatch && <p className="text-xs text-red-700">Accepted + rejected + rework = {sum}; it must equal pieces inspected ({n(v.pieces_inspected)}).</p>}

        <div className="space-y-2 rounded-md border p-3">
          <p className="text-xs font-medium">Defects</p>
          {defects.map((d, i) => (
            <div key={i} className="flex flex-wrap gap-2">
              <Select value={d.code} onChange={(e) => setDefects(defects.map((x, j) => (j === i ? { ...x, code: e.target.value } : x)))} className="w-64">
                <option value="">Pick a defect…</option>
                {codes.map((c) => <option key={c} value={c}>{c}{desc(c) ? ` · ${desc(c)}` : ""}</option>)}
              </Select>
              <Input value={d.count} onChange={(e) => setDefects(defects.map((x, j) => (j === i ? { ...x, count: e.target.value } : x)))} inputMode="numeric" placeholder="Pieces" className="w-24" />
              <Button type="button" tone="ghost" size="sm" onClick={() => setDefects(defects.filter((_, j) => j !== i))}>✕</Button>
            </div>
          ))}
          <Button type="button" tone="outline" size="sm" onClick={() => setDefects([...defects, { code: "", count: "" }])}>Add a defect</Button>
        </div>

        <div className="space-y-2 rounded-md border p-3">
          <p className="text-xs font-medium">Tests (visual, dimensional, NDT, hardness)</p>
          {ndt.map((t, i) => {
            const setT = (p: Partial<NdtRow>) => setNdt(ndt.map((x, j) => (j === i ? { ...x, ...p } : x)));
            return (
              <div key={i} className="flex flex-wrap gap-2">
                <Select value={t.method} onChange={(e) => setT({ method: e.target.value })} className="w-52">
                  <option value="">Pick a test…</option>
                  {NDT_METHODS.map((m) => <option key={m} value={m}>{NDT_LABEL[m]}</option>)}
                </Select>
                <Select value={t.result} onChange={(e) => setT({ result: e.target.value })} className="w-28">
                  <option value="">Result…</option>
                  {NDT_RESULTS.map((r) => <option key={r} value={r}>{r === "pass" ? "Pass" : r === "fail" ? "Fail" : "Pending"}</option>)}
                </Select>
                <Input value={t.value} onChange={(e) => setT({ value: e.target.value })} placeholder="Reading (e.g. 210 HB)" className="w-40" />
                <Input value={t.report_no} onChange={(e) => setT({ report_no: e.target.value })} placeholder="Report no." className="w-32" />
                <Button type="button" tone="ghost" size="sm" onClick={() => setNdt(ndt.filter((_, j) => j !== i))}>✕</Button>
              </div>
            );
          })}
          <Button type="button" tone="outline" size="sm" onClick={() => setNdt([...ndt, { method: "", result: "", value: "", report_no: "" }])}>Add a test</Button>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Disposition" hint="Hold keeps the pieces back until a decision is made.">
            <Select value={v.disposition} onChange={(e) => { touched.current.disposition = true; setV({ ...v, disposition: e.target.value as Disposition }); }}>
              {DISPOSITIONS.map((d) => <option key={d} value={d}>{DISPOSITION_LABEL[d]}</option>)}
            </Select>
          </Field>
          <Field label="Inspector"><Input value={v.inspector} onChange={set("inspector")} /></Field>
          <Field label="Notes (optional)" className="sm:col-span-3"><Textarea value={v.notes} onChange={set("notes")} /></Field>
        </div>
        <ErrorText>{save.error}</ErrorText>
      </div>
    </Modal>
  );
}

/** Ask for a note (release, reopen, delete). */
export function NoteModal({ open, title, label, action, onClose, onDone, required = true, children, danger }: { open: boolean; title: string; label: string; action: string; onClose: () => void; onDone: (note: string) => Promise<void>; required?: boolean; children?: ReactNode; danger?: boolean }) {
  const [note, setNote] = useState("");
  const run = useAction();
  useEffect(() => {
    if (open) {
      setNote("");
      run.setError(undefined);
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Modal open={open} onClose={onClose} title={title} footer={<><Button tone="outline" onClick={onClose}>Cancel</Button><Button tone={danger ? "danger" : "primary"} disabled={run.busy || (required && !note.trim())} onClick={() => void run.run(() => onDone(note))}>{action}</Button></>}>
      <div className="space-y-3">
        {children}
        <Field label={label}><Textarea value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <ErrorText>{run.error}</ErrorText>
      </div>
    </Modal>
  );
}
