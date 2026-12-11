import { useEffect, useMemo, useState } from "react";
import { cloud } from "@/integrations/cloud/client";
import { customerOf, dayOf, type Entry } from "./furnace";
import { emptyCtx, fromPatterns, partsFromProduct, tonnageOf, type PatternInfo, type TonCtx } from "../../functions/_shared/tonnage";

export * from "../../functions/_shared/tonnage";

/** Where the tonnage figures come from: Product & Engineering (02) and Pattern & Tooling (03), read by functions/part-masters.ts. */
export interface LinkState { linked: boolean; error: string | null }
interface MastersReply { product: LinkState; pattern: LinkState; parts: Record<string, unknown>[]; patterns: PatternInfo[] }

let reply: MastersReply | null = null;
let loadError = "";
let loaded = false;
let inflight: Promise<void> | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

/** Reads the part masters once for every screen; `force` reads them again. */
export function loadMasters(force = false): Promise<void> {
  if (inflight) return inflight;
  if (loaded && !force) return Promise.resolve();
  inflight = cloud.functions.invoke<MastersReply>("part-masters")
    .then((r) => { reply = r; loadError = ""; })
    .catch((e) => { loadError = e instanceof Error ? e.message : "Could not load"; })
    .finally(() => { loaded = true; inflight = null; emit(); });
  return inflight;
}

/** The tonnage context built from a masters reply (null when Product & Engineering is not usable). */
export function ctxFromReply(r: MastersReply | null): TonCtx | null {
  if (!r || !r.product?.linked || r.product.error) return null;
  const ctx = emptyCtx();
  ctx.parts = partsFromProduct(r.parts ?? []);
  if (r.pattern?.linked && !r.pattern.error) {
    const p = fromPatterns(r.patterns ?? []);
    ctx.cavities = p.cavities;
    ctx.pairs = p.pairs;
  }
  return ctx;
}

const NOT_LINKED: LinkState = { linked: false, error: null };
const reloadMasters = () => loadMasters(true);

export function useMasters() {
  const [, tick] = useState(0);
  useEffect(() => {
    const f = () => tick((n) => n + 1);
    subs.add(f);
    void loadMasters();
    return () => { subs.delete(f); };
  }, []);
  return {
    loaded,
    error: loadError,
    product: reply?.product ?? NOT_LINKED,
    pattern: reply?.pattern ?? NOT_LINKED,
    reply,
    reload: reloadMasters,
  };
}

/**
 * Tonnage of the given entries: moulds (heat entries) × cavities (Pattern & Tooling) × casting weight (Product & Engineering).
 * `ready` is false while loading or when Product & Engineering is not connected: then show "not connected", never 0.
 */
export function useTonnage(entries: Entry[]) {
  const m = useMasters();
  const ctx = useMemo(() => {
    const c = ctxFromReply(m.reply);
    if (c) c.customerOf = customerOf;
    return c;
  }, [m.reply]);
  return useMemo(() => {
    const r = tonnageOf(entries, ctx ?? emptyCtx(), dayOf);
    return { ...r, loaded: m.loaded, ready: m.loaded && !!ctx, product: m.product, pattern: m.pattern, error: m.error, ctx, reload: m.reload };
  }, [entries, ctx, m.loaded, m.product, m.pattern, m.error, m.reload]);
}

/** Why there is no tonnage, in plain words, or "" when there is. */
export function notReadyText(t: { loaded: boolean; error: string; product: LinkState }) {
  if (!t.loaded) return "Loading part weights…";
  if (t.error) return `Part data could not be read: ${t.error}`;
  if (!t.product.linked) return "Not connected: link Product & Engineering (02) to get part weights and grades.";
  if (t.product.error) return `Product & Engineering is not answering: ${t.product.error}`;
  return "";
}
