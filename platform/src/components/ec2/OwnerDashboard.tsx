import type { ReactNode } from "react";
import type { Ec2FactRow } from "@/lib/iotx/ec2";
import type { OwnerChainStep, OwnerDashboard as Owner, OwnerMetric, OwnerSource } from "@/lib/iotx/owner";

const num = (v: number) => v.toLocaleString(undefined, { maximumFractionDigits: 2 });
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { dateStyle: "medium", timeZone: "UTC" });

/** "Not connected" / "No data", never a 0 for a source we couldn't read. */
function Missing({ s }: { s: OwnerSource }) {
  return (
    <span className="text-sm text-muted-foreground" title={s.note}>
      {s.status === "not-connected" ? "Not connected" : "No data"}
      {s.note && <span className="block text-xs">{s.note}</span>}
    </span>
  );
}

function Tile({ label, m, extra, children }: { label: string; m: OwnerMetric; extra?: ReactNode; children?: ReactNode }) {
  return (
    <div className="rounded-xl border p-4">
      <div className="text-xs text-muted-foreground">{label}</div>
      {m.status === "ok" ? (
        <div className="mt-1 text-2xl font-semibold tabular-nums">{num(m.value!)}</div>
      ) : (
        <div className="mt-1">
          <Missing s={m} />
        </div>
      )}
      {extra}
      {children}
    </div>
  );
}

function Card({ title, id, children }: { title: string; id: string; children: ReactNode }) {
  return (
    <div className="rounded-xl border p-4" aria-labelledby={id} role="group">
      <h3 id={id} className="text-sm font-semibold">
        {title}
      </h3>
      <div className="mt-3">{children}</div>
    </div>
  );
}

const cell = (v: number | null, s: OwnerSource) =>
  v === null ? <span className="text-muted-foreground">{s.status === "not-connected" ? "Not connected" : "No data"}</span> : num(v);

function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="max-h-72 overflow-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-muted-foreground">
            {head.map((h, i) => (
              <th key={h} className={`border-b pb-2 font-normal ${i ? "text-right" : ""}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b last:border-0">
              {r.map((c, j) => (
                <td key={j} className={`py-1.5 ${j ? "text-right tabular-nums" : ""}`}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Horizontal bars, e.g. heats per furnace. */
function Bars({ rows }: { rows: Ec2FactRow[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.key} className="flex items-center gap-2 text-sm">
          <span className="w-24 shrink-0 truncate" title={r.key}>
            {r.key}
          </span>
          <span className="h-2 min-w-0 flex-1 rounded-full bg-[var(--accent-soft)]">
            <span className="block h-2 rounded-full" style={{ width: `${(r.value / max) * 100}%`, background: "var(--accent)" }} />
          </span>
          <span className="w-12 shrink-0 text-right tabular-nums">{num(r.value)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Moulds per hour as vertical bars (plain divs, follows the theme's accent). */
function HourChart({ rows }: { rows: Ec2FactRow[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="flex h-40 items-end gap-1" role="img" aria-label={`Moulds by hour: ${rows.map((r) => `${r.key} ${r.value}`).join(", ")}`}>
      {rows.map((r) => (
        <div key={r.key} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1" title={`${r.key}: ${num(r.value)} moulds`}>
          <span className="text-[10px] tabular-nums text-muted-foreground">{num(r.value)}</span>
          <div className="w-full rounded-t" style={{ height: `${(r.value / max) * 75}%`, minHeight: r.value ? 2 : 0, background: "var(--accent)" }} />
          <span className="w-full truncate text-center text-[10px] text-muted-foreground">{r.key}</span>
        </div>
      ))}
    </div>
  );
}

const estBadge = (
  <span className="mr-1 rounded border border-amber-500/50 px-1 py-px text-[10px] font-medium uppercase tracking-wide text-amber-600">Estimated</span>
);

/** One stage of the quantity chain: its own app's figure, or why there is none. */
function Step({ s, extra }: { s: OwnerChainStep; extra?: ReactNode }) {
  return (
    <div className={`h-full rounded-lg border p-3 ${s.estimated ? "border-dashed border-amber-500/50" : ""}`}>
      <div className="flex items-baseline gap-1 text-xs text-muted-foreground">
        <span className="min-w-0 flex-1">{s.label}</span>
        <span className="font-mono text-[10px]" title={s.module}>
          {s.app}
        </span>
      </div>
      {s.status === "ok" ? (
        <div className="mt-1 text-lg font-semibold tabular-nums">{num(s.value!)}</div>
      ) : (
        <div className="mt-1">
          <Missing s={s} />
        </div>
      )}
      {s.estimated && <div className="mt-1 text-[11px] text-muted-foreground">{estBadge}not counted castings</div>}
      {extra}
    </div>
  );
}

const empty = <p className="text-sm text-muted-foreground">Nothing reported yet today.</p>;

/** The foundry owner's first screen: today's moulds, heats, estimated pieces and their breakdowns. */
export default function OwnerDashboard({ d }: { d: Owner }) {
  const pv = d.producedVsPoured;
  return (
    <section aria-labelledby="ec2-owner" className="space-y-3">
      <div className="flex items-baseline gap-3">
        <h2 id="ec2-owner" className="min-w-0 flex-1 text-base font-semibold">
          Owner dashboard
        </h2>
        {d.date && <span className="text-xs text-muted-foreground">for {day(d.date)}</span>}
      </div>

      {d.warnings.map((w, i) => (
        <p key={i} role="alert" className="rounded-xl border border-amber-500/50 bg-amber-500/5 p-3 text-sm">
          {w}
        </p>
      ))}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Tile
          label="Total moulds produced today"
          m={d.mouldsToday}
          extra={
            d.mouldsToday.target !== undefined && (
              <div className="mt-1 text-xs text-muted-foreground">
                Planned {num(d.mouldsToday.target)}
                {d.mouldsToday.value !== undefined && d.mouldsToday.target > 0 && ` · ${Math.round((d.mouldsToday.value / d.mouldsToday.target) * 100)}% of plan`}
              </div>
            )
          }
        />
        <Tile label="Total heats produced today" m={d.heatsToday} />
        <Tile
          label={d.estimatedPieces.label}
          m={d.estimatedPieces}
          extra={
            <div className="mt-1 text-xs text-muted-foreground">
              <span className="mr-1 rounded border border-amber-500/50 px-1 py-px text-[10px] font-medium uppercase tracking-wide text-amber-600">
                Estimated
              </span>
              {d.estimatedPieces.note}
            </div>
          }
        />
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <Card title="Moulds produced vs moulds poured" id="ec2-owner-pvp">
          <dl className="grid grid-cols-3 gap-3 text-sm">
            <div>
              <dt className="text-xs text-muted-foreground">Produced</dt>
              <dd className="mt-1 text-xl font-semibold tabular-nums">{pv.produced.status === "ok" ? num(pv.produced.value!) : <Missing s={pv.produced} />}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Poured</dt>
              <dd className="mt-1 text-xl font-semibold tabular-nums">{pv.poured.status === "ok" ? num(pv.poured.value!) : <Missing s={pv.poured} />}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Not yet poured</dt>
              <dd className="mt-1 text-xl font-semibold tabular-nums">
                {pv.gap !== undefined ? num(pv.gap) : <span className="text-sm font-normal text-muted-foreground">Needs both</span>}
              </dd>
            </div>
          </dl>
        </Card>

        <Card title="Furnace-wise heat production" id="ec2-owner-furnace">
          {d.furnaces.status !== "ok" ? <Missing s={d.furnaces} /> : d.furnaces.rows.length ? <Bars rows={d.furnaces.rows} /> : empty}
        </Card>

        <Card title="Part-wise production" id="ec2-owner-parts">
          {d.parts.produced.status !== "ok" && d.parts.poured.status !== "ok" && d.recoveredParts.status !== "ok" ? (
            <Missing s={d.parts.produced} />
          ) : d.parts.rows.length ? (
            <>
              <Table
                head={["Part", "Moulds produced", "Moulds poured", "Est. pieces", "Recovered"]}
                rows={d.parts.rows.map((r) => [
                  r.part,
                  cell(r.produced, d.parts.produced),
                  cell(r.poured, d.parts.poured),
                  cell(r.pieces, d.parts.poured),
                  cell(r.recovered, d.recoveredParts),
                ])}
              />
              <p className="mt-2 text-xs text-muted-foreground">
                Est. pieces = {d.estimatedPieces.note}. Recovered = pieces counted at shakeout.
              </p>
            </>
          ) : (
            empty
          )}
        </Card>

        <Card title="Pair-wise production" id="ec2-owner-pairs">
          {d.pairs.status !== "ok" ? (
            <Missing s={d.pairs} />
          ) : d.pairs.rows.length ? (
            <>
              <Table head={["Pair", "Moulds poured", "Est. pieces"]} rows={d.pairs.rows.map((r) => [r.key, num(r.value), r.pieces === undefined ? "—" : num(r.pieces)])} />
              <p className="mt-2 text-xs text-muted-foreground">Est. pieces = {d.estimatedPieces.note}.</p>
            </>
          ) : (
            empty
          )}
        </Card>
      </div>

      <Card title="Production trend by hour (moulds)" id="ec2-owner-hourly">
        {d.hourly.status !== "ok" ? <Missing s={d.hourly} /> : d.hourly.rows.length ? <HourChart rows={d.hourly.rows} /> : empty}
      </Card>

      <Card title="Quantity chain today" id="ec2-owner-chain">
        <ol className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {d.chain.steps.map((s, i) => (
            <li key={s.id} className="relative min-w-0">
              {i > 0 && (
                <span className="sr-only">then </span>
              )}
              <Step
                s={s}
                extra={
                  s.id === "recovered" && d.chain.recovery ? (
                    <div className="mt-1 text-xs text-muted-foreground">
                      {num(d.chain.recovery.pct)}% {d.chain.recovery.label}
                    </div>
                  ) : s.id === "accepted" && d.chain.rejected.status === "ok" ? (
                    <div className="mt-1 text-xs text-muted-foreground">Rejected {num(d.chain.rejected.value!)}</div>
                  ) : undefined
                }
              />
            </li>
          ))}
        </ol>
        <p className="mt-2 text-xs text-muted-foreground">
          Each stage is its own app&apos;s count for today (app number in the corner); none is worked out from another, and lots move between
          stages over days, so the numbers needn&apos;t add up.
        </p>
      </Card>

      {d.plantStatus.length > 0 && (
        <Card title="Plant status" id="ec2-owner-plant">
          <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3 lg:grid-cols-5">
            {d.plantStatus.map((p) => (
              <div key={p.id} className="min-w-0">
                <dt className="text-xs text-muted-foreground" title={p.module}>
                  {p.label}
                </dt>
                <dd className="mt-1 text-lg font-semibold tabular-nums">{p.status === "ok" ? num(p.value!) : <Missing s={p} />}</dd>
              </div>
            ))}
          </dl>
        </Card>
      )}
    </section>
  );
}
