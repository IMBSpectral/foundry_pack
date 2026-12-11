import { useMemo, useState } from "react";
import { Download, Link2, Loader2, Pencil, Wand2, X } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { useOps } from "@/lib/ops";
import { usePairing } from "@/lib/pairing";
import { useSession } from "@/lib/session";
import { selectCls } from "@/components/ops/HourlyEntry";
import { aggregatePartMoulds } from "../../../functions/_shared/partmoulds";
import { MAX_CAVITY, MAX_PAIR, nextPairCode, pairTotals, partKey, type PairStatus, type PartPairing as Row } from "../../../functions/_shared/pairing";

const STATUS_TEXT: Record<PairStatus, string> = { paired: "Paired", incomplete: "Needs a partner", single: "Not paired" };
const SOURCE_TEXT = { pattern: "Pattern & Tooling", local: "This app" } as const;

function downloadCsv(name: string, head: string[], rows: (string | number | null)[][]) {
  const esc = (v: string | number | null) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [head.map(esc).join(","), ...rows.map((r) => r.map(esc).join(","))];
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["﻿" + lines.join("\n")], { type: "text/csv;charset=utf-8" }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

/**
 * Part pairing: which parts share one mould, and how many pieces of each one mould gives.
 * Parts on an approved layout in Pattern & Tooling take its cavities and Pair Group ID (read-only here).
 * Other parts get their cavities and a pair code here.
 */
export default function PartPairing() {
  const s = useSession();
  const ops = useOps();
  const canEdit = s.canAny(["entry.edit", "admin.settings"]);
  const { pairing, pattern, loaded, reload, pairOf } = usePairing();
  const [edit, setEdit] = useState<{ part_no: string; cavity: string; pair_code: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<"" | PairStatus>("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const codes = useMemo(() => [...new Set(pairing.parts.filter((p) => p.source === "local" && p.pair).map((p) => p.pair))].sort(), [pairing]);
  const counts = useMemo(() => {
    const c = { paired: 0, incomplete: 0, single: 0 };
    for (const p of pairing.parts) c[p.status]++;
    return { ...c, pairs: pairing.groups.filter((g) => g.complete).length };
  }, [pairing]);

  const list = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return pairing.parts.filter((p) => {
      if (status && p.status !== status) return false;
      const hay = `${p.part_no} ${p.part_name} ${p.customers.join(" ")} ${p.pair} ${p.patterns.join(" ")}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [pairing, q, status]);

  // Pair-wise production over the chosen dates, with the balance between the parts of each pair.
  const scoped = useMemo(() => ops.entries.filter((e) => (!from || e.date >= from) && (!to || e.date <= to)), [ops.entries, from, to]);
  const totals = useMemo(() => {
    const per = new Map(aggregatePartMoulds(scoped, pairOf).map((a) => [partKey(a.part_no), a.total_moulds]));
    return pairTotals(scoped, pairing, per);
  }, [scoped, pairing, pairOf]);

  const editable = (p: Row) => canEdit && p.source !== "pattern";

  const save = async () => {
    if (!edit) return;
    setBusy(true);
    try {
      await api("pairs.save", { part_no: edit.part_no, cavity: Number(edit.cavity), pair_code: edit.pair_code });
      toast.success("Pairing saved");
      setEdit(null);
      await reload();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const clear = async (p: Row) => {
    if (!confirm(`Clear the cavities and pair of ${p.part_no}? Hours already entered are counted again without the pair.`)) return;
    try {
      await api("pairs.delete", { part_no: p.part_no });
      toast.success("Pairing cleared");
      setEdit(null);
      await reload();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold tracking-tight">Part pairing</h2>
        <p className="text-sm text-muted-foreground">
          One pattern can make two or more different parts in every mould, for example a left-hand and a right-hand part. Paired parts are chosen together in the hourly entry, and each part counts every mould of the pair. Cavities (pieces of the part in one mould) give the estimated pieces.
        </p>
      </div>
      {!pattern.linked && <p className="rounded-md bg-muted px-3 py-2 text-sm">Pattern & Tooling isn't connected, so cavities and pairs are set here.</p>}
      {pattern.linked && !pattern.error && <p className="rounded-md bg-muted px-3 py-2 text-sm">Parts on an approved layout in Pattern & Tooling take its cavities and Pair Group ID (change them there). Other parts are set here.</p>}
      {pattern.linked && pattern.error && <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">Pattern & Tooling couldn't be reached ({pattern.error}), so only the pairs set here are used for now.</p>}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {([["Parts", pairing.parts.length], ["Pairs (complete)", counts.pairs], ["Not paired", counts.single], ["Needs a partner", counts.incomplete]] as const).map(([label, n]) => (
          <Card key={label} className="p-4">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="text-2xl font-semibold tabular-nums">{n}</p>
          </Card>
        ))}
      </div>

      <Card className="p-0">
        <div className="flex flex-wrap items-end gap-3 border-b p-3">
          <div className="mr-auto">
            <h3 className="font-semibold">Pair-wise production</h3>
            <p className="text-xs text-muted-foreground">Moulds made with the whole pair running. Per part: moulds over every hour it ran, and moulds × cavities. The gap shows how far the parts are apart (for parts that ship together).</p>
          </div>
          <div className="space-y-1"><Label htmlFor="pp-from">From date</Label><Input id="pp-from" type="date" className="w-40" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor="pp-to">To date</Label><Input id="pp-to" type="date" className="w-40" value={to} onChange={(e) => setTo(e.target.value)} /></div>
          <Button
            variant="outline"
            disabled={!totals.length}
            onClick={() =>
              downloadCsv(
                `pair-production${from ? "-from-" + from : ""}${to ? "-to-" + to : ""}.csv`,
                ["Pair", "From", "Moulds together", "Hours", "Estimated pieces (together)", "Part number", "Cavities", "Part moulds", "Part estimated pieces", "Pieces gap"],
                totals.flatMap((t) => t.parts.map((x) => [t.pair_code, SOURCE_TEXT[t.source], t.moulds, t.hours, t.pair_pieces, x.part_no, x.cavity, x.moulds, x.estimated_pieces, t.pieces_gap])),
              )
            }
          >
            <Download className="mr-1.5 h-4 w-4" />CSV
          </Button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr><th className="p-3">Pair</th><th className="p-3 text-right">Moulds together</th><th className="p-3 text-right">Hours</th><th className="p-3 text-right">Est. pieces*</th><th className="p-3">Parts (moulds · est. pieces)</th><th className="p-3 text-right">Gap*</th></tr>
            </thead>
            <tbody>
              {totals.length === 0 && <tr><td colSpan={6} className="p-6 text-center text-muted-foreground">{pairing.groups.some((g) => g.complete) ? "No moulds for the pairs in these dates." : "No complete pairs yet."}</td></tr>}
              {totals.map((t) => (
                <tr key={t.pair_code} className="border-t align-top">
                  <td className="whitespace-nowrap p-3"><Badge variant="outline" className="gap-1"><Link2 className="h-3 w-3" />{t.pair_code}</Badge><span className="block pt-1 text-xs text-muted-foreground">{SOURCE_TEXT[t.source]}</span></td>
                  <td className="p-3 text-right tabular-nums">{t.moulds.toLocaleString()}</td>
                  <td className="p-3 text-right tabular-nums">{t.hours}</td>
                  <td className="p-3 text-right tabular-nums">{t.pair_pieces === null ? "–" : `~${t.pair_pieces.toLocaleString()}`}</td>
                  <td className="p-3">
                    {t.parts.map((x) => (
                      <span key={x.part_no} className="block tabular-nums">{x.part_no}: {x.moulds.toLocaleString()} moulds · {x.estimated_pieces === null ? "cavities unknown" : `~${x.estimated_pieces.toLocaleString()} pcs (${x.cavity}/mould)`}</span>
                    ))}
                  </td>
                  <td className={"p-3 text-right tabular-nums" + (t.pieces_gap ? " text-destructive" : "")}>{t.pieces_gap === null ? "–" : t.pieces_gap.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="border-t p-3 text-xs text-muted-foreground">* Estimates: moulds × cavities, not a count of good castings.</p>
      </Card>

      <Card className="p-0">
        <div className="flex flex-wrap items-center gap-2 border-b p-3">
          <p className="mr-auto text-sm font-medium">{list.length} of {pairing.parts.length} parts</p>
          <Input aria-label="Search parts" placeholder="Search part, customer, pair or pattern" value={q} onChange={(e) => setQ(e.target.value)} className="w-full sm:w-64" />
          <select aria-label="Pair status" className={selectCls + " w-auto"} value={status} onChange={(e) => setStatus(e.target.value as "" | PairStatus)}>
            <option value="">Any pairing</option>
            <option value="paired">Paired</option>
            <option value="incomplete">Needs a partner</option>
            <option value="single">Not paired</option>
          </select>
          <Button
            variant="outline"
            disabled={!list.length}
            onClick={() =>
              downloadCsv(
                "part-pairing.csv",
                ["Part number", "Part name", "Customers", "Cavities", "Pair", "Status", "Paired with", "From", "Patterns", "Note"],
                list.map((p) => [p.part_no, p.part_name, p.customers.join(" / "), p.cavity, p.pair, STATUS_TEXT[p.status], p.partners.join(", "), p.source ? SOURCE_TEXT[p.source] : "", p.patterns.join(", "), p.note]),
              )
            }
          >
            <Download className="mr-1.5 h-4 w-4" />CSV
          </Button>
        </div>
        {canEdit && <p className="border-b px-3 py-2 text-xs text-muted-foreground">Give two parts the same pair code to pair them (a pair set here holds at most {MAX_PAIR} parts; codes starting PG- belong to Pattern & Tooling). Cavities: 1 to {MAX_CAVITY}.</p>}
        <div className="max-h-[32rem] overflow-auto">
          <datalist id="pp-codes">{codes.map((c) => <option key={c} value={c} />)}</datalist>
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-muted text-left text-xs text-muted-foreground">
              <tr><th className="p-3">Part number</th><th className="p-3">Part name</th><th className="p-3 text-right">Cavities</th><th className="p-3">Pair</th><th className="p-3">Paired with</th><th className="p-3">From</th>{canEdit && <th className="p-3" />}</tr>
            </thead>
            <tbody>
              {!loaded && <tr><td colSpan={7} className="p-6 text-center text-muted-foreground">Loading parts…</td></tr>}
              {loaded && list.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-muted-foreground">No parts found. Parts are added in Admin, or come from Product & Engineering.</td></tr>}
              {list.map((p) =>
                edit && partKey(edit.part_no) === partKey(p.part_no) ? (
                  <tr key={p.part_no} className="border-t bg-muted/40">
                    <td className="p-3 font-medium">{p.part_no}</td>
                    <td className="p-3">{p.part_name || "–"}</td>
                    <td className="p-2"><Input aria-label="Cavities" type="number" min={1} max={MAX_CAVITY} step={1} className="h-9 w-20 text-right" value={edit.cavity} onChange={(e) => setEdit({ ...edit, cavity: e.target.value })} /></td>
                    <td className="p-2"><Input aria-label="Pair code" list="pp-codes" className="h-9 w-28" value={edit.pair_code} onChange={(e) => setEdit({ ...edit, pair_code: e.target.value.toUpperCase() })} maxLength={30} placeholder="PR-001" /></td>
                    <td className="p-2"><Button type="button" variant="outline" size="sm" onClick={() => setEdit({ ...edit, pair_code: nextPairCode(codes) })}><Wand2 className="mr-1 h-4 w-4" />New code</Button></td>
                    <td className="p-3 text-xs text-muted-foreground">This app</td>
                    <td className="whitespace-nowrap p-2 text-right">
                      <Button size="sm" disabled={busy} onClick={() => void save()}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save"}</Button>
                      <Button size="sm" variant="outline" className="ml-1" onClick={() => setEdit(null)}><X className="h-4 w-4" /></Button>
                    </td>
                  </tr>
                ) : (
                  <tr key={p.part_no} className="border-t align-top">
                    <td className="p-3 font-medium tabular-nums">{p.part_no}{p.customers.length > 0 && <span className="block text-xs font-normal text-muted-foreground">{p.customers.join(" / ")}</span>}</td>
                    <td className="p-3">{p.part_name || "–"}{p.note && <span className="block text-xs text-amber-700">{p.note}</span>}</td>
                    <td className="p-3 text-right tabular-nums">{p.cavity ?? (p.source === "pattern" ? "varies" : "–")}</td>
                    <td className="whitespace-nowrap p-3">
                      {p.pair ? <Badge variant={p.status === "paired" ? "default" : "outline"} className="gap-1"><Link2 className="h-3 w-3" />{p.pair}</Badge> : <span className="text-muted-foreground">–</span>}
                      {p.status === "incomplete" && <span className="ml-2 text-xs text-destructive">needs a partner</span>}
                    </td>
                    <td className="p-3">{p.partners.join(", ") || "–"}</td>
                    <td className="p-3 text-xs text-muted-foreground">{p.source === "pattern" ? `Pattern & Tooling${p.patterns.length ? ` (${p.patterns.join(", ")})` : ""}` : p.source === "local" ? "This app" : "Not set"}</td>
                    {canEdit && (
                      <td className="whitespace-nowrap p-3 text-right">
                        {editable(p) && (
                          <>
                            <Button size="icon" variant="ghost" aria-label={`Edit pairing of ${p.part_no}`} onClick={() => setEdit({ part_no: p.part_no, cavity: String(p.cavity ?? 1), pair_code: p.pair })}><Pencil className="h-4 w-4" /></Button>
                            {p.source === "local" && <Button size="icon" variant="ghost" aria-label={`Clear pairing of ${p.part_no}`} onClick={() => void clear(p)}><X className="h-4 w-4" /></Button>}
                          </>
                        )}
                      </td>
                    )}
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
