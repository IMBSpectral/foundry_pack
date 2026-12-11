// Tonnage: how much metal went into the castings made from each heat. Pure logic, no database or network,
// shared by the browser (src/lib/tonnage.ts, the Tonnage page and the Overview) and the server
// (functions/summary.ts: the heats read API and the EC2 facts).
//
//   tonnes = moulds × cavities × casting weight ÷ 1000
//
// - moulds:   typed on each hourly entry ("Mould/Box"). One total for the parts picked on that entry.
// - cavities: pieces of a part in one mould, from Pattern & Tooling (03) approved layouts.
// - weight:   casting weight of one piece in kg from Product & Engineering (02): the gross (as cast) weight,
//             or the net weight when no gross weight is set.
// - grade:    the part's material code in Product & Engineering (02).
//
// Parts that are made together in one mould (a pattern whose layout has two or more parts, for example a left
// and a right hand) are one "unit": the entry's moulds are counted once for the unit, and each part of the
// unit counts those moulds. Other parts are a unit of their own. The moulds are shared equally between the
// units of an entry (remainder to the first).

type Row = Record<string, any>;

/** One entry as the tonnage needs it (src/lib/furnace.ts Entry, or a heat_entries row). */
export interface TonEntry { ts: string; furnace: string; part_no?: string | null; moulds?: number | null; heats?: number | null; heat_code?: string | null }

/** Part data from Product & Engineering. weight_kg = casting weight of one piece; null when not set. */
export interface PartInfo { part_no: string; description: string; grade: string; weight_kg: number | null }
/** A pattern from Pattern & Tooling. */
export interface PatternInfo { pattern_code: string; pair_group_id?: string | null; layout: { part_no: string; cavities: number }[] }

/** Part numbers are matched case-insensitively, ignoring spaces ("ab 12" = "AB12"). */
export const normPart = (s: unknown) => String(s ?? "").toUpperCase().replace(/\s+/g, "");

/** Parts made together in one mould: part -> unit code, unit code -> its parts. */
export interface PairIndex { codeOf: Map<string, string>; members: Map<string, string[]> }
export const emptyPairIndex = (): PairIndex => ({ codeOf: new Map(), members: new Map() });

/** The masters the calculation reads. Keys of the maps are normPart(part_no). */
export interface TonCtx {
  parts: Map<string, PartInfo>;
  /** cavities per mould; null when the approved layouts disagree; missing when the part is in no layout */
  cavities: Map<string, number | null>;
  pairs: PairIndex;
  /** customer of a part, for the by-customer view (optional) */
  customerOf?: (part: string) => string;
}

export const emptyCtx = (): TonCtx => ({ parts: new Map(), cavities: new Map(), pairs: emptyPairIndex() });

const posNum = (v: unknown): number | null => {
  const n = Number(v);
  return v !== null && v !== undefined && v !== "" && Number.isFinite(n) && n > 0 ? n : null;
};

/** Parts read API rows from 02 -> PartInfo by normPart. */
export function partsFromProduct(rows: Row[]): Map<string, PartInfo> {
  const m = new Map<string, PartInfo>();
  for (const r of rows ?? []) {
    const no = String(r?.part_no ?? "").trim();
    if (!no || m.has(normPart(no))) continue;
    m.set(normPart(no), {
      part_no: no,
      description: String(r.description ?? ""),
      grade: String(r.material_code ?? "").trim(),
      weight_kg: posNum(r.gross_wt) ?? posNum(r.net_wt),
    });
  }
  return m;
}

/** Cavities per part and the parts made together, from 03's approved patterns. */
export function fromPatterns(rows: PatternInfo[]): { cavities: Map<string, number | null>; pairs: PairIndex } {
  const cavities = new Map<string, number | null>();
  const pairs = emptyPairIndex();
  for (const p of rows ?? []) {
    const layout = Array.isArray(p?.layout) ? p.layout : [];
    const inThis = new Map<string, string>();
    for (const c of layout) {
      const no = String(c?.part_no ?? "").trim();
      const k = normPart(no);
      const n = Number(c?.cavities);
      if (!k || !Number.isInteger(n) || n < 1) continue;
      if (!inThis.has(k)) inThis.set(k, no);
      if (!cavities.has(k)) cavities.set(k, n);
      else if (cavities.get(k) !== n) cavities.set(k, null);
    }
    if (inThis.size < 2) continue;
    // A part already in an earlier pair group keeps that one.
    const ks = [...inThis.keys()].filter((k) => !pairs.codeOf.has(k)).sort();
    if (ks.length < 2) continue;
    const code = String(p.pair_group_id || `PG-${p.pattern_code}`).trim().toUpperCase();
    pairs.members.set(code, ks);
    for (const k of ks) pairs.codeOf.set(k, code);
  }
  return { cavities, pairs };
}

/** The selected parts grouped into units: parts made together are one unit, every other part is a unit of its own. */
export function unitsOf(pairs: PairIndex, picked: string[]): string[][] {
  const out: string[][] = [];
  for (const no of picked) {
    const code = pairs.codeOf.get(normPart(no));
    const at = code ? out.findIndex((u) => pairs.codeOf.get(normPart(u[0])) === code) : -1;
    if (at >= 0) out[at].push(no);
    else out.push([no]);
  }
  return out;
}

export const partsOfEntry = (partNo: unknown) => Array.from(new Set(String(partNo ?? "").split("|").map((p) => p.trim()).filter(Boolean)));

export interface Line {
  part: string;
  /** moulds that made this part */
  moulds: number;
  /** the unit's moulds, set on its first part only, so a pair counts once */
  unitMoulds: number;
  /** cavities used (1 when not known) */
  cavities: number;
  cavitiesKnown: boolean;
  /** pieces = moulds × cavities */
  pieces: number;
  /** tonnes: moulds × cavities × weight ÷ 1000 */
  primary: number;
  /** tonnes: moulds × weight ÷ 1000 (cavities ignored) */
  basic: number;
  hasWeight: boolean;
}

/** Tonnage lines of one entry. Parts with no weight get 0 t and are listed in `missing`; parts with no single cavity count in `noCavity`. */
export function entryLines(e: TonEntry, ctx: TonCtx): { lines: Line[]; missing: string[]; noCavity: string[]; moulds: number } {
  const parts = partsOfEntry(e.part_no);
  const moulds = Number(e.moulds) || 0;
  const out = { lines: [] as Line[], missing: [] as string[], noCavity: [] as string[], moulds: 0 };
  if (!parts.length || !(moulds > 0)) return out;
  const units = unitsOf(ctx.pairs, parts);
  const base = Math.floor(moulds / units.length);
  let extra = moulds - base * units.length;
  for (const u of units) {
    const boxes = base + (extra-- > 0 ? 1 : 0);
    if (!(boxes > 0)) continue;
    out.moulds += boxes;
    u.forEach((p, i) => {
      const k = normPart(p);
      const c = ctx.cavities.get(k);
      const cavitiesKnown = typeof c === "number" && c > 0;
      const cav = cavitiesKnown ? (c as number) : 1;
      if (!cavitiesKnown) out.noCavity.push(p);
      const w = ctx.parts.get(k)?.weight_kg ?? null;
      const hasWeight = !!w && w > 0;
      if (!hasWeight) out.missing.push(p);
      out.lines.push({
        part: p,
        moulds: boxes,
        unitMoulds: i === 0 ? boxes : 0,
        cavities: cav,
        cavitiesKnown,
        pieces: boxes * cav,
        primary: hasWeight ? (boxes * cav * (w as number)) / 1000 : 0,
        basic: hasWeight ? (boxes * (w as number)) / 1000 : 0,
        hasWeight,
      });
    });
  }
  return out;
}

export interface Bucket { primary: number; basic: number; pieces: number; moulds: number }
export interface TonnageResult {
  total: Bucket;
  /** moulds entered (a pair counts once) */
  moulds: number;
  /** pieces = moulds × cavities, for every part with moulds, weight or not */
  pieces: number;
  byDay: Map<string, Bucket>;
  byMonth: Map<string, Bucket>;
  byFurnace: Map<string, Bucket>;
  byPart: Map<string, Bucket>;
  byCustomer: Map<string, Bucket>;
  byGrade: Map<string, Bucket>;
  /** parts with moulds but no casting weight in Product & Engineering */
  missing: Set<string>;
  /** parts with moulds but no single cavity count in Pattern & Tooling (counted as 1 cavity) */
  noCavity: Set<string>;
}

const addTo = (m: Map<string, Bucket>, k: string, l: Line, perPart = false) => {
  const b = m.get(k) ?? { primary: 0, basic: 0, pieces: 0, moulds: 0 };
  b.moulds += perPart ? l.moulds : l.unitMoulds;
  b.pieces += l.pieces;
  b.primary += l.primary;
  b.basic += l.basic;
  m.set(k, b);
};

/** Day of an entry stamp. The pack's dashboards group by the calendar day of the stamp (src/lib/furnace.ts dayOf). */
const dayOfTs = (ts: string) => String(ts).slice(0, 10);

export function tonnageOf(entries: TonEntry[], ctx: TonCtx, dayOf: (ts: string) => string = dayOfTs): TonnageResult {
  const r: TonnageResult = {
    total: { primary: 0, basic: 0, pieces: 0, moulds: 0 }, moulds: 0, pieces: 0,
    byDay: new Map(), byMonth: new Map(), byFurnace: new Map(), byPart: new Map(), byCustomer: new Map(), byGrade: new Map(),
    missing: new Set(), noCavity: new Set(),
  };
  for (const e of entries) {
    const x = entryLines(e, ctx);
    r.moulds += x.moulds;
    x.missing.forEach((p) => r.missing.add(p));
    x.noCavity.forEach((p) => r.noCavity.add(p));
    const day = dayOf(e.ts);
    for (const l of x.lines) {
      r.pieces += l.pieces;
      r.total.pieces += l.pieces;
      r.total.moulds += l.unitMoulds;
      r.total.primary += l.primary;
      r.total.basic += l.basic;
      addTo(r.byDay, day, l);
      addTo(r.byMonth, day.slice(0, 7), l);
      addTo(r.byFurnace, String(e.furnace), l);
      addTo(r.byPart, l.part, l, true);
      addTo(r.byCustomer, ctx.customerOf?.(l.part) || "Not set", l);
      addTo(r.byGrade, ctx.parts.get(normPart(l.part))?.grade || "Not set", l);
    }
  }
  return r;
}

/** What one heat sends on the read API. Strict: weight_kg is null unless every part has a weight and one cavity count. */
export interface HeatTonnage {
  grade: string | null;
  weight_kg: number | null;
  moulds: number | null;
  pieces: number | null;
  /** parts of the heat with no weight, no single cavity count, or not in Product & Engineering */
  missing: string[];
}

export function heatTonnage(e: TonEntry, ctx: TonCtx | null): HeatTonnage {
  if (!ctx) return { grade: null, weight_kg: null, moulds: null, pieces: null, missing: [] };
  const parts = partsOfEntry(e.part_no);
  // One grade only when every part has the same material code (a heat is one melt; a mix means the masters disagree).
  const grades = [...new Set(parts.map((p) => ctx.parts.get(normPart(p))?.grade ?? ""))];
  const grade = grades.length === 1 && grades[0] ? grades[0] : null;
  const x = entryLines(e, ctx);
  const missing = Array.from(new Set([...x.missing, ...x.noCavity]));
  const known = x.lines.length > 0 && missing.length === 0;
  const kg = x.lines.reduce((a, l) => a + l.primary * 1000, 0);
  return {
    grade,
    weight_kg: known ? Math.round(kg * 10) / 10 : null,
    moulds: x.lines.length ? x.moulds : null,
    pieces: x.lines.length && x.noCavity.length === 0 ? x.lines.reduce((a, l) => a + l.pieces, 0) : null,
    missing,
  };
}

export const fmtT = (n: number) => `${n.toLocaleString("en-IN", { maximumFractionDigits: 2, minimumFractionDigits: n > 0 && n < 10 ? 2 : 0 })} t`;
