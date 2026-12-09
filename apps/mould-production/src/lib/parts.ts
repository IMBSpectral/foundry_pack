import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";

export interface Part {
  id: string;
  customer: string;
  part_no: string;
  part_name: string;
  mould_no: string;
  /** "product": read-only, from Product & Engineering (when linked). Missing or "local": this app's own list. */
  source?: "local" | "product";
}

/** Whether Product & Engineering is linked, and whether it answered. */
export interface LinkState { linked: boolean; error: string | null }

/** What an entry stores about a part: the number and name as shown, plus the mould number used. */
export interface PartRef {
  part_no: string;
  part_name: string;
}

/** Parts chosen after a pattern change; they carry over to the next entry. Several parts are joined with " | ". */
export interface PatternChange {
  new_part_no: string;
  new_part_name: string;
}

const SEP = " | ";

export function encodeParts(list: PartRef[]): PartRef {
  return { part_no: list.map((x) => x.part_no).join(SEP), part_name: list.map((x) => x.part_name).join(SEP) };
}

export function decodeParts(no: string | null | undefined, name: string | null | undefined): PartRef[] {
  const n = (no ?? "").split(SEP);
  const m = (name ?? "").split(SEP);
  const len = Math.max(n.length, m.length);
  const out: PartRef[] = [];
  for (let k = 0; k < len; k++) {
    const a = (n[k] ?? "").trim();
    const b = (m[k] ?? "").trim();
    if (a || b) out.push({ part_no: a, part_name: b });
  }
  return out;
}

export const labelParts = (list: PartRef[]) => list.map((x) => partLabel(x)).join(", ");

const norm = (t: string) => t.toLowerCase().replace(/[\s,]+/g, "");

/** Parts whose number, name or customer contain every word typed. Empty search returns the first `limit` parts. */
export function filterParts(parts: Part[], query: string, limit = 60): Part[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return parts.slice(0, limit);
  const squashed = norm(query);
  return parts
    .filter((p) => {
      const hay = `${p.part_no} ${p.part_name} ${p.customer}`.toLowerCase();
      return words.every((w) => hay.includes(w)) || norm(p.part_no).includes(squashed);
    })
    .slice(0, limit);
}

export const partLabel = (p: Partial<PartRef> | null | undefined) =>
  p ? [p.part_no, p.part_name].filter(Boolean).join(" · ") : "";

export function parsePc(s: string | null | undefined): PatternChange | null {
  if (!s) return null;
  try {
    const o = JSON.parse(s);
    return o && typeof o === "object" ? (o as PatternChange) : null;
  } catch {
    return null;
  }
}

export function useParts() {
  const [parts, setParts] = useState<Part[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [product, setProduct] = useState<LinkState>({ linked: false, error: null });
  const reload = useCallback(async () => {
    const r = await api<{ parts: Part[]; product?: LinkState }>("parts.list");
    setParts(r.parts);
    if (r.product) setProduct(r.product);
    setLoaded(true);
  }, []);
  useEffect(() => {
    reload().catch(() => setLoaded(true));
  }, [reload]);
  return { parts, loaded, reload, product };
}
