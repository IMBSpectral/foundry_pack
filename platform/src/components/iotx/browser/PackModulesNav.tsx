"use client";

import { useSyncExternalStore } from "react";
import { AppIcon, Icon } from "../icons";
import { TabLink } from "../tabs";
import { groupModules, type PackInfo } from "@/lib/iotx/packs";

/** Which module groups this person opened, remembered in this browser. */
const OPEN_KEY = "iotx-pack-groups";
const EVENT = "iotx:pack-groups";
const subscribe = (cb: () => void) => {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
};
const readOpen = () => {
  try {
    return localStorage.getItem(OPEN_KEY) ?? "[]";
  } catch {
    return "[]";
  }
};
const parseOpen = (raw: string): string[] => {
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
};

/**
 * The sidebar's pack modules (e.g. "Foundry Suite": Mould Production, Heat Production). Each opens in a suite tab.
 * Modules with a `group` sit under collapsible area headings (Commercial, Engineering, …); the group of the
 * open module always shows. In the collapsed (icons-only) sidebar every module shows, without headings.
 */
export default function PackModulesNav({ pack, activeUrl, onNavigate }: { pack: PackInfo; activeUrl?: string; onNavigate: () => void }) {
  const open = parseOpen(useSyncExternalStore(subscribe, readOpen, () => "[]"));
  if (!pack.modules.length) return null;

  const isOn = (id: string) => !!activeUrl?.startsWith(`/apps/pack/${id}`);
  const toggle = (g: string) => {
    const next = open.includes(g) ? open.filter((x) => x !== g) : [...open, g];
    try {
      localStorage.setItem(OPEN_KEY, JSON.stringify(next));
    } catch {}
    window.dispatchEvent(new Event(EVENT));
  };

  const link = (m: PackInfo["modules"][number]) => (
    <TabLink
      key={m.id}
      href={`/apps/pack/${m.id}`}
      className={`ix-nav ${isOn(m.id) ? "on" : ""}`}
      title={m.connected ? `${m.name}: ${m.desc}` : `${m.name} (not connected on this server yet)`}
      onClick={onNavigate}
    >
      <span className="ico">
        <AppIcon icon={m.icon} color={m.color} size={22} />
      </span>
      <span className="label">
        {m.name}
        {!m.connected && <span className="dim"> · Not connected</span>}
      </span>
    </TabLink>
  );

  const groups = groupModules(pack.modules);
  const grouped = groups.some((g) => g.group);

  return (
    <>
      <div className="ix-sect">{pack.name}</div>
      <div className="ix-navlist" aria-label={pack.name}>
        {!grouped
          ? pack.modules.map(link)
          : groups.map(({ group, modules }) => {
              if (!group) return modules.map(link);
              const shown = open.includes(group) || modules.some((m) => isOn(m.id));
              const id = `ix-pack-g-${group.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`;
              const connected = modules.filter((m) => m.connected).length;
              return (
                <div key={group} className="ix-pack-grp">
                  <button type="button" className="ix-pack-ghead" onClick={() => toggle(group)} aria-expanded={shown} aria-controls={id}>
                    <span className={`ix-space-caret ${shown ? "open" : ""}`} aria-hidden>
                      <Icon name="chevron" size={12} />
                    </span>
                    <span className="ix-pack-gname">{group}</span>
                    <span className="ix-pack-gcount" title={`${connected} of ${modules.length} connected`}>
                      {modules.length}
                    </span>
                  </button>
                  <div id={id} className={`ix-pack-kids ${shown ? "" : "shut"}`}>
                    {modules.map(link)}
                  </div>
                </div>
              );
            })}
      </div>
    </>
  );
}
