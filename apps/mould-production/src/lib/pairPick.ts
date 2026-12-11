import { pairSelection, partKey, type Pairing } from "../../functions/_shared/pairing";
import type { Part, PartRef } from "@/lib/parts";

/**
 * The parts selected after an operator ticks or unticks one part.
 * Ticking a paired part also ticks the rest of its pair. Unticking a paired part unticks the whole pair.
 */
export function togglePart(list: PartRef[], p: PartRef, pairing: Pairing, parts: Part[], pairOf: Map<string, string>): PartRef[] {
  const same = (x: PartRef) => x.part_no === p.part_no && x.part_name === p.part_name;
  const code = pairOf.get(partKey(p.part_no)) ?? "";
  if (list.some(same)) return code ? list.filter((x) => pairOf.get(partKey(x.part_no)) !== code) : list.filter((x) => !same(x));
  const add: PartRef[] = [{ part_no: p.part_no, part_name: p.part_name }];
  for (const no of pairSelection(p.part_no, pairing).slice(1)) {
    if (list.some((x) => partKey(x.part_no) === partKey(no))) continue;
    const known = parts.find((x) => partKey(x.part_no) === partKey(no));
    const name = known?.part_name ?? pairing.parts.find((x) => partKey(x.part_no) === partKey(no))?.part_name ?? "";
    add.push({ part_no: known?.part_no ?? no, part_name: name });
  }
  return [...list, ...add];
}
