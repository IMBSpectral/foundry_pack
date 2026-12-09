import type { Entry } from "./furnace";

export interface PartHeatRow { part: string; heats: number; entries: number; share: number }

/** Heats per part number. An entry with several parts (joined with " | ") counts its heats under each part. */
export function heatsByPart(entries: Entry[]) {
  const m = new Map<string, { heats: number; entries: number }>();
  for (const e of entries) {
    if (!(e.heats > 0)) continue;
    const parts = Array.from(new Set((e.part_no || "").split("|").map((p) => p.trim()).filter(Boolean)));
    for (const p of parts) {
      const r = m.get(p) ?? { heats: 0, entries: 0 };
      r.heats += e.heats;
      r.entries += 1;
      m.set(p, r);
    }
  }
  const totalHeats = entries.reduce((a, e) => a + (e.heats > 0 ? e.heats : 0), 0);
  const rows: PartHeatRow[] = Array.from(m.entries())
    .map(([part, r]) => ({ part, heats: r.heats, entries: r.entries, share: totalHeats ? (r.heats / totalHeats) * 100 : 0 }))
    .sort((a, b) => b.heats - a.heats || a.part.localeCompare(b.part));
  const noPart = entries.filter((e) => e.heats > 0 && !(e.part_no || "").replace(/\|/g, "").trim()).reduce((a, e) => a + e.heats, 0);
  return { rows, totalHeats, partCount: rows.length, noPart };
}
