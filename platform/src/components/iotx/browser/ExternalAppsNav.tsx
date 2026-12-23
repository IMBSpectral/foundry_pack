"use client";

import { useEffect, useState } from "react";
import { Icon } from "../icons";
import { TabLink } from "../tabs";

type ExtApp = { id: string; name: string; url: string; embed: boolean };

/** The sidebar's "Company apps": outside apps this person may use. Framable ones open in a suite tab, the rest in a new window. */
export default function ExternalAppsNav({ activeUrl, onNavigate }: { activeUrl?: string; onNavigate: () => void }) {
  const [apps, setApps] = useState<ExtApp[]>([]);
  useEffect(() => {
    fetch("/api/ext/mine")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setApps(d.apps ?? []))
      .catch(() => undefined);
  }, []);
  if (!apps.length) return null;
  return (
    <>
      <div className="ix-sect">Company apps</div>
      <div className="ix-navlist" aria-label="Company apps">
        {apps.map((a) =>
          a.embed ? (
            <TabLink key={a.id} href={`/apps/ext/${a.id}`} className={`ix-nav ${activeUrl?.startsWith(`/apps/ext/${a.id}`) ? "on" : ""}`} title={a.name} onClick={onNavigate}>
              <span className="ico" style={{ color: "var(--ix-muted)" }}>
                <Icon name="globe" size={15} />
              </span>
              <span className="label">{a.name}</span>
            </TabLink>
          ) : (
            <a key={a.id} href={a.url} target="_blank" rel="noopener noreferrer" className="ix-nav" title={`${a.name} (opens in a new window)`} onClick={onNavigate}>
              <span className="ico" style={{ color: "var(--ix-muted)" }}>
                <Icon name="globe" size={15} />
              </span>
              <span className="label">{a.name} ↗</span>
            </a>
          ),
        )}
      </div>
    </>
  );
}
