import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Field, Input, Select, useAction } from "@/kit/ui";
import { dayConfig, estimatePieces, isoToLocal, type Cavity } from "@/lib/model";
import type { Options } from "./types";

/** The plant's time settings (time zone, day start). */
export function usePlant() {
  const { settings } = useSession();
  return dayConfig(settings);
}
/** "HH:mm" in plant time. */
export const fmtTime = (iso: string | null | undefined, tz: number) => (iso ? isoToLocal(iso, tz).slice(11) : "");
export const layoutText = (layout: Cavity[]) => layout.map((l) => `${l.part_no} ×${l.cavities}`).join(" · ") || "—";

/** Patterns from Pattern & Tooling, the day's heats from Melting, ladles and reasons. Loaded when a form opens. */
export function useOptions(date: string, open: boolean) {
  const [opts, setOpts] = useState<Options>();
  const load = useAction();
  const refresh = useCallback(() => load.run(async () => setOpts(await api<Options>("options", { date }))), [date]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (open) void refresh();
  }, [open, refresh]);
  return { opts, error: load.error, busy: load.busy, refresh };
}

// ---- heat ----
export type HeatValue = { mode: "melting" | "typed"; heat_no: string; furnace: string; grade: string; tapped_kg: string };
export const emptyHeat = (): HeatValue => ({ mode: "melting", heat_no: "", furnace: "", grade: "", tapped_kg: "" });
export const heatBody = (v: HeatValue, date: string) => (v.mode === "melting" ? { heat_no: v.heat_no, date } : { heat_no: v.heat_no, date, furnace: v.furnace, grade: v.grade, tapped_kg: v.tapped_kg });

/** Pick one of the day's heats from Melting, or type the heat number and furnace. */
export function HeatFields({ opts, value, onChange, known }: { opts?: Options; value: HeatValue; onChange: (v: HeatValue) => void; known: string[] }) {
  const melting = !!opts?.heatsState.connected && !opts.heatsState.error;
  const mode = melting ? value.mode : "typed";
  const set = (p: Partial<HeatValue>) => onChange({ ...value, ...p });
  const knownHere = known.find((k) => k.toUpperCase() === value.heat_no.trim().toUpperCase());
  return (
    <div className="space-y-2 rounded-md border p-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-medium">Heat</span>
        {melting ? (
          <>
            <label className="flex items-center gap-1"><input type="radio" checked={mode === "melting"} onChange={() => set({ mode: "melting", heat_no: "" })} /> From Melting</label>
            <label className="flex items-center gap-1"><input type="radio" checked={mode === "typed"} onChange={() => set({ mode: "typed", heat_no: "" })} /> Type it</label>
          </>
        ) : (
          <span className="text-muted-foreground">
            {opts?.heatsState.error ? `Melting couldn't be reached (${opts.heatsState.error}); type the heat.` : "Melting isn't connected; type the heat number and furnace."}
          </span>
        )}
      </div>
      {mode === "melting" ? (
        <Field label="Heat from Melting" hint={opts && !opts.heats.length ? "Melting has no heats for this day yet." : undefined}>
          <Select value={value.heat_no} onChange={(e) => set({ heat_no: e.target.value })}>
            <option value="">Pick a heat…</option>
            {opts?.heats.map((h) => (
              <option key={h.heat_no} value={h.heat_no}>
                {h.heat_no} · {h.furnace || "—"}{h.grade ? ` · ${h.grade}` : ""}{h.weight_kg ? ` · ${h.weight_kg.toLocaleString()} kg` : ""}{h.status ? ` · ${h.status}` : ""}
              </option>
            ))}
          </Select>
        </Field>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          <Field label="Heat number">
            <Input value={value.heat_no} onChange={(e) => set({ heat_no: e.target.value })} placeholder="H-0012" list="known-heats" />
            <datalist id="known-heats">{known.map((k) => <option key={k} value={k} />)}</datalist>
          </Field>
          {knownHere ? (
            <p className="self-end pb-2 text-xs text-muted-foreground">Heat {knownHere} is already recorded for this day; its furnace is kept.</p>
          ) : (
            <>
              <Field label="Furnace"><Input value={value.furnace} onChange={(e) => set({ furnace: e.target.value })} placeholder="F-1" /></Field>
              <Field label="Grade (optional)"><Input value={value.grade} onChange={(e) => set({ grade: e.target.value })} /></Field>
              <Field label="Tapped weight, kg (optional)"><Input inputMode="numeric" value={value.tapped_kg} onChange={(e) => set({ tapped_kg: e.target.value })} /></Field>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// ---- pattern ----
export type PatternValue = { pattern_code: string; manual: boolean; layout: { part_no: string; cavities: string }[] };
export const emptyPattern = (): PatternValue => ({ pattern_code: "", manual: false, layout: [{ part_no: "", cavities: "1" }] });
export const patternBody = (v: PatternValue) => ({ pattern_code: v.pattern_code, layout: v.manual ? v.layout.filter((l) => l.part_no.trim()).map((l) => ({ part_no: l.part_no.trim(), cavities: Number(l.cavities) })) : undefined });
/** The layout the form will use, for the estimate preview. */
export function patternLayout(v: PatternValue, opts?: Options): Cavity[] {
  if (!v.manual) return opts?.patterns.find((p) => p.pattern_code === v.pattern_code)?.layout ?? [];
  return v.layout.filter((l) => l.part_no.trim() && Number.isInteger(Number(l.cavities)) && Number(l.cavities) > 0).map((l) => ({ part_no: l.part_no.trim(), cavities: Number(l.cavities) }));
}

/** Pick an approved pattern from Pattern & Tooling (parts × cavities shown), or type one when allowed. */
export function PatternFields({ opts, value, onChange, onSynced }: { opts?: Options; value: PatternValue; onChange: (v: PatternValue) => void; onSynced?: () => void }) {
  const set = (p: Partial<PatternValue>) => onChange({ ...value, ...p });
  const sync = useAction();
  const { can } = useSession();
  const st = opts?.patternsState;
  const typedAllowed = !opts?.requirePatternLink;
  const manual = value.manual || (!!opts && !opts.patterns.length && typedAllowed);
  const chosen = opts?.patterns.find((p) => p.pattern_code === value.pattern_code);
  const setLine = (i: number, p: Partial<{ part_no: string; cavities: string }>) => set({ layout: value.layout.map((l, j) => (j === i ? { ...l, ...p } : l)) });
  useEffect(() => {
    if (manual !== value.manual) onChange({ ...value, manual });
  }, [manual]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="space-y-2 rounded-md border p-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-medium">Pattern</span>
        {st?.connected ? (
          <span className="text-muted-foreground">From Pattern & Tooling{st.error ? " (last copy; it couldn't be reached just now)" : ""}</span>
        ) : (
          <span className="text-muted-foreground">Pattern & Tooling isn't connected.</span>
        )}
        <span className="flex-1" />
        {st?.connected && can("pours.edit") && (
          <Button
            type="button"
            size="sm"
            tone="ghost"
            disabled={sync.busy}
            onClick={() =>
              void sync.run(async () => {
                await api("patterns.sync");
                toast.success("Patterns refreshed");
                onSynced?.();
              })
            }
          >
            Refresh
          </Button>
        )}
        {typedAllowed && !!opts?.patterns.length && (
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={value.manual} onChange={(e) => set({ manual: e.target.checked, pattern_code: "" })} /> Type a pattern
          </label>
        )}
      </div>
      {!manual ? (
        <>
          <Select value={value.pattern_code} onChange={(e) => set({ pattern_code: e.target.value })}>
            <option value="">Pick a pattern…</option>
            {opts?.patterns.map((p) => (
              <option key={p.pattern_code} value={p.pattern_code}>
                {p.pattern_code} · {layoutText(p.layout)}{p.description ? ` · ${p.description}` : ""}
              </option>
            ))}
          </Select>
          {chosen && (
            <p className="text-xs text-muted-foreground">
              {layoutText(chosen.layout)} {chosen.pair_group_id && <Badge tone="info">Pair group {chosen.pair_group_id}</Badge>}
            </p>
          )}
          {!opts?.patterns.length && !typedAllowed && <p className="text-xs text-red-700">No approved patterns, and Settings say patterns must come from Pattern & Tooling.</p>}
        </>
      ) : (
        <div className="space-y-2">
          <Field label="Pattern code"><Input value={value.pattern_code} onChange={(e) => set({ pattern_code: e.target.value })} placeholder="PT-101" /></Field>
          <p className="text-xs text-amber-700">Not from Pattern & Tooling: type the parts and cavities per mould.</p>
          {value.layout.map((l, i) => (
            <div key={i} className="flex gap-2">
              <Input value={l.part_no} onChange={(e) => setLine(i, { part_no: e.target.value })} placeholder="Part no. (PN-1001)" />
              <Input value={l.cavities} onChange={(e) => setLine(i, { cavities: e.target.value })} inputMode="numeric" className="w-24" aria-label="Cavities" />
              {value.layout.length > 1 && <Button type="button" tone="ghost" size="sm" onClick={() => set({ layout: value.layout.filter((_, j) => j !== i) })}>✕</Button>}
            </div>
          ))}
          {value.layout.length < 10 && <Button type="button" tone="outline" size="sm" onClick={() => set({ layout: [...value.layout, { part_no: "", cavities: "1" }] })}>Add a part</Button>}
        </div>
      )}
    </div>
  );
}

/** Estimated pieces preview: always labelled an estimate. */
export function EstimatePreview({ moulds, layout }: { moulds: string; layout: Cavity[] }) {
  const m = Number(moulds);
  if (!layout.length || !Number.isInteger(m) || m < 1) return null;
  return (
    <p className="rounded-md bg-muted px-3 py-2 text-xs">
      <span className="font-medium">Estimate (moulds × cavities): </span>
      {estimatePieces(m, layout).map((l) => `${l.part_no} ≈ ${l.estimated_pieces.toLocaleString()} pcs`).join(" · ")}
    </p>
  );
}
