// Pattern & Tooling Management (Foundry OS app 03): approved mould configuration, cavity count and
// part/pair relationships, plus where each pattern is, its condition, repairs and life.
// Shared by the server function and the app. No imports.
//
// Owns: Pattern ID and Pair Group ID. Part numbers come from Product & Engineering (app 02).
// Moulding (06) and Pouring (10) read approved layouts to know the pieces per mould of each part.

export const PERMS = [
  { key: "patterns.view", label: "See patterns, layouts and history", group: "Patterns" },
  { key: "patterns.edit", label: "Add patterns and propose layout changes", group: "Patterns" },
  { key: "patterns.approve", label: "Approve or reject layout changes, retire patterns", group: "Patterns" },
  { key: "tooling.log", label: "Log repairs, damage, moves and mould cycles", group: "Tooling" },
];

export const ROLES = [
  { key: "manager", name: "Tooling manager", permissions: ["patterns.view", "patterns.edit", "patterns.approve", "tooling.log", "admin.audit"] },
  { key: "engineer", name: "Pattern engineer", permissions: ["patterns.view", "patterns.edit", "tooling.log"] },
  { key: "shop", name: "Pattern shop", permissions: ["patterns.view", "tooling.log"] },
  { key: "viewer", name: "Viewer", permissions: ["patterns.view"] },
];

export const SETTINGS: Record<string, string> = {
  rev_scheme: "letters",
  four_eyes: "1",
  locations: "Pattern store, Moulding line, Pattern shop, Outside repair",
  /** "1": a layout can only be approved when every part is approved in Product & Engineering. */
  require_approved_parts: "1",
};

export const PATTERN_TYPES = ["Match plate", "Cope & drag", "Loose pattern", "Core box", "Other"] as const;
export const PATTERN_MATERIALS = ["Aluminium", "Cast iron", "Steel", "Resin", "Wood", "Other"] as const;
export const CONDITIONS = ["available", "in_use", "repair", "hold", "retired"] as const;
export type Condition = (typeof CONDITIONS)[number];
export const CONDITION_LABEL: Record<Condition, string> = { available: "Available", in_use: "In use", repair: "Under repair", hold: "On hold", retired: "Retired" };
export const EVENT_KINDS = ["repair", "damage", "inspection", "cycles", "move", "condition"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];
export const EVENT_LABEL: Record<EventKind, string> = { repair: "Repair", damage: "Damage", inspection: "Inspection", cycles: "Mould cycles", move: "Moved", condition: "Condition changed" };

export type Cavity = { part_no: string; cavities: number };
/** The controlled part of a pattern: what an approval covers. */
export interface PatternData {
  description: string;
  pattern_type: string;
  material: string;
  flask_size: string;
  layout: Cavity[];
  gating: string;
  life_limit: number | null;
  warn_pct: number;
}
export const PATTERN_FIELDS: (keyof PatternData)[] = ["description", "pattern_type", "material", "flask_size", "layout", "gating", "life_limit", "warn_pct"];
export const JSON_FIELDS: (keyof PatternData)[] = ["layout"];
export const FIELD_LABELS: Record<keyof PatternData, string> = {
  description: "Description",
  pattern_type: "Pattern type",
  material: "Pattern material",
  flask_size: "Flask / box size",
  layout: "Cavity layout",
  gating: "Gating & risering",
  life_limit: "Life (moulds)",
  warn_pct: "Warn at % of life",
};

class InputError extends Error {
  status = 400;
}
const bad = (m: string) => new InputError(m);
const str = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);

export function cleanCode(v: unknown, label = "Pattern code"): string {
  const s = str(v, 40).replace(/\s+/g, " ");
  if (!s) throw bad(`${label} is required.`);
  if (!/^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/.test(s)) throw bad(`${label} can only use letters, digits, spaces and . _ / -`);
  return s;
}
export const codeKey = (s: string) => s.trim().toUpperCase();

/** Cavity layout: one line per part, cavities 1–200, a part only once. */
export function cleanLayout(v: unknown): Cavity[] {
  const out: Cavity[] = [];
  const seen = new Set<string>();
  for (const x of (Array.isArray(v) ? v : []).slice(0, 50)) {
    const part_no = str((x as Cavity)?.part_no, 60);
    if (!part_no) continue;
    const n = Number((x as Cavity)?.cavities);
    if (!Number.isInteger(n) || n < 1 || n > 200) throw bad(`Cavities for ${part_no} must be a whole number from 1 to 200.`);
    const k = part_no.toUpperCase();
    if (seen.has(k)) throw bad(`${part_no} is listed twice. Put all its cavities on one line.`);
    seen.add(k);
    out.push({ part_no, cavities: n });
  }
  return out;
}

export function cleanPatternData(v: Record<string, unknown>): PatternData {
  const life = v.life_limit === null || v.life_limit === undefined || String(v.life_limit).trim() === "" ? null : Number(v.life_limit);
  if (life !== null && (!Number.isInteger(life) || life < 1 || life > 100_000_000)) throw bad("Life must be a whole number of moulds.");
  const warn = v.warn_pct === undefined || String(v.warn_pct).trim() === "" ? 80 : Number(v.warn_pct);
  if (!Number.isInteger(warn) || warn < 10 || warn > 100) throw bad("Warn at must be a whole percentage from 10 to 100.");
  const d: PatternData = {
    description: str(v.description, 200),
    pattern_type: str(v.pattern_type, 40) || PATTERN_TYPES[0],
    material: str(v.material, 40),
    flask_size: str(v.flask_size, 60),
    layout: cleanLayout(v.layout),
    gating: str(v.gating, 2000),
    life_limit: life,
    warn_pct: warn,
  };
  if (!d.description) throw bad("Description is required.");
  return d;
}

/** What must be in place before a layout is approved. */
export function approvalGaps(d: PatternData): string[] {
  const g: string[] = [];
  if (!d.layout.length) g.push("at least one part in the cavity layout");
  if (!d.flask_size) g.push("flask / box size");
  return g;
}

/** Pieces per mould for each part in a layout. */
export const piecesPerMould = (layout: Cavity[]) => Object.fromEntries(layout.map((c) => [c.part_no, c.cavities]));
export const totalCavities = (layout: Cavity[]) => layout.reduce((s, c) => s + c.cavities, 0);
/** A layout with two or more different parts is a pair group; its id is owned by this module. */
export const pairGroupId = (code: string, layout: Cavity[]) => (layout.length >= 2 ? `PG-${code}` : null);

/** Share of life used (0–100+), or null when no life is set. */
export function lifeUsed(cycles: number, life: number | null): number | null {
  if (!life) return null;
  return Math.round((cycles / life) * 1000) / 10;
}
export type LifeTone = "good" | "warn" | "bad" | null;
export function lifeTone(cycles: number, life: number | null, warnPct: number): LifeTone {
  const used = lifeUsed(cycles, life);
  if (used === null) return null;
  if (used >= 100) return "bad";
  if (used >= warnPct) return "warn";
  return "good";
}

export const parseList = (s: string | undefined) => [...new Set(String(s ?? "").split(",").map((x) => x.trim()).filter(Boolean))].slice(0, 50);
