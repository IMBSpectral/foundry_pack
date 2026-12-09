// Product & Engineering Master (Foundry OS app 02): the approved technical definition of every component.
// Shared by the server function and the app. No imports.
//
// Owns: Part Number, material grades, drawings, weights, process route, quality spec, customer part numbers.
// Other modules read approved parts through the read API (functions/api.ts, READ_API_KEY) and never create parts.
//
// Change control: a part is edited as a draft revision. Approving the draft makes it the part's current
// revision; until then the approved values stay what every other module sees.

export const PERMS = [
  { key: "parts.view", label: "See parts, materials and drawings", group: "Parts" },
  { key: "parts.edit", label: "Add parts and propose changes", group: "Parts" },
  { key: "parts.approve", label: "Approve or reject changes, make parts obsolete", group: "Parts" },
  { key: "materials.edit", label: "Add and edit material grades", group: "Materials" },
  { key: "drawings.edit", label: "Add drawings and customer part numbers", group: "Parts" },
];

export const ROLES = [
  { key: "manager", name: "Engineering manager", permissions: ["parts.view", "parts.edit", "parts.approve", "materials.edit", "drawings.edit", "admin.audit"] },
  { key: "engineer", name: "Engineer", permissions: ["parts.view", "parts.edit", "materials.edit", "drawings.edit"] },
  { key: "viewer", name: "Viewer", permissions: ["parts.view"] },
];

export const SETTINGS: Record<string, string> = {
  categories: "General",
  rev_scheme: "letters",
  four_eyes: "1",
  weight_unit: "kg",
};

export const TABLES = ["parts", "part_revisions", "materials", "drawings", "customer_parts"];

/** The operations a part can go through, in plant order (Foundry OS apps 06–17). */
export const ROUTE_OPS = [
  { key: "moulding", label: "Moulding" },
  { key: "core", label: "Core making" },
  { key: "melting", label: "Melting" },
  { key: "pouring", label: "Pouring" },
  { key: "shakeout", label: "Shakeout & recovery" },
  { key: "fettling", label: "Fettling" },
  { key: "shot_blasting", label: "Shot blasting" },
  { key: "heat_treatment", label: "Heat treatment" },
  { key: "machining", label: "Machining" },
  { key: "ndt", label: "NDT" },
  { key: "final_inspection", label: "Final inspection" },
  { key: "packing_dispatch", label: "Packing & dispatch" },
] as const;
export type RouteOp = (typeof ROUTE_OPS)[number]["key"];
export type RouteStep = { op: RouteOp; outsourced: boolean; note: string };
export const DEFAULT_ROUTE: RouteStep[] = ["moulding", "melting", "pouring", "shakeout", "fettling", "shot_blasting", "final_inspection", "packing_dispatch"].map((op) => ({
  op: op as RouteOp,
  outsourced: false,
  note: "",
}));

export const MATERIAL_FAMILIES = ["Grey iron", "SG iron", "Malleable iron", "Steel", "Alloy steel", "Stainless steel", "Other"] as const;
export const ELEMENTS = ["C", "Si", "Mn", "P", "S", "Cr", "Ni", "Mo", "Cu", "Mg", "Al", "V"] as const;
export type Limits = { min: number | null; max: number | null };
export type Chemistry = Partial<Record<(typeof ELEMENTS)[number], Limits>>;
export type Mechanical = { tensile_min: number | null; yield_min: number | null; elongation_min: number | null; hardness_min: number | null; hardness_max: number | null; hardness_unit: string };
export const EMPTY_MECH: Mechanical = { tensile_min: null, yield_min: null, elongation_min: null, hardness_min: null, hardness_max: null, hardness_unit: "HB" };

export type QualityItem = { characteristic: string; method: string; min: number | null; max: number | null; unit: string; frequency: string };

/** The part fields that change control covers. */
export interface PartData {
  description: string;
  category: string;
  material_code: string;
  net_wt: number | null;
  gross_wt: number | null;
  target_wt: number | null;
  route: RouteStep[];
  quality: QualityItem[];
  spec_notes: string;
}
export const PART_FIELDS: (keyof PartData)[] = ["description", "category", "material_code", "net_wt", "gross_wt", "target_wt", "route", "quality", "spec_notes"];
export const FIELD_LABELS: Record<keyof PartData, string> = {
  description: "Description",
  category: "Category",
  material_code: "Material grade",
  net_wt: "Net weight",
  gross_wt: "Gross casting weight",
  target_wt: "Target weight",
  route: "Process route",
  quality: "Quality spec",
  spec_notes: "Technical notes",
};

export type PartStatus = "draft" | "approved" | "obsolete";
export type RevStatus = "draft" | "approved" | "superseded" | "rejected";

class InputError extends Error {
  status = 400;
}
const bad = (m: string) => new InputError(m);

const str = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);
function num(v: unknown, label: string, min = 0, max = 1_000_000): number | null {
  if (v === null || v === undefined || String(v).trim() === "") return null;
  const n = Number(String(v).trim());
  if (!Number.isFinite(n) || n < min || n > max) throw bad(`${label} must be a number from ${min} to ${max}.`);
  return Math.round(n * 1000) / 1000;
}

/** Part numbers: letters, digits and - _ / . space; kept as typed, compared case-insensitively. */
export function cleanPartNo(v: unknown): string {
  const s = str(v, 60).replace(/\s+/g, " ");
  if (!s) throw bad("Part number is required.");
  if (!/^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/.test(s)) throw bad("Part number can only use letters, digits, spaces and . _ / -");
  return s;
}
export const partKey = (partNo: string) => partNo.trim().toUpperCase();

export function cleanRoute(v: unknown): RouteStep[] {
  const keys = new Set<string>(ROUTE_OPS.map((o) => o.key));
  const seen = new Set<string>();
  const out: RouteStep[] = [];
  for (const s of Array.isArray(v) ? v : []) {
    const op = String((s as RouteStep)?.op ?? "");
    if (!keys.has(op) || seen.has(op)) continue;
    seen.add(op);
    out.push({ op: op as RouteOp, outsourced: !!(s as RouteStep).outsourced, note: str((s as RouteStep).note, 200) });
  }
  return out;
}

export function cleanQuality(v: unknown): QualityItem[] {
  const out: QualityItem[] = [];
  for (const q of (Array.isArray(v) ? v : []).slice(0, 100)) {
    const characteristic = str(q?.characteristic, 120);
    if (!characteristic) continue;
    const min = num(q?.min, `${characteristic} minimum`, -1e9, 1e9);
    const max = num(q?.max, `${characteristic} maximum`, -1e9, 1e9);
    if (min !== null && max !== null && min > max) throw bad(`${characteristic}: the minimum is above the maximum.`);
    out.push({ characteristic, method: str(q?.method, 80), min, max, unit: str(q?.unit, 20), frequency: str(q?.frequency, 80) });
  }
  return out;
}

export function cleanPartData(v: Record<string, unknown>, categories: string[]): PartData {
  const category = str(v.category, 60) || categories[0] || "General";
  if (categories.length && !categories.includes(category)) throw bad(`Category must be one of: ${categories.join(", ")}.`);
  const d: PartData = {
    description: str(v.description, 200),
    category,
    material_code: str(v.material_code, 40),
    net_wt: num(v.net_wt, "Net weight"),
    gross_wt: num(v.gross_wt, "Gross casting weight"),
    target_wt: num(v.target_wt, "Target weight"),
    route: cleanRoute(v.route),
    quality: cleanQuality(v.quality),
    spec_notes: str(v.spec_notes, 4000),
  };
  if (!d.description) throw bad("Description is required.");
  if (d.net_wt !== null && d.gross_wt !== null && d.gross_wt < d.net_wt) throw bad("Gross casting weight can't be less than the net weight.");
  return d;
}

/** What an approver must have before a part can be approved. */
export function approvalGaps(d: PartData): string[] {
  const gaps: string[] = [];
  if (!d.material_code) gaps.push("material grade");
  if (d.net_wt === null) gaps.push("net weight");
  if (d.gross_wt === null) gaps.push("gross casting weight");
  if (!d.route.length) gaps.push("process route");
  return gaps;
}

export function cleanLimits(v: unknown): Chemistry {
  const out: Chemistry = {};
  for (const el of ELEMENTS) {
    const l = (v as Record<string, Limits> | undefined)?.[el];
    if (!l) continue;
    const min = num(l.min, `${el} minimum`, 0, 100);
    const max = num(l.max, `${el} maximum`, 0, 100);
    if (min === null && max === null) continue;
    if (min !== null && max !== null && min > max) throw bad(`${el}: the minimum is above the maximum.`);
    out[el] = { min, max };
  }
  return out;
}

export function cleanMechanical(v: unknown): Mechanical {
  const m = (v ?? {}) as Record<string, unknown>;
  const r: Mechanical = {
    tensile_min: num(m.tensile_min, "Tensile strength", 0, 5000),
    yield_min: num(m.yield_min, "Yield strength", 0, 5000),
    elongation_min: num(m.elongation_min, "Elongation", 0, 100),
    hardness_min: num(m.hardness_min, "Hardness minimum", 0, 2000),
    hardness_max: num(m.hardness_max, "Hardness maximum", 0, 2000),
    hardness_unit: str(m.hardness_unit, 10) || "HB",
  };
  if (r.hardness_min !== null && r.hardness_max !== null && r.hardness_min > r.hardness_max) throw bad("Hardness: the minimum is above the maximum.");
  return r;
}

/** The revision after `rev`: A, B … Z, AA, AB … (letters) or 1, 2, 3 … (numbers). The first is A or 1. */
export function nextRev(rev: string, scheme: string): string {
  if (scheme === "numbers") {
    const n = Number(rev);
    return String(Number.isInteger(n) && n > 0 ? n + 1 : 1);
  }
  if (!/^[A-Z]+$/.test(rev)) return "A";
  const chars = rev.split("");
  let i = chars.length - 1;
  while (i >= 0) {
    if (chars[i] !== "Z") {
      chars[i] = String.fromCharCode(chars[i].charCodeAt(0) + 1);
      return chars.join("");
    }
    chars[i] = "A";
    i--;
  }
  return "A" + chars.join("");
}

/** Fields that differ between two versions of a part, for the revision history. */
export function changedFields(a: Partial<PartData> | null, b: PartData): (keyof PartData)[] {
  if (!a) return [...PART_FIELDS];
  return PART_FIELDS.filter((f) => JSON.stringify(a[f] ?? null) !== JSON.stringify(b[f] ?? null));
}

export function parseCategories(s: string | undefined): string[] {
  return [...new Set(String(s ?? "").split(",").map((x) => x.trim()).filter(Boolean))].slice(0, 50);
}

/** Rows from pasted CSV/TSV (first line = headers). Handles quotes. */
export function parseTable(textIn: string): Record<string, string>[] {
  const lines = textIn.replace(/\r/g, "").split("\n").filter((l) => l.trim());
  if (lines.length < 2) return [];
  const sep = lines[0].includes("\t") ? "\t" : ",";
  const split = (line: string) => {
    const out: string[] = [];
    let cur = "";
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (quoted) {
        if (c === '"' && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else if (c === '"') quoted = false;
        else cur += c;
      } else if (c === '"') quoted = true;
      else if (c === sep) {
        out.push(cur);
        cur = "";
      } else cur += c;
    }
    out.push(cur);
    return out.map((x) => x.trim());
  };
  const head = split(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""));
  return lines.slice(1, 2001).map((l) => {
    const cells = split(l);
    return Object.fromEntries(head.map((h, i) => [h, cells[i] ?? ""]));
  });
}
