import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, fmtDate, Search, Table, useAction } from "@/kit/ui";
import { batchLink, boxLink, LifeBadge, LinkState, partsText, type Batch, type Box, type MasterState, type Move, type StockRow } from "./common";
import { BoxForm } from "./Forms";
import { BatchTable, MoveTable } from "./Today";

type ListBox = Box & { available: { part_no: string; available: number }[]; unknown_parts: string[] };

export function Boxes() {
  const { can } = useSession();
  const nav = useNavigate();
  const [d, setD] = useState<{ boxes: ListBox[]; partsState: MasterState }>();
  const [find, setFind] = useState("");
  const [adding, setAdding] = useState(false);
  const load = useAction();
  const refresh = useCallback(() => load.run(async () => setD(await api("boxes.list"))), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);
  const f = find.trim().toUpperCase();
  const rows = (d?.boxes ?? []).filter((b) => !f || b.code.toUpperCase().includes(f) || b.parts.some((p) => p.part_no.toUpperCase().includes(f)) || b.description.toUpperCase().includes(f));
  return (
    <Card title="Core boxes" actions={<><Search value={find} onChange={setFind} placeholder="Core box or part" />{can("cores.approve") && <Button size="sm" onClick={() => setAdding(true)}>New core box</Button>}</>}>
      <ErrorText>{load.error}</ErrorText>
      {d && <p className="mb-2"><LinkState name="Product & Engineering (parts)" state={d.partsState} /></p>}
      <Table
        rows={rows}
        onRow={(b) => nav(boxLink(b.code))}
        empty={d ? "No core boxes yet." : "Loading…"}
        cols={[
          { key: "code", label: "Core box", render: (r) => <span className="font-medium">{r.code}{r.rev && <span className="text-muted-foreground"> rev {r.rev}</span>} {r.status === "retired" && <Badge>Retired</Badge>}</span> },
          { key: "parts", label: "Parts (cores per casting)", render: (r) => <span className="text-xs">{partsText(r.parts)} {r.unknown_parts.length > 0 && <Badge tone="warn">Not in Product: {r.unknown_parts.join(", ")}</Badge>}</span> },
          { key: "process", label: "Process" },
          { key: "cores_per_box", label: "Cores / box", className: "text-right" },
          { key: "core_weight_kg", label: "Core kg", className: "text-right", render: (r) => r.core_weight_kg ?? "—" },
          { key: "life", label: "Box life", render: (r) => <span className="text-xs">{r.life.shots.toLocaleString()}{r.box_life ? ` / ${r.box_life.toLocaleString()}` : ""} shots <LifeBadge life={r.life} /></span> },
          { key: "available", label: "In stock", render: (r) => <span className="text-xs">{r.available.map((a) => `${a.part_no}: ${a.available}`).join(" · ") || "—"}</span> },
        ]}
      />
      <BoxForm open={adding} onClose={() => setAdding(false)} onSaved={(code) => { setAdding(false); nav(boxLink(code)); }} />
    </Card>
  );
}

export function BoxDetail() {
  const { code = "" } = useParams();
  const { can } = useSession();
  const nav = useNavigate();
  const [d, setD] = useState<{ box: Box; batches: Batch[]; moves: Move[]; stock: StockRow[] }>();
  const [editing, setEditing] = useState(false);
  const load = useAction();
  const refresh = useCallback(() => load.run(async () => setD(await api("boxes.get", { code }))), [code]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);
  const b = d?.box;
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Button size="sm" tone="ghost" onClick={() => nav("/boxes")}>←</Button>
        <h1 className="flex-1 text-xl font-semibold">Core box {b?.code ?? code} {b?.status === "retired" && <Badge>Retired</Badge>}</h1>
        {b && can("cores.approve") && <Button size="sm" onClick={() => setEditing(true)}>Edit</Button>}
      </div>
      <ErrorText>{load.error}</ErrorText>
      {b && d && (
        <>
          <div className="grid gap-4 lg:grid-cols-3">
            <Card title="Box">
              <dl className="space-y-1 text-sm">
                <div><dt className="inline text-muted-foreground">Description: </dt><dd className="inline">{b.description || "—"}</dd></div>
                <div><dt className="inline text-muted-foreground">Revision: </dt><dd className="inline">{b.rev || "—"}</dd></div>
                <div><dt className="inline text-muted-foreground">Process: </dt><dd className="inline">{b.process}</dd></div>
                <div><dt className="inline text-muted-foreground">Cores per box (shot): </dt><dd className="inline">{b.cores_per_box}</dd></div>
                <div><dt className="inline text-muted-foreground">Core weight: </dt><dd className="inline">{b.core_weight_kg === null ? "—" : `${b.core_weight_kg} kg`}</dd></div>
                <div><dt className="inline text-muted-foreground">Notes: </dt><dd className="inline">{b.notes || "—"}</dd></div>
                <div className="text-xs text-muted-foreground">Last changed by {b.updated_by || "—"} · {fmtDate(b.updated_at)}</div>
              </dl>
            </Card>
            <Card title="Box life">
              <p className="text-2xl font-semibold">{b.life.shots.toLocaleString()} <span className="text-sm font-normal text-muted-foreground">shots{b.box_life ? ` of ${b.box_life.toLocaleString()}` : ""}</span></p>
              <p className="mt-1"><LifeBadge life={b.life} /></p>
              <p className="mt-2 text-xs text-muted-foreground">{b.cores_made.toLocaleString()} cores made here ÷ {b.cores_per_box} per shot{b.shots_before ? ` + ${b.shots_before.toLocaleString()} shots before` : ""}.{b.life.left !== null && ` ${b.life.left.toLocaleString()} shots left.`}</p>
            </Card>
            <Card title="Parts and stock">
              <Table
                rows={b.parts.map((p) => ({ ...p, available: d.stock.find((s) => s.part_no.toUpperCase() === p.part_no.toUpperCase())?.available ?? 0 }))}
                rowKey="part_no"
                cols={[
                  { key: "part_no", label: "Part", render: (r) => <span className="font-medium">{r.part_no}</span> },
                  { key: "cores_per_piece", label: "Cores / casting", className: "text-right" },
                  { key: "available", label: "In stock", className: "text-right" },
                ]}
              />
            </Card>
          </div>
          <Card title="Recent batches"><BatchTable rows={d.batches} showDate onRow={(x) => nav(batchLink(x.batch_id))} /></Card>
          <Card title="Recent issues and scrap"><MoveTable rows={d.moves} showDate /></Card>
          <BoxForm open={editing} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); void refresh(); }} box={b} />
        </>
      )}
    </div>
  );
}
