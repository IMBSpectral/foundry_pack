import { Icon } from "@/components/iotx/icons";
import type { PackId } from "@/lib/iotx/packs";

/**
 * The sign-in page's right side for an industry pack: what's waiting inside that pack
 * (its modules and EC2), with sample numbers. Same window styles as the suite's collage.
 */

type Win = {
  title: string;
  icon: string;
  dot: string;
  kpis?: [string, string, ("warn" | "good")?][];
  bars?: number[];
  rows?: [string, string, string, ("good" | "warn" | "bad")][];
  alerts?: [string, "warn" | "bad" | "info"][];
};

type Art = { copy: string; toast: string; main: Win; side: Win; ec2: Win };

const ART: Record<PackId, Art> = {
  foundry: {
    copy: "Every mould, every heat, every hour, on one screen.",
    toast: "Moulding line back on target",
    main: {
      title: "Mould Production · Today",
      icon: "tasks",
      dot: "linear-gradient(135deg,#0f172a,#475569)",
      kpis: [["Moulds", "412"], ["Target", "480"], ["Stoppage", "38 min", "warn"]],
      bars: [62, 70, 48, 74, 80, 66, 84, 58],
    },
    side: {
      title: "Heat Production · Furnaces",
      icon: "sparkle",
      dot: "linear-gradient(135deg,#c2410c,#f59e0b)",
      rows: [
        ["Furnace A", "14 heats", "Running", "good"],
        ["Furnace B", "11 heats", "Running", "good"],
        ["Furnace C", "Lining", "Due", "warn"],
        ["Furnace D", "Patching", "Idle", "bad"],
      ],
    },
    ec2: {
      title: "EC2 · Needs attention",
      icon: "dashboard",
      dot: "linear-gradient(135deg,#111827,#f59e0b)",
      alerts: [["Hour 14 below target", "warn"], ["Furnace C lining due today", "bad"], ["Pattern change logged", "info"]],
    },
  },
  fabrication: {
    copy: "Every welder, every joint, every kilo of wire, on one screen.",
    toast: "QC passed for 42 joints today",
    main: {
      title: "Welding Production · Today",
      icon: "settings",
      dot: "linear-gradient(135deg,#1e3a8a,#3b82f6)",
      kpis: [["Wire used", "612 kg"], ["Efficiency", "0.94", "good"], ["Absent", "6", "warn"]],
      bars: [70, 82, 64, 90, 76, 68, 88, 72],
    },
    side: {
      title: "Quality · Defects this week",
      icon: "check",
      dot: "linear-gradient(135deg,#0f766e,#14b8a6)",
      rows: [
        ["Porosity", "Lip plate", "4", "bad"],
        ["Undercut", "Side plate", "2", "warn"],
        ["Undersize", "Link", "1", "warn"],
        ["Rework done", "All joints", "7", "good"],
      ],
    },
    ec2: {
      title: "EC2 · Needs attention",
      icon: "dashboard",
      dot: "linear-gradient(135deg,#111827,#0ea5e9)",
      alerts: [["Contractor B below 0.8 kg/hr", "warn"], ["Porosity up on lip plates", "bad"], ["Overtime logged: 14 h", "info"]],
    },
  },
};

export const packCopy = (id: PackId) => ART[id].copy;

function Bar({ w }: { w: Win }) {
  return (
    <div className="si-win-bar">
      <span className="si-dot" style={{ background: w.dot }}>
        <Icon name={w.icon} size={11} />
      </span>
      {w.title}
    </div>
  );
}

export function PackCollage({ pack }: { pack: PackId }) {
  const a = ART[pack];
  return (
    <div className="si-collage" aria-hidden="true">
      <div className="si-win si-win-tally">
        <Bar w={a.side} />
        {a.side.rows!.map(([n, d, s, tone]) => (
          <div key={n} className="si-row si-prow">
            <span>{n}</span>
            <span className="si-pdim">{d}</span>
            <span className={`si-chip si-chip-${tone}`}>{s}</span>
          </div>
        ))}
      </div>

      <div className="si-win si-win-builder">
        <Bar w={a.main} />
        <div className="si-kpis">
          {a.main.kpis!.map(([l, v, tone]) => (
            <div key={l}>
              <small>{l}</small>
              <b className={tone === "warn" ? "si-warn" : tone === "good" ? "si-good" : undefined}>{v}</b>
            </div>
          ))}
        </div>
        <div className="si-bars">
          {a.main.bars!.map((h, i) => (
            <span key={i} style={{ height: Math.round(h * 0.9) }} />
          ))}
        </div>
      </div>

      <div className="si-win si-win-roles">
        <Bar w={a.ec2} />
        {a.ec2.alerts!.map(([t, lvl]) => (
          <div key={t} className="si-alert">
            <span className={`si-adot si-adot-${lvl}`} />
            <span>{t}</span>
          </div>
        ))}
      </div>

      <div className="si-toast">
        <span className="si-live" /> {a.toast}
      </div>
    </div>
  );
}
