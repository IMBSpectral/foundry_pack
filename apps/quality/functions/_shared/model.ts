// Quality & NDT (Foundry OS app 14): inspection lots. A casting lot is inspected at a stage (after fettling, after
// heat treatment, after machining, or final); each inspection lot records pieces inspected, accepted / rejected /
// rework counts, defects, NDT tests, a disposition and the inspector. A manager releases (approves) the
// disposition; only released lots count toward accepted pieces. Shared by the server function and the app. No imports.
//
// Owns: Inspection Lot ID (IL-YYYYMMDD-###). Reads Shakeout & Recovery (11), Fettling (12), Heat Treatment (13),
// Machining (15), Product & Engineering (02) and Finished Goods & Dispatch (17); every link is optional.
//
// Quantities: pieces available to inspect at a stage = pieces out of that stage, less pieces already inspected at
// that stage (rework pieces come back to be inspected again). Accepted pieces are a separate quantity from recovered,
// cleaned, heat-treated or machined pieces. Part numbers are identifiers and are never summed.

export const PERMS = [
  { key: "quality.view", label: "See inspection lots, defects and analytics", group: "Quality" },
  { key: "quality.edit", label: "Record and edit inspection lots", group: "Quality" },
  { key: "quality.approve", label: "Release (approve) dispositions, reopen and delete inspection lots", group: "Quality" },
];

export const ROLES = [
  { key: "manager", name: "Quality manager", permissions: ["quality.view", "quality.edit", "quality.approve", "admin.audit"] },
  { key: "user", name: "Inspector", permissions: ["quality.view", "quality.edit"] },
  { key: "viewer", name: "Viewer", permissions: ["quality.view"] },
];

export const STAGES = ["after_fettling", "after_treatment", "after_machining", "final"] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABEL: Record<Stage, string> = { after_fettling: "After fettling", after_treatment: "After heat treatment", after_machining: "After machining", final: "Final" };

export const NDT_METHODS = ["visual", "dimensional", "MPI", "DPT", "UT", "RT", "hardness"] as const;
export type NdtMethod = (typeof NDT_METHODS)[number];
export const NDT_LABEL: Record<NdtMethod, string> = { visual: "Visual", dimensional: "Dimensional", MPI: "MPI (magnetic particle)", DPT: "DPT (dye penetrant)", UT: "UT (ultrasonic)", RT: "RT (radiography)", hardness: "Hardness" };
export const NDT_RESULTS = ["pass", "fail", "pending"] as const;
export type NdtResult = (typeof NDT_RESULTS)[number];

export const DISPOSITIONS = ["accepted", "rejected", "partial", "hold"] as const;
export type Disposition = (typeof DISPOSITIONS)[number];
export const DISPOSITION_LABEL: Record<Disposition, string> = { accepted: "Accepted", rejected: "Rejected", partial: "Partial", hold: "Hold" };

export type DefectCode = { code: string; description: string; category: string };
export const DEFAULT_DEFECTS: DefectCode[] = [
  { code: "BH", description: "Blow hole", category: "Gas" },
  { code: "PH", description: "Pin holes", category: "Gas" },
  { code: "SH", description: "Shrinkage", category: "Shrinkage" },
  { code: "SI", description: "Sand inclusion", category: "Inclusion" },
  { code: "SL", description: "Slag inclusion", category: "Inclusion" },
  { code: "CS", description: "Cold shut", category: "Pouring" },
  { code: "MR", description: "Misrun", category: "Pouring" },
  { code: "CR", description: "Crack", category: "Crack" },
  { code: "MS", description: "Mould shift", category: "Moulding" },
  { code: "DIM", description: "Dimension out of tolerance", category: "Dimensional" },
  { code: "HD", description: "Hardness out of range", category: "Metallurgy" },
  { code: "OT", description: "Other", category: "Other" },
];

export const SETTINGS: Record<string, string> = {
  /** The plant's production day starts at this hour (0–23): 7 means a day runs 07:00–07:00. */
  day_start_hour: "7",
  /** The plant's time zone as minutes ahead of UTC (330 = India). */
  tz: "330",
  /** Defect codes (JSON list of {code, description, category}). */
  defect_codes: JSON.stringify(DEFAULT_DEFECTS),
  /** "1": the person who releases an inspection lot can't be the one who recorded or last changed it. */
  four_eyes: "1",
  /** Stages whose released accepted pieces can go to Finished Goods (comma separated stage keys). */
  fg_stages: "final",
  /** How many days of casting lots the inspection queue looks at (1–92). */
  lot_days: "30",
  /** "1": lots must come from Shakeout & Recovery (no typed lots). */
  require_lot_link: "0",
  /** "1": historic entry for go-live data migration. Admins may give an earlier release date (never before the inspection). */
  allow_backdate: "0",
};

export const LIMITS = { pieces: 100_000, defects: 30, ndt: 20, rangeDays: 92 };

class InputError extends Error {
  status = 400;
}
const bad = (m: string) => new InputError(m);
const str = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);
const blank = (v: unknown) => v === undefined || v === null || String(v).trim() === "";

/** Lot IDs, part numbers, defect codes, report numbers: letters, digits, spaces and . _ / - */
export function cleanCode(v: unknown, label = "Code", max = 60): string {
  const s = str(v, max).replace(/\s+/g, " ");
  if (!s) throw bad(`${label} is required.`);
  if (!/^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/.test(s)) throw bad(`${label} can only use letters, digits, spaces and . _ / -`);
  return s;
}
/** Identifiers are matched case-insensitively after trimming. */
export const codeKey = (s: string) => String(s ?? "").trim().toUpperCase();

/** A whole number within limits; null when optional and empty. */
export function cleanInt(v: unknown, label: string, min: number, max: number, optional = false): number | null {
  if (blank(v)) {
    if (optional) return null;
    throw bad(`${label} is required.`);
  }
  const n = Number(String(v).trim());
  if (!Number.isInteger(n)) throw bad(`${label} must be a whole number.`);
  if (n < min || n > max) throw bad(`${label} must be from ${min} to ${max}.`);
  return n;
}
export const parseList = (s: string | undefined) => [...new Set(String(s ?? "").split(",").map((x) => x.trim()).filter(Boolean))].slice(0, 50);
export const isStage = (v: unknown): v is Stage => STAGES.includes(v as Stage);
export function cleanStage(v: unknown): Stage {
  if (!isStage(v)) throw bad(`Stage must be one of: ${STAGES.map((s) => STAGE_LABEL[s]).join(", ")}.`);
  return v;
}
/** The stages in Settings whose accepted pieces can go to Finished Goods (default: final). */
export function fgStagesOf(settings: Record<string, string | undefined>): Stage[] {
  const l = parseList(settings.fg_stages).filter(isStage);
  return l.length ? l : ["final"];
}

// ---- defect codes ----
export function cleanDefectCodes(v: unknown): DefectCode[] {
  let list: unknown = v;
  if (typeof v === "string") {
    try {
      list = JSON.parse(v);
    } catch {
      throw bad("The defect codes aren't a valid list.");
    }
  }
  if (!Array.isArray(list)) throw bad("The defect codes aren't a valid list.");
  const out: DefectCode[] = [];
  const seen = new Set<string>();
  for (const x of list.slice(0, 200) as Record<string, unknown>[]) {
    if (blank(x?.code)) continue;
    const code = cleanCode(x.code, "Defect code", 20);
    const k = codeKey(code);
    if (seen.has(k)) throw bad(`Defect code ${code} is listed twice.`);
    seen.add(k);
    const description = str(x.description, 80);
    if (!description) throw bad(`Defect code ${code} needs a description.`);
    out.push({ code, description, category: str(x.category, 40) });
  }
  if (!out.length) throw bad("Keep at least one defect code.");
  return out;
}
export function defectCodesOf(settings: Record<string, string | undefined>): DefectCode[] {
  try {
    return cleanDefectCodes(settings.defect_codes ?? "");
  } catch {
    return DEFAULT_DEFECTS;
  }
}

// ---- dates and the production day (same helpers as Pouring) ----
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export function isDate(v: unknown): v is string {
  if (typeof v !== "string" || !DATE_RE.test(v)) return false;
  const d = new Date(v + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}
export function cleanDate(v: unknown, label = "Date"): string {
  const s = str(v, 10);
  if (!isDate(s)) throw bad(`${label} must be a date (YYYY-MM-DD).`);
  return s;
}
export function addDays(date: string, n: number): string {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86_400_000);
export function dayConfig(settings: Record<string, string | undefined>) {
  const h = Number(settings.day_start_hour);
  const tz = Number(settings.tz);
  return { startHour: Number.isInteger(h) && h >= 0 && h <= 23 ? h : 7, tz: Number.isInteger(tz) && tz >= -720 && tz <= 840 ? tz : 330 };
}
/** The production date an instant belongs to (06:59 on 10 Dec is still 9 Dec with a 07:00 start). */
export function productionDate(atMs: number, tzMinutes = 330, startHour = 7): string {
  return new Date(atMs + tzMinutes * 60_000 - startHour * 3_600_000).toISOString().slice(0, 10);
}
export function cleanRange(fromIn: unknown, toIn: unknown, today: string, max = LIMITS.rangeDays) {
  const to = blank(toIn) ? today : cleanDate(toIn, "To");
  const from = blank(fromIn) ? to : cleanDate(fromIn, "From");
  if (from > to) throw bad("From must be on or before To.");
  if (daysBetween(from, to) >= max) throw bad(`Pick at most ${max} days.`);
  return { from, to };
}
/** Next ID for a production date: <prefix>-YYYYMMDD-001, -002 … */
export function nextId(prefix: string, date: string, existing: string[]): string {
  const p = `${prefix}-${date.replace(/-/g, "")}-`;
  let max = 0;
  for (const id of existing) {
    if (!id?.startsWith(p)) continue;
    const n = Number(id.slice(p.length));
    if (Number.isInteger(n) && n > max) max = n;
  }
  return p + String(max + 1).padStart(3, "0");
}
export const nextInspectionId = (date: string, existing: string[]) => nextId("IL", date, existing);

// ---- counts and disposition ----
export type Counts = { pieces_inspected: number; accepted: number; rejected: number; rework: number };
/** Pieces inspected and the split: accepted + rejected + rework must equal pieces inspected. */
export function cleanCounts(v: Record<string, unknown>): Counts {
  const pieces_inspected = cleanInt(v.pieces_inspected, "Pieces inspected", 1, LIMITS.pieces) as number;
  const accepted = cleanInt(v.accepted, "Accepted", 0, LIMITS.pieces, true) ?? 0;
  const rejected = cleanInt(v.rejected, "Rejected", 0, LIMITS.pieces, true) ?? 0;
  const rework = cleanInt(v.rework, "Rework", 0, LIMITS.pieces, true) ?? 0;
  if (accepted + rejected + rework !== pieces_inspected)
    throw bad(`Accepted (${accepted}) + rejected (${rejected}) + rework (${rework}) = ${accepted + rejected + rework}, but ${pieces_inspected} piece(s) were inspected. They must match.`);
  return { pieces_inspected, accepted, rejected, rework };
}
/** The disposition the counts point to. */
export function suggestDisposition(c: Counts): Disposition {
  if (c.accepted === c.pieces_inspected) return "accepted";
  if (c.accepted === 0 && c.rework === 0) return "rejected";
  return "partial";
}
/** Check the disposition fits the counts. Hold fits anything (the decision is pending). */
export function cleanDisposition(v: unknown, c: Counts): Disposition {
  const d = String(v ?? "") as Disposition;
  if (!DISPOSITIONS.includes(d)) throw bad(`Disposition must be one of: ${DISPOSITIONS.join(", ")}.`);
  if (d === "accepted" && c.accepted !== c.pieces_inspected) throw bad("Accepted means every inspected piece was accepted. Use partial when some were rejected or sent for rework.");
  if (d === "rejected" && c.accepted > 0) throw bad("Rejected means no piece was accepted. Use partial when some were accepted.");
  if (d === "partial" && (c.accepted === 0 || c.accepted === c.pieces_inspected)) throw bad("Partial means some pieces were accepted and some weren't.");
  return d;
}
/** Accepted pieces that count: only released lots whose disposition is accepted or partial. */
export const countedAccepted = (i: { status: string; disposition: string; accepted: number }) => (i.status === "released" && (i.disposition === "accepted" || i.disposition === "partial") ? i.accepted : 0);
/** Rejected pieces that count: only released lots (a hold isn't a rejection yet). */
export const countedRejected = (i: { status: string; disposition: string; rejected: number }) => (i.status === "released" && i.disposition !== "hold" ? i.rejected : 0);

// ---- defects and NDT ----
export type DefectLine = { code: string; count: number };
/** Defect lines: known codes only (or the line's existing code), each once, count 1..pieces inspected. */
export function cleanDefects(v: unknown, codes: DefectCode[], piecesInspected: number, keep: string[] = []): DefectLine[] {
  const known = new Map(codes.map((c) => [codeKey(c.code), c.code]));
  for (const k of keep) if (!known.has(codeKey(k))) known.set(codeKey(k), k);
  const out: DefectLine[] = [];
  const seen = new Set<string>();
  for (const x of (Array.isArray(v) ? v : []).slice(0, LIMITS.defects + 1) as Record<string, unknown>[]) {
    if (blank(x?.code)) continue;
    const k = codeKey(String(x.code));
    const code = known.get(k);
    if (!code) throw bad(`${str(x.code, 20)} isn't a defect code (Admin → Settings has the list).`);
    if (seen.has(k)) throw bad(`Defect ${code} is listed twice. Put all its pieces on one line.`);
    seen.add(k);
    const count = cleanInt(x.count, `Count for defect ${code}`, 1, piecesInspected) as number;
    out.push({ code, count });
  }
  if (out.length > LIMITS.defects) throw bad(`At most ${LIMITS.defects} defect lines.`);
  return out;
}
export type NdtLine = { method: NdtMethod; result: NdtResult; value: string; report_no: string };
export function cleanNdt(v: unknown): NdtLine[] {
  const out: NdtLine[] = [];
  for (const x of (Array.isArray(v) ? v : []).slice(0, LIMITS.ndt + 1) as Record<string, unknown>[]) {
    if (blank(x?.method)) continue;
    const method = String(x.method) as NdtMethod;
    if (!NDT_METHODS.includes(method)) throw bad(`Test must be one of: ${NDT_METHODS.join(", ")}.`);
    const result = String(x.result ?? "") as NdtResult;
    if (!NDT_RESULTS.includes(result)) throw bad(`Say whether the ${method} test passed, failed or is pending.`);
    const report_no = blank(x.report_no) ? "" : cleanCode(x.report_no, `${method} report number`, 40);
    out.push({ method, result, value: str(x.value, 60), report_no });
  }
  if (out.length > LIMITS.ndt) throw bad(`At most ${LIMITS.ndt} tests.`);
  return out;
}

// ---- pieces available to inspect ----
/** What each earlier stage put out for a lot; null when that app isn't connected (unknown, never 0). */
export type StageOutputs = { recovered: number | null; cleaned: number | null; treated: number | null; machined: number | null };
export type Source = "recovery" | "fettling" | "treatment" | "machining";
export const SOURCE_LABEL: Record<Source, string> = { recovery: "recovered", fettling: "cleaned", treatment: "heat-treated", machining: "machined" };

/** The latest stage the lot has reached (pieces out > 0), from machining back to recovery. */
export function latestStage(o: StageOutputs): Source | null {
  if ((o.machined ?? 0) > 0) return "machining";
  if ((o.treated ?? 0) > 0) return "treatment";
  if ((o.cleaned ?? 0) > 0) return "fettling";
  if (o.recovered !== null) return "recovery";
  return null;
}
/** The inspection stage that fits the latest stage reached (the form's default). */
export function stageFor(latest: Source | null): Stage {
  if (latest === "machining") return "after_machining";
  if (latest === "treatment") return "after_treatment";
  if (latest === "fettling") return "after_fettling";
  return "final";
}
/** The pieces that came in for an inspection stage: that stage's output; final uses the latest stage reached. */
export function stageInput(stage: Stage, o: StageOutputs): { pieces: number | null; from: Source | null } {
  if (stage === "after_fettling") return { pieces: o.cleaned, from: "fettling" };
  if (stage === "after_treatment") return { pieces: o.treated, from: "treatment" };
  if (stage === "after_machining") return { pieces: o.machined, from: "machining" };
  const l = latestStage(o);
  if (!l) return { pieces: null, from: null };
  return { pieces: l === "machining" ? o.machined : l === "treatment" ? o.treated : l === "fettling" ? o.cleaned : o.recovered, from: l };
}
/**
 * A lot's stage outputs from the other apps' lists. A list that is null (app not connected or not reachable)
 * gives null (unknown). Heat-treated pieces count done batches only; machined pieces are machined_ok.
 */
export function outputsOf(
  lotKey: string,
  recovered: number | null,
  fettling: { lot_id?: unknown; cleaned_pieces?: unknown }[] | null,
  batches: { status?: unknown; lots?: { lot_id?: unknown; pieces?: unknown }[] }[] | null,
  jobs: { lot_id?: unknown; machined_ok?: unknown }[] | null,
): StageOutputs {
  const n = (v: unknown) => Math.max(0, Number(v) || 0);
  const mine = (v: unknown) => codeKey(String(v ?? "")) === lotKey;
  return {
    recovered: recovered === null ? null : n(recovered),
    cleaned: fettling === null ? null : fettling.filter((r) => mine(r.lot_id)).reduce((s, r) => s + n(r.cleaned_pieces), 0),
    treated: batches === null ? null : batches.filter((b) => b.status === "done").reduce((s, b) => s + (b.lots ?? []).filter((l) => mine(l.lot_id)).reduce((t, l) => t + n(l.pieces), 0), 0),
    machined: jobs === null ? null : jobs.filter((j) => mine(j.lot_id)).reduce((s, j) => s + n(j.machined_ok), 0),
  };
}
export type InspLike = { inspection_id: string; lot_key: string; stage: string; pieces_inspected: number; rework: number };
/** Pieces of a lot already inspected at a stage (rework pieces come back), except one inspection lot. */
export function inspectedAt(rows: InspLike[], lotKey: string, stage: Stage, exceptId?: string): number {
  return rows.filter((r) => r.lot_key === lotKey && r.stage === stage && r.inspection_id !== exceptId).reduce((s, r) => s + Math.max(0, (Number(r.pieces_inspected) || 0) - (Number(r.rework) || 0)), 0);
}
export const piecesAvailable = (input: number | null, taken: number) => (input === null ? null : Math.max(0, input - taken));

/**
 * The operation names of a part's route. Product & Engineering sends steps as {op, outsourced, note} (op is a key
 * such as "heat_treatment"); plain names ("Heat treatment") are read too.
 */
export function routeOps(route: unknown): string[] | null {
  if (!Array.isArray(route)) return null;
  return route.map((s) => (s && typeof s === "object" ? String((s as { op?: unknown; label?: unknown }).op ?? (s as { label?: unknown }).label ?? "") : String(s ?? "")));
}
/** Which processing stages the part's route asks for (Product & Engineering). */
export function routeStages(route: unknown): Source[] | null {
  const ops = routeOps(route);
  if (!ops) return null;
  const out: Source[] = [];
  const has = (re: RegExp) => ops.some((op) => re.test(op));
  if (has(/fettl|shot[\s_-]*blast|clean/i)) out.push("fettling");
  if (has(/heat[\s_-]*treat/i)) out.push("treatment");
  if (has(/machin/i)) out.push("machining");
  return out;
}
/** Route stages the lot hasn't reached yet (only stages whose app is connected are judged). */
export function pendingStages(route: unknown, o: StageOutputs): Source[] {
  const need = routeStages(route);
  if (!need) return [];
  const out = { fettling: o.cleaned, treatment: o.treated, machining: o.machined };
  return need.filter((s) => s !== "recovery" && out[s as "fettling" | "treatment" | "machining"] === 0);
}

// ---- release ----
/** Why this person can't release the lot, or null. Four-eyes: not the person who recorded or last changed it. */
export function releaseBlock(i: { status: string; created_by: string; updated_by_uid: string }, uid: string, fourEyes: boolean): string | null {
  if (i.status === "released") return "It is already released.";
  if (fourEyes && (i.created_by === uid || i.updated_by_uid === uid)) return "Four-eyes check: someone other than the person who recorded or last changed this inspection lot must release it.";
  return null;
}

// ---- finished goods taken ----
/**
 * Pieces already moved to FG per inspection lot, from Dispatch's fg_stock: each FG lot's received pieces (pieces on
 * hand only when an older Dispatch doesn't send received; then dispatched pieces aren't counted).
 */
export function takenByInspection(fg: { inspection_id?: unknown; pieces?: unknown; received?: unknown }[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of fg) {
    const id = String(r.inspection_id ?? "").trim();
    if (!id) continue;
    const n = r.received !== undefined && r.received !== null ? r.received : r.pieces;
    m.set(codeKey(id), (m.get(codeKey(id)) ?? 0) + Math.max(0, Number(n) || 0));
  }
  return m;
}

// ---- analytics ----
type AnaRow = { part_no: string; pieces_inspected: number; accepted: number; rejected: number; rework: number; defects: DefectLine[] };
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);
/** Defect Pareto: defects by count, largest first, with share and cumulative share of all defects. */
export function pareto(rows: { defects: DefectLine[] }[]): { code: string; count: number; pct: number; cum_pct: number }[] {
  const m = new Map<string, { code: string; count: number }>();
  for (const r of rows)
    for (const d of r.defects) {
      const k = codeKey(d.code);
      const t = m.get(k) ?? { code: d.code, count: 0 };
      t.count += d.count;
      m.set(k, t);
    }
  const list = [...m.values()].sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
  const total = list.reduce((s, x) => s + x.count, 0);
  let cum = 0;
  return list.map((x) => {
    cum += x.count;
    return { ...x, pct: pct(x.count, total), cum_pct: pct(cum, total) };
  });
}
/** Rejection % by part: rejected / inspected (and rework %). Part numbers are grouped, never added. */
export function rejectionByPart(rows: AnaRow[]): { part_no: string; inspected: number; accepted: number; rejected: number; rework: number; rejection_pct: number; rework_pct: number }[] {
  const m = new Map<string, { part_no: string; inspected: number; accepted: number; rejected: number; rework: number }>();
  for (const r of rows) {
    const k = codeKey(r.part_no || "—");
    const t = m.get(k) ?? { part_no: r.part_no || "—", inspected: 0, accepted: 0, rejected: 0, rework: 0 };
    t.inspected += r.pieces_inspected;
    t.accepted += r.accepted;
    t.rejected += r.rejected;
    t.rework += r.rework;
    m.set(k, t);
  }
  return [...m.values()].map((t) => ({ ...t, rejection_pct: pct(t.rejected, t.inspected), rework_pct: pct(t.rework, t.inspected) })).sort((a, b) => b.rejection_pct - a.rejection_pct || a.part_no.localeCompare(b.part_no, undefined, { numeric: true }));
}
/** Rejection % by defect: pieces with the defect / all pieces inspected in the same rows. */
export function rejectionByDefect(rows: AnaRow[]): { code: string; count: number; rate_pct: number }[] {
  const inspected = rows.reduce((s, r) => s + r.pieces_inspected, 0);
  return pareto(rows).map((p) => ({ code: p.code, count: p.count, rate_pct: pct(p.count, inspected) }));
}

// ---- CSV ----
const cell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
/** RFC 4180 CSV with a header row; cells that a spreadsheet would run as a formula are quoted with '. */
export function toCsv<T extends Record<string, unknown>>(rows: T[], cols: { key: string; label: string; value?: (r: T) => unknown }[]): string {
  const head = cols.map((c) => cell(c.label)).join(",");
  const body = rows.map((r) => cols.map((c) => cell(c.value ? c.value(r) : r[c.key])).join(","));
  return [head, ...body].join("\r\n") + "\r\n";
}
