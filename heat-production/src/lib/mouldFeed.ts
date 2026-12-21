import { cloud } from "@/integrations/cloud/client";
import { PARTS, type Part } from "./furnace";

/** Parts and moulds ready come from the Mould Production app through the server function "part-moulds" (the API key stays on the server). */
let live = false;
let lastError = "";
export const isFeedLive = () => live;
export const feedError = () => lastError;

/** Parts that have moulds ready (the only parts offered when logging heats). Filled by fetchMouldStock. */
export const MASTER: Part[] = [];

type Row = { part_no: string; part_name?: string; customer?: string; total_moulds: number };

/** Reads moulds ready per part number: { part_no: total_moulds }. Fills MASTER and adds the parts to PARTS. Returns null on error. */
export async function fetchMouldStock(): Promise<Record<string, number> | null> {
  try {
    const d = await cloud.functions.invoke<{ parts?: Row[]; master?: Row[] }>("part-moulds");
    // Local masters and linked production totals can contain different parts.
    const rows = [...(d.master ?? []), ...(d.parts ?? [])];
    const out: Record<string, number> = {};
    const next: Part[] = [];
    for (const x of rows) {
      if (!x.part_no) continue;
      const ready = Number(x.total_moulds) || 0;
      // The same part number can appear twice (different customers): keep the highest count.
      out[x.part_no] = Math.max(out[x.part_no] ?? 0, ready);
      const part = { part_no: x.part_no, part_name: x.part_name || x.part_no, customer: x.customer || "Not set" };
      if (ready > 0 && !next.some((n) => n.part_no === x.part_no)) next.push(part);
      const known = PARTS.find((p) => p.part_no === x.part_no);
      if (known) Object.assign(known, part);
      else PARTS.push(part);
    }
    MASTER.length = 0;
    MASTER.push(...next);
    live = true;
    lastError = "";
    return out;
  } catch (e) {
    live = false;
    MASTER.length = 0;
    lastError = e instanceof Error ? e.message : "Could not load";
    return null;
  }
}
