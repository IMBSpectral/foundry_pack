/**
 * Industry packs: one suite codebase, sold per industry. A server runs one pack
 * (SUITE_PACK=foundry or fabrication; unset = the full suite). A pack decides:
 *   - which suite apps the server offers (every other app is switched off, like IOTX_DISABLED_APPS);
 *   - its modules: the industry apps (separate projects in foundry-suite/ and fabrication-suite/),
 *     each standalone with its own users and admins, opened in a suite tab;
 *   - that the Builder is for Super Admins only (SUITE_SUPER_ADMINS).
 *
 * Plain data, no server imports: the sidebar uses it too. Module addresses and keys are
 * per server (env), see pack-server.ts.
 */

export type PackId = "foundry" | "fabrication";

/** A pack's look before a client brands it (Admin → Branding still overrides any of it). */
export type PackLook = {
  name: string;
  shortName: string;
  mark: string;
  tagline: string;
  colorFrom: string;
  colorTo: string;
  /** Accent for people who never picked their own: a preset id, or "custom" with accentCustom. */
  accent: "indigo" | "ember" | "teal" | "graphite" | "custom";
  accentCustom: string | null;
};

export type PackModule = {
  /** Folder name in the pack project, e.g. "mould-production". */
  id: string;
  name: string;
  desc: string;
  icon: string;
  color: string;
  /** Area heading the sidebar groups the module under (e.g. "Production"); none = a flat list. */
  group?: string;
};

export type Pack = {
  id: PackId;
  name: string;
  /** Suite apps this pack offers. Builder is listed but opens for Super Admins only. */
  apps: string[];
  /** Suite apps in the sidebar, in order (when the person can open them). */
  sidebar: string[];
  modules: PackModule[];
  look: PackLook;
};

const SUITE_APPS = ["home", "mail", "files", "admin", "ec2", "builder"];
const SIDEBAR = ["ec2", "mail", "files", "builder"];

/** The Foundry Suite is the full suite: every suite app, plus EC2 and the 18 Foundry apps. */
const FOUNDRY_APPS = [
  "home", "builder", "docs", "sheets", "slides", "tally", "chat", "teamchat", "mail", "tasks", "files",
  "gdrive", "calendar", "meetings", "notes", "store", "read", "admin", "spaces", "insights", "ec2",
];
const FOUNDRY_SIDEBAR = ["ec2", "builder", "teamchat", "meetings", "calendar", "tasks", "mail", "sheets", "insights", "docs", "slides", "read", "tally", "files", "gdrive"];

export const PACKS: Record<PackId, Pack> = {
  foundry: {
    id: "foundry",
    name: "Foundry Suite",
    apps: FOUNDRY_APPS,
    sidebar: FOUNDRY_SIDEBAR,
    look: {
      name: "Foundry Suite",
      shortName: "Foundry",
      mark: "FS",
      tagline: "Moulding, melting and the numbers that matter, in one place.",
      colorFrom: "#c2410c",
      colorTo: "#f59e0b",
      accent: "ember",
      accentCustom: null,
    },
    // The Foundry OS's 18 apps, by app number (01 … 18), grouped by the PDF's areas.
    modules: [
      { id: "customer-order", name: "Customer & Order", desc: "Customers, sales orders, due dates and balances", icon: "people", color: "linear-gradient(135deg,#312e81,#6366f1)", group: "Commercial" },
      { id: "product-engineering", name: "Product & Engineering", desc: "Parts, grades, drawings and approved revisions", icon: "docs", color: "linear-gradient(135deg,#1e3a5f,#3b82f6)", group: "Engineering" },
      { id: "pattern-tooling", name: "Pattern & Tooling", desc: "Patterns, cavity layouts, pattern life and repairs", icon: "settings", color: "linear-gradient(135deg,#7c2d12,#ea580c)", group: "Engineering" },
      { id: "production-planning", name: "Production Planning", desc: "Orders, schedules, capacity and plan vs actual", icon: "calendar", color: "linear-gradient(135deg,#065f46,#10b981)", group: "Planning" },
      { id: "stores", name: "Raw Material & Stores", desc: "Receipts, issues, stock and reorder levels", icon: "store", color: "linear-gradient(135deg,#365314,#84cc16)", group: "Production" },
      { id: "mould-production", name: "Mould Production", desc: "Hourly moulding, daily goals and alerts", icon: "tasks", color: "linear-gradient(135deg,#0f172a,#475569)", group: "Production" },
      { id: "core-shop", name: "Core Shop", desc: "Core batches, core stock and rejections", icon: "dup", color: "linear-gradient(135deg,#713f12,#ca8a04)", group: "Production" },
      { id: "heat-production", name: "Heat Production", desc: "Furnace heats, lining and patching", icon: "sparkle", color: "linear-gradient(135deg,#c2410c,#f59e0b)", group: "Production" },
      { id: "metallurgy-lab", name: "Metallurgy & Lab", desc: "Heat chemistry, test results and heat release", icon: "eye", color: "linear-gradient(135deg,#134e4a,#14b8a6)", group: "Production" },
      { id: "pouring", name: "Pouring & Heat Allocation", desc: "Heats to moulds, pour records and estimated pieces", icon: "insert", color: "linear-gradient(135deg,#9a3412,#dc2626)", group: "Production" },
      { id: "shakeout-recovery", name: "Shakeout & Recovery", desc: "Casting lots, recovered and rejected pieces", icon: "tabs", color: "linear-gradient(135deg,#44403c,#a8a29e)", group: "Downstream" },
      { id: "fettling", name: "Fettling & Shot Blasting", desc: "Cleaning, grinding and shot blasting by lot", icon: "sun", color: "linear-gradient(135deg,#3f3f46,#71717a)", group: "Downstream" },
      { id: "heat-treatment", name: "Heat Treatment", desc: "Treatment batches, cycles and treated pieces", icon: "clock", color: "linear-gradient(135deg,#7f1d1d,#f97316)", group: "Downstream" },
      { id: "quality", name: "Quality & NDT", desc: "Inspection lots, acceptance, rejection and rework", icon: "check", color: "linear-gradient(135deg,#14532d,#22c55e)", group: "Quality & WIP" },
      { id: "machining", name: "Machining & Outsourcing", desc: "Machining jobs, in-house and outsourced", icon: "edit", color: "linear-gradient(135deg,#0f766e,#2dd4bf)", group: "Downstream" },
      { id: "wip-traceability", name: "WIP & Traceability", desc: "Lot genealogy and work in progress by stage", icon: "link", color: "linear-gradient(135deg,#1e1b4b,#8b5cf6)", group: "Quality & WIP" },
      { id: "dispatch", name: "Finished Goods & Dispatch", desc: "Finished stock, dispatches and invoices", icon: "send", color: "linear-gradient(135deg,#0c4a6e,#0ea5e9)", group: "Dispatch" },
      { id: "maintenance", name: "Maintenance & Utilities", desc: "Assets, breakdowns and work orders", icon: "admin", color: "linear-gradient(135deg,#374151,#9ca3af)", group: "Maintenance" },
    ],
  },
  fabrication: {
    id: "fabrication",
    name: "Fabrication Suite",
    apps: SUITE_APPS,
    sidebar: SIDEBAR,
    look: {
      name: "Fabrication Suite",
      shortName: "Fabrication",
      mark: "FB",
      tagline: "Welding output, quality and cost, in one place.",
      colorFrom: "#1e3a8a",
      colorTo: "#0ea5e9",
      accent: "custom",
      accentCustom: "#1d4ed8",
    },
    modules: [
      { id: "welding-production", name: "Welding Production", desc: "Welders, consumption, quality and cost", icon: "settings", color: "linear-gradient(135deg,#1e3a8a,#3b82f6)" },
    ],
  },
};

export const isPackId = (v: string | undefined | null): v is PackId => v === "foundry" || v === "fabrication";

/** What the screen needs about the active pack: modules with whether each one is connected. */
export type PackInfo = {
  id: PackId;
  name: string;
  sidebar: string[];
  tagline: string;
  modules: (PackModule & { connected: boolean })[];
};

/**
 * Modules by their `group`, groups in order of first appearance, modules keeping their order
 * (e.g. Downstream = 11, 12, 13, 15 although 14 sits between). Modules without a group go
 * under an unnamed group ("") at the place of the first one.
 */
export function groupModules<M extends PackModule>(modules: M[]): { group: string; modules: M[] }[] {
  const out: { group: string; modules: M[] }[] = [];
  for (const m of modules) {
    const g = m.group ?? "";
    const hit = out.find((x) => x.group === g);
    if (hit) hit.modules.push(m);
    else out.push({ group: g, modules: [m] });
  }
  return out;
}
