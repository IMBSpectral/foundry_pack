import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { cavityMap, pairMap, type Pairing } from "../../functions/_shared/pairing";
export { togglePart } from "@/lib/pairPick";

export interface LinkState { linked: boolean; error: string | null }

const EMPTY: Pairing = { parts: [], groups: [], fromPattern: false };

/** The part pairing as the server works it out (Pattern & Tooling's layouts first, then this app's own list). */
export function usePairing() {
  const [pairing, setPairing] = useState<Pairing>(EMPTY);
  const [pattern, setPattern] = useState<LinkState>({ linked: false, error: null });
  const [loaded, setLoaded] = useState(false);
  const reload = useCallback(async () => {
    const r = await api<Pairing & { pattern: LinkState }>("pairs.list");
    setPairing({ parts: r.parts ?? [], groups: r.groups ?? [], fromPattern: !!r.fromPattern });
    setPattern(r.pattern ?? { linked: false, error: null });
    setLoaded(true);
  }, []);
  useEffect(() => {
    reload().catch(() => setLoaded(true));
  }, [reload]);
  const pairOf = useMemo(() => pairMap(pairing), [pairing]);
  const cavities = useMemo(() => cavityMap(pairing), [pairing]);
  return { pairing, pattern, loaded, reload, pairOf, cavities };
}
