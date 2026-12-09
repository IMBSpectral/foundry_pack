import { useCallback, useEffect, useState } from "react";
import { api } from "@/kit/cloud";
import { Button, Card, ErrorText, Table, useAction } from "@/kit/ui";
import { toCsv, type ReadyRow } from "@/lib/model";
import { download, type PartTotal } from "./common";
import { PartTable } from "./Today";

type Ready = { ordersState: { connected: boolean; error: string | null }; rows: ReadyRow[]; parts: PartTotal[] };

/** Dispatch-ready FG pieces against what each customer still has on order. */
export function ReadyPage() {
  const [d, setD] = useState<Ready>();
  const load = useAction();
  const refresh = useCallback(() => load.run(async () => setD(await api<Ready>("ready.list"))), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);
  const exportCsv = () =>
    d &&
    download(
      "ready-vs-ordered.csv",
      toCsv(d.rows, [
        { key: "customer_id", label: "Customer ID" },
        { key: "customer_name", label: "Customer" },
        { key: "part_no", label: "Part" },
        { key: "lines", label: "Open order lines" },
        { key: "next_due", label: "Next due" },
        { key: "balance", label: "Pieces still ordered" },
        { key: "fg_available", label: "FG pieces ready (part, shared)" },
        { key: "ready", label: "Can be sent now" },
      ]),
    );
  return (
    <div className="space-y-4">
      <Card title="Ready to dispatch vs ordered" actions={<Button size="sm" tone="outline" disabled={!d?.rows.length} onClick={exportCsv}>Export CSV</Button>}>
        <ErrorText>{load.error}</ErrorText>
        {d && !d.ordersState.connected ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Customer & Order isn't connected, so what customers have on order isn't known. FG stock by part is below.</p>
        ) : (
          <>
            {d?.ordersState.error && <ErrorText>Customer & Order couldn't be reached: {d.ordersState.error}</ErrorText>}
            <Table
              rows={(d?.rows ?? []).map((r) => ({ ...r, id: `${r.customer_id}|${r.part_no}` }))}
              empty={d ? "No open order lines." : "Loading…"}
              cols={[
                { key: "customer_name", label: "Customer", render: (r) => <span className="font-medium">{r.customer_name}</span> },
                { key: "part_no", label: "Part", render: (r) => <span className="font-medium">{r.part_no}</span> },
                { key: "next_due", label: "Next due" },
                { key: "lines", label: "Lines", className: "text-right" },
                { key: "balance", label: "Still ordered", className: "text-right", render: (r) => r.balance.toLocaleString() },
                { key: "fg_available", label: "Ready in FG (part)", className: "text-right", render: (r) => r.fg_available.toLocaleString() },
                { key: "ready", label: "Can be sent now", className: "text-right", render: (r) => <span className={r.ready >= r.balance ? "font-semibold text-emerald-700" : r.ready ? "font-semibold text-amber-700" : "text-red-700"}>{r.ready.toLocaleString()}</span> },
              ]}
            />
            <p className="mt-2 text-[11px] text-muted-foreground">FG stock isn't set aside per customer: the same ready pieces of a part show against every customer who ordered it, so don't add up "Can be sent now".</p>
          </>
        )}
      </Card>
      {d && (
        <Card title="Finished goods by part">
          <PartTable rows={d.parts} />
        </Card>
      )}
    </div>
  );
}
