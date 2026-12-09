import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, Field, Input, Search, Table, useAction } from "@/kit/ui";
import { addDays, toCsv } from "@/lib/model";
import { boxLink, download, type Move, type StockRow } from "./common";
import { MoveForm, ReasonModal } from "./Forms";
import { MoveTable } from "./Today";

type Stock = StockRow & { process: string; core_weight_kg: number | null; box_status: string };

export function StockPage() {
  const { can } = useSession();
  const [stock, setStock] = useState<Stock[]>();
  const [moves, setMoves] = useState<{ from: string; to: string; rows: Move[] }>();
  const [range, setRange] = useState({ from: "", to: "" });
  const [find, setFind] = useState("");
  const [modal, setModal] = useState<{ kind: "issue" | "scrap"; preset?: { core_box: string; part_no: string; available: number } } | null>(null);
  const [removing, setRemoving] = useState<Move>();
  const load = useAction();
  const loadMoves = useCallback(
    (r: { from: string; to: string }) =>
      load.run(async () => {
        const m = await api<{ from: string; to: string; rows: Move[] }>("moves.list", r);
        setMoves(m);
        setRange({ from: m.from, to: m.to });
      }),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const refresh = useCallback(async () => {
    await load.run(async () => setStock((await api<{ stock: Stock[] }>("stock.list")).stock));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    void refresh();
    void load.run(async () => {
      const today = (await api<{ to: string }>("moves.list", {})).to;
      await loadMoves({ from: addDays(today, -6), to: today });
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const f = find.trim().toUpperCase();
  const rows = (stock ?? []).filter((s) => !f || s.part_no.toUpperCase().includes(f) || s.core_box.toUpperCase().includes(f)).map((s) => ({ ...s, id: `${s.part_no}|${s.core_box}` }));
  const edit = can("cores.edit");
  const done = () => {
    setModal(null);
    void refresh();
    void loadMoves(range);
  };

  return (
    <div className="space-y-4">
      <Card
        title="Core stock (OK cores not yet issued)"
        actions={
          <>
            <Search value={find} onChange={setFind} placeholder="Part or core box" />
            <Button size="sm" tone="outline" disabled={!rows.length} onClick={() => download("core-stock.csv", toCsv(rows, [
              { key: "part_no", label: "Part" },
              { key: "core_box", label: "Core box" },
              { key: "process", label: "Process" },
              { key: "ok", label: "OK cores made" },
              { key: "issued", label: "Issued to moulding" },
              { key: "scrapped", label: "Scrapped from stock" },
              { key: "available", label: "Available" },
            ]))}>Export CSV</Button>
            {edit && <Button size="sm" onClick={() => setModal({ kind: "issue" })}>Issue cores</Button>}
          </>
        }
      >
        <ErrorText>{load.error}</ErrorText>
        <Table
          rows={rows}
          empty={stock ? "No cores made yet." : "Loading…"}
          cols={[
            { key: "part_no", label: "Part", render: (r) => <span className="font-medium">{r.part_no}</span> },
            { key: "core_box", label: "Core box", render: (r) => <Link to={boxLink(r.core_box)} className="hover:underline">{r.core_box}</Link> },
            { key: "process", label: "Process", render: (r) => <span>{r.process} {r.box_status === "retired" && <Badge>Retired</Badge>}</span> },
            { key: "ok", label: "OK made", className: "text-right" },
            { key: "issued", label: "Issued", className: "text-right" },
            { key: "scrapped", label: "Scrapped", className: "text-right" },
            { key: "available", label: "Available", className: "text-right", render: (r) => <span className={r.available > 0 ? "font-semibold text-emerald-700" : "text-muted-foreground"}>{r.available.toLocaleString()}</span> },
            ...(edit
              ? [{
                  key: "x",
                  label: "",
                  render: (r: Stock) =>
                    r.available > 0 ? (
                      <span className="flex justify-end gap-1">
                        <Button size="sm" tone="outline" onClick={() => setModal({ kind: "issue", preset: r })}>Issue</Button>
                        <Button size="sm" tone="ghost" onClick={() => setModal({ kind: "scrap", preset: r })}>Scrap</Button>
                      </span>
                    ) : null,
                }]
              : []),
          ]}
        />
        <p className="mt-2 text-[11px] text-muted-foreground">Available = OK cores made − cores issued to moulding − cores scrapped from stock. Cores not yet inspected aren't counted.</p>
      </Card>
      <Card
        title="Issued and scrapped"
        actions={
          <div className="flex items-end gap-2">
            <Field label="From"><Input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} className="w-40" /></Field>
            <Field label="To"><Input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} className="w-40" /></Field>
            <Button size="sm" onClick={() => void loadMoves(range)}>Show</Button>
            <Button size="sm" tone="outline" disabled={!moves?.rows.length} onClick={() => moves && download(`core-issues-${moves.from}-to-${moves.to}.csv`, toCsv(moves.rows, [
              { key: "date", label: "Production date" },
              { key: "kind", label: "Type" },
              { key: "core_box", label: "Core box" },
              { key: "part_no", label: "Part" },
              { key: "qty", label: "Cores" },
              { key: "mould_ref", label: "Moulds reference" },
              { key: "pattern_code", label: "Pattern" },
              { key: "note", label: "Note" },
              { key: "by", label: "By" },
            ]))}>CSV</Button>
          </div>
        }
      >
        <MoveTable rows={moves?.rows ?? []} showDate onRemove={can("cores.approve") ? setRemoving : undefined} />
      </Card>
      <MoveForm open={!!modal} onClose={() => setModal(null)} onSaved={done} date={range.to} kind={modal?.kind ?? "issue"} preset={modal?.preset} />
      <ReasonModal
        open={!!removing}
        title="Remove stock entry"
        label="Why is it removed?"
        action="Remove"
        onClose={() => setRemoving(undefined)}
        onDone={async (note) => {
          await api("moves.remove", { id: removing!.id, note });
          toast.success("Removed");
          setRemoving(undefined);
          done();
        }}
      >
        {removing && <p className="text-sm">{removing.kind === "scrap" ? "Scrapped" : "Issued"} {removing.qty} × {removing.part_no} ({removing.core_box}) on {removing.date}. Removing it puts the cores back in stock.</p>}
      </ReasonModal>
    </div>
  );
}
