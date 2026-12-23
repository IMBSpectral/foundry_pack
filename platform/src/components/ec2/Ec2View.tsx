import type { Ec2Alert, Ec2Kpi, Ec2Module, Tone } from "@/lib/iotx/ec2";
import type { OwnerDashboard as Owner } from "@/lib/iotx/owner";
import OwnerDashboard from "./OwnerDashboard";

const TONE: Record<Tone, string> = {
  good: "border-emerald-500/40 bg-emerald-500/5",
  warn: "border-amber-500/50 bg-amber-500/5",
  bad: "border-red-500/50 bg-red-500/5",
  neutral: "border-border",
};
const LEVEL: Record<Ec2Alert["level"], string> = { info: "bg-sky-500", warn: "bg-amber-500", bad: "bg-red-500" };
const fmt = (v: string | number) => (typeof v === "number" ? v.toLocaleString(undefined, { maximumFractionDigits: 2 }) : v);
const time = (iso?: string) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "");

function Kpi({ k }: { k: Ec2Kpi }) {
  return (
    <div className={`rounded-xl border p-4 ${TONE[k.tone]}`}>
      <div className="text-xs text-muted-foreground">{k.label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">
        {fmt(k.value)}
        {k.unit && <span className="ml-1 text-sm font-normal text-muted-foreground">{k.unit}</span>}
      </div>
      {(k.hint || k.target !== undefined) && (
        <div className="mt-1 text-xs text-muted-foreground">{k.hint ?? `Target ${fmt(k.target!)}`}</div>
      )}
    </div>
  );
}

function ModuleNote({ m }: { m: Ec2Module }) {
  const text =
    m.state === "not-connected"
      ? `${m.name} isn't connected on this server yet.`
      : m.state === "no-summary"
        ? `${m.name} is connected, but its EC2 summary isn't set up yet.`
        : (m.error ?? "Something went wrong.");
  return <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">{text}</p>;
}

/** The command centre: what needs attention across the pack, then each module's headline numbers. */
export default function Ec2View({ pack, modules, owner, at }: { pack: string; modules: Ec2Module[]; owner?: Owner | null; at: string }) {
  const alerts = modules.flatMap((m) => m.alerts.map((a) => ({ ...a, module: m.name })));
  alerts.sort((a, b) => ["bad", "warn", "info"].indexOf(a.level) - ["bad", "warn", "info"].indexOf(b.level));
  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 p-4 lg:p-6">
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold tracking-tight">Executive Command Centre</h1>
          <p className="text-sm text-muted-foreground">
            {pack} · updated {time(at)}
          </p>
        </div>
        <a href="/ec2?fresh=1" className="rounded-lg border px-3 py-1.5 text-sm">
          Refresh
        </a>
      </header>

      {owner && <OwnerDashboard d={owner} />}

      <section aria-labelledby="ec2-attn" className="rounded-xl border p-4">
        <h2 id="ec2-attn" className="text-sm font-semibold">
          Needs attention
        </h2>
        {alerts.length ? (
          <ul className="mt-3 space-y-2">
            {alerts.map((a, i) => (
              <li key={i} className="flex items-start gap-2 text-sm">
                <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${LEVEL[a.level]}`} aria-hidden />
                <span className="min-w-0 flex-1">
                  {a.text} <span className="text-muted-foreground">· {a.module}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">Nothing flagged by the modules right now.</p>
        )}
      </section>

      {modules.map((m) => (
        <section key={m.id} aria-labelledby={`ec2-${m.id}`} className="space-y-3">
          <div className="flex items-baseline gap-3">
            <h2 id={`ec2-${m.id}`} className="min-w-0 flex-1 text-base font-semibold">
              {m.name}
            </h2>
            {m.asOf && <span className="text-xs text-muted-foreground">as of {time(m.asOf)}</span>}
            {m.opened && (
              <a href={`/apps/pack/${m.id}`} className="text-xs underline">
                Open {m.name}
              </a>
            )}
          </div>
          {m.state === "ok" ? (
            m.kpis.length ? (
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
                {m.kpis.map((k, i) => (
                  <Kpi key={i} k={k} />
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">{m.name} has no numbers to report yet.</p>
            )
          ) : (
            <ModuleNote m={m} />
          )}
        </section>
      ))}
    </div>
  );
}
