// Breakdown categories and their sub-categories (from the plant's breakdown summary sheet).
// An empty list means the category has no sub-category, so none is asked for.
export const BREAKDOWN: Record<string, string[]> = {
  "Sand Plant": ["Sand Muller", "Conveyor", "Bucket elevator"],
  MHS: [],
  "Moulding Machine": ["Top/Cope", "Bottom / Drag", "Lifting Hoist Top/Cope", "Lifting Hoist Bottom/Drag"],
  "Compressor Machine": [],
  "Shakeout Machine": [],
  "Overhead Crane": [],
  "Core Oven": [],
  Furnaces: [],
};

export const BREAKDOWN_CATEGORIES = Object.keys(BREAKDOWN);

/** Sub-categories of a category, or null if the category is unknown. */
export function breakdownSubs(cat: string): string[] | null {
  return Object.prototype.hasOwnProperty.call(BREAKDOWN, cat) ? BREAKDOWN[cat] : null;
}
