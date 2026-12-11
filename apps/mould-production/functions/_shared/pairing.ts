// Part pairing: one pattern plate can carry two (or more) different parts, for example a left-hand and a
// right-hand bracket, or 2 x A + 2 x B. One mould then makes a fixed number of pieces of each part.
//
// Where the pairing comes from:
//  - Pattern & Tooling (03), when linked: each approved layout with two or more parts is a pair group
//    (its Pair Group ID, PG-<pattern>), and the cavities per part come from the layout. These win.
//  - This app's own pairing list (table part_pairs), for parts that are on no approved layout in 03, or when 03
//    is not linked. A pair code joins at most MAX_PAIR parts here; codes starting "PG-" belong to 03.
//
// Used by the server (API, feeds) and by the screens. No database or network here, so it can be tested.

export const MAX_PAIR = 2;
export const MAX_CAVITY = 16;
/** Pair Group IDs are owned by Pattern & Tooling (03); a local code may not look like one. */
export const PATTERN_PREFIX = "PG-";

export type PairSource = "pattern" | "local";
export type PairStatus = "single" | "incomplete" | "paired";

/** Part numbers are matched case-insensitively after trimming (docs/CONTRACTS.md). */
export const partKey = (partNo: unknown) => String(partNo ?? "").trim().toUpperCase();

export const cleanCavity = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= MAX_CAVITY ? n : null;
};

export const cleanPairCode = (v: unknown): string => String(v ?? "").trim().replace(/\s+/g, " ").toUpperCase().slice(0, 30);

/** One row of this app's own pairing list (table part_pairs). */
export interface LocalPair { id?: string; part_no: string; cavity: number; pair_code: string }

export function toLocalPair(r: Record<string, any>): LocalPair {
  return { id: r.id ? String(r.id) : undefined, part_no: String(r.part_no ?? "").trim(), cavity: cleanCavity(r.cavity) ?? 1, pair_code: cleanPairCode(r.pair_code) };
}

/** An approved layout from Pattern & Tooling's `patterns` read. */
export interface PatternLayout { pattern_code: string; pair_group_id?: string | null; layout: { part_no: string; cavities: number }[] }

/** A part as the app knows it (local list or Product & Engineering). */
export interface KnownPart { part_no: string; part_name?: string; customer?: string }

export interface PartPairing {
  part_no: string;
  part_name: string;
  customers: string[];
  /** Pieces of this part in one mould; null when unknown or when its layouts disagree. */
  cavity: number | null;
  /** Pair code (03's Pair Group ID, or a local code); "" when the part is not paired. */
  pair: string;
  source: PairSource | null;
  /** Approved patterns in 03 that make this part. */
  patterns: string[];
  status: PairStatus;
  partners: string[];
  /** Why something about this part needs a look, in plain words. */
  note: string;
}

export interface PairGroup {
  pair_code: string;
  source: PairSource;
  patterns: string[];
  complete: boolean;
  /** Pieces per mould over all parts; null when a part's cavity is unknown. */
  total_cavities: number | null;
  parts: { part_no: string; part_name: string; cavity: number | null }[];
}

export interface Pairing {
  parts: PartPairing[];
  groups: PairGroup[];
  /** True when 03's layouts were used. */
  fromPattern: boolean;
}

const uniq = <T,>(a: T[]) => [...new Set(a)];
const byCode = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

/**
 * Works out cavity and pair for every part.
 * layouts: 03's approved layouts, or null when 03 is not linked or did not answer (then only the local list is used).
 */
export function resolvePairing(known: KnownPart[], local: LocalPair[], layouts: PatternLayout[] | null): Pairing {
  const info = new Map<string, PartPairing>();
  const get = (no: string) => {
    const k = partKey(no);
    let p = info.get(k);
    if (!p) {
      p = { part_no: no.trim(), part_name: "", customers: [], cavity: null, pair: "", source: null, patterns: [], status: "single", partners: [], note: "" };
      info.set(k, p);
    }
    return p;
  };
  for (const kp of known) {
    if (!partKey(kp.part_no)) continue;
    const p = get(kp.part_no);
    if (!p.part_name && kp.part_name) p.part_name = kp.part_name.trim();
    const c = (kp.customer ?? "").trim();
    if (c && !p.customers.includes(c)) p.customers.push(c);
  }

  // 1. Pattern & Tooling's layouts.
  const groups: PairGroup[] = [];
  const pairGroupsOf = new Map<string, string[]>();
  const cavs = new Map<string, number[]>();
  for (const l of layouts ?? []) {
    const lines = new Map<string, { part_no: string; cavities: number }>();
    for (const c of l.layout ?? []) {
      const k = partKey(c.part_no);
      const n = Number(c.cavities);
      if (!k || !Number.isInteger(n) || n < 1) continue;
      const had = lines.get(k);
      lines.set(k, { part_no: String(c.part_no).trim(), cavities: (had?.cavities ?? 0) + n });
    }
    if (!lines.size) continue;
    for (const [k, c] of lines) {
      const p = get(c.part_no);
      p.source = "pattern";
      if (!p.patterns.includes(l.pattern_code)) p.patterns.push(l.pattern_code);
      cavs.set(k, [...(cavs.get(k) ?? []), c.cavities]);
    }
    if (lines.size >= 2) {
      const code = cleanPairCode(l.pair_group_id || `${PATTERN_PREFIX}${l.pattern_code}`);
      for (const k of lines.keys()) pairGroupsOf.set(k, [...(pairGroupsOf.get(k) ?? []), code]);
      groups.push({
        pair_code: code,
        source: "pattern",
        patterns: [l.pattern_code],
        complete: true,
        total_cavities: [...lines.values()].reduce((s, c) => s + c.cavities, 0),
        parts: [...lines.values()].map((c) => ({ part_no: c.part_no, part_name: "", cavity: c.cavities })),
      });
    }
  }
  for (const [k, list] of cavs) {
    const p = info.get(k)!;
    const u = uniq(list);
    p.cavity = u.length === 1 ? u[0] : null;
    if (u.length > 1) p.note = `Its approved patterns have different cavities (${u.join(", ")}), so no estimate is made.`;
    const pg = uniq(pairGroupsOf.get(k) ?? []);
    if (pg.length === 1) p.pair = pg[0];
    else if (pg.length > 1) p.note = `It is on ${pg.length} pair patterns (${pg.join(", ")}). Choose its partner by hand in the hour.`;
  }

  // 2. This app's own pairing list, for parts not on any approved layout.
  const own = new Map<string, LocalPair>();
  for (const r of local) {
    const k = partKey(r.part_no);
    if (!k || own.has(k)) continue;
    own.set(k, r);
    const p = get(r.part_no);
    if (p.source === "pattern") {
      if (r.pair_code || r.cavity !== p.cavity) p.note = (p.note ? p.note + " " : "") + "This app's own cavity and pair for it are not used: Pattern & Tooling's layout is.";
      continue;
    }
    p.source = "local";
    p.cavity = r.cavity;
    p.pair = r.pair_code.startsWith(PATTERN_PREFIX) ? "" : r.pair_code;
  }
  const localGroups = new Map<string, string[]>();
  for (const [k, p] of info) if (p.source === "local" && p.pair) localGroups.set(p.pair, [...(localGroups.get(p.pair) ?? []), k]);
  for (const [code, keys] of localGroups) {
    const ps = keys.map((k) => info.get(k)!);
    groups.push({
      pair_code: code,
      source: "local",
      patterns: [],
      complete: ps.length >= 2,
      total_cavities: ps.every((p) => p.cavity !== null) ? ps.reduce((s, p) => s + (p.cavity ?? 0), 0) : null,
      parts: ps.map((p) => ({ part_no: p.part_no, part_name: p.part_name, cavity: p.cavity })),
    });
  }

  // 3. Status and partners.
  // Show each part number as the parts list writes it.
  for (const g of groups) {
    for (const x of g.parts) {
      const p = info.get(partKey(x.part_no));
      if (p) Object.assign(x, { part_no: p.part_no, part_name: p.part_name });
    }
  }
  const members = new Map<string, string[]>();
  for (const g of groups) members.set(g.pair_code, g.parts.map((x) => x.part_no));
  for (const p of info.values()) {
    if (!p.pair) continue;
    const m = members.get(p.pair) ?? [];
    p.partners = m.filter((x) => partKey(x) !== partKey(p.part_no));
    p.status = p.partners.length ? "paired" : "incomplete";
  }
  return {
    parts: [...info.values()].sort((a, b) => byCode(a.pair || "\uffff", b.pair || "\uffff") || byCode(a.part_no, b.part_no)),
    groups: groups.sort((a, b) => byCode(a.pair_code, b.pair_code)),
    fromPattern: layouts !== null,
  };
}

/** Pair code per part key, for the mould counts. Only complete pairs count. */
export function pairMap(p: Pairing): Map<string, string> {
  const done = new Set(p.groups.filter((g) => g.complete).map((g) => g.pair_code));
  const m = new Map<string, string>();
  for (const x of p.parts) if (x.pair && done.has(x.pair)) m.set(partKey(x.part_no), x.pair);
  return m;
}

/** Cavity per part key (known cavities only). */
export function cavityMap(p: Pairing): Map<string, number> {
  const m = new Map<string, number>();
  for (const x of p.parts) if (x.cavity !== null) m.set(partKey(x.part_no), x.cavity);
  return m;
}

/** The pair code when every part of an hour is in one pair (two or more parts), else "". */
export function hourPair(partNos: string[], pairOf: Map<string, string> | undefined): string {
  const nos = partNos.map((n) => n.trim()).filter(Boolean);
  if (nos.length < 2 || !pairOf) return "";
  const codes = nos.map((n) => pairOf.get(partKey(n)) ?? "");
  return codes[0] && codes.every((c) => c === codes[0]) ? codes[0] : "";
}

/** The parts to select when an operator picks one part: the part and the rest of its pair. */
export function pairSelection(partNo: string, pairing: Pairing): string[] {
  const k = partKey(partNo);
  const me = pairing.parts.find((x) => partKey(x.part_no) === k);
  if (!me?.pair || !pairMap(pairing).has(k)) return [partNo];
  return [partNo, ...pairing.parts.filter((x) => x.pair === me.pair && partKey(x.part_no) !== k).map((x) => x.part_no)];
}

/** Next free local code like PR-001, PR-002… */
export function nextPairCode(codes: string[]): string {
  let max = 0;
  for (const c of codes) {
    const m = /^PR-(\d+)$/.exec(c);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `PR-${String(max + 1).padStart(3, "0")}`;
}

/** Problem with giving `pair_code` to part `partNo` in the local list, or "" when it is fine. */
export function pairProblem(local: LocalPair[], partNo: string, pair_code: string): string {
  if (!pair_code) return "";
  if (pair_code.startsWith(PATTERN_PREFIX)) return `Codes starting ${PATTERN_PREFIX} are Pair Group IDs from Pattern & Tooling. Use another code, for example PR-001.`;
  const own = partKey(partNo);
  const others = new Set(local.filter((r) => r.pair_code === pair_code && partKey(r.part_no) !== own).map((r) => partKey(r.part_no)));
  return others.size >= MAX_PAIR ? `Pair ${pair_code} already has ${others.size} parts. A pair holds at most ${MAX_PAIR} parts.` : "";
}

// ---- pair-wise production ----

type Row = Record<string, any>;

export interface PairTotal {
  pair_code: string;
  source: PairSource;
  /** Moulds made with the pair running together. */
  moulds: number;
  hours: number;
  /** Pieces per mould of the whole pair; null when a cavity is unknown. */
  total_cavities: number | null;
  /** Estimated pieces from the moulds made together (moulds x total cavities); null when a cavity is unknown. */
  pair_pieces: number | null;
  /** Per part, over every hour it ran (together, alone or with another part). */
  parts: { part_no: string; cavity: number | null; moulds: number; estimated_pieces: number | null }[];
  /** Estimated pieces of all parts over every hour they ran; null when a cavity is unknown. */
  estimated_pieces: number | null;
  /** Largest minus smallest estimated pieces between the parts (balance check); null when unknown. */
  pieces_gap: number | null;
}

/**
 * Pair-wise totals from hourly entries. `moulds` counts only hours where the whole pair ran together; each part's
 * moulds also include hours where it ran alone or with another part (same rules as aggregatePartMoulds), so the
 * balance between the parts shows.
 */
export function pairTotals(rows: Row[], pairing: Pairing, partMoulds: Map<string, number>): PairTotal[] {
  const pairOf = pairMap(pairing);
  const out = new Map<string, PairTotal>();
  for (const g of pairing.groups) {
    if (!g.complete) continue;
    out.set(g.pair_code, {
      pair_code: g.pair_code,
      source: g.source,
      moulds: 0,
      hours: 0,
      total_cavities: g.total_cavities,
      pair_pieces: null,
      parts: g.parts.map((x) => {
        const m = partMoulds.get(partKey(x.part_no)) ?? 0;
        return { part_no: x.part_no, cavity: x.cavity, moulds: m, estimated_pieces: x.cavity === null ? null : m * x.cavity };
      }),
      estimated_pieces: null,
      pieces_gap: null,
    });
  }
  for (const r of rows) {
    const m = Number(r.moulds) || 0;
    if (m <= 0) continue;
    const code = hourPair(String(r.part_no ?? "").split(" | "), pairOf);
    const t = code ? out.get(code) : undefined;
    if (!t) continue;
    t.moulds += m;
    t.hours += 1;
  }
  for (const t of out.values()) {
    t.pair_pieces = t.total_cavities === null ? null : t.moulds * t.total_cavities;
    const pcs = t.parts.map((x) => x.estimated_pieces);
    if (pcs.every((x): x is number => x !== null)) {
      t.estimated_pieces = pcs.reduce((a, b) => a + b, 0);
      t.pieces_gap = pcs.length ? Math.max(...pcs) - Math.min(...pcs) : 0;
    }
  }
  return [...out.values()].sort((a, b) => b.moulds - a.moulds || byCode(a.pair_code, b.pair_code));
}
