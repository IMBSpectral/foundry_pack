import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, Search, Select, Table, useAction } from "@/kit/ui";
import { fmtDay, priorityBadge, Stat, statusBadge, type OrderRow } from "./common";
import { Demand } from "./Demand";
import { OrderForm, type OrderDraft } from "./OrderForm";

export type ListedOrder = OrderRow & { planned_moulds: number; planned_incl_drafts: number; remaining_moulds: number | null; last_planned: string | null; late_in_plan: boolean };

export function Orders() {
  const { can } = useSession();
  const nav = useNavigate();
  const [rows, setRows] = useState<ListedOrder[]>([]);
  const [status, setStatus] = useState("open");
  const [search, setSearch] = useState("");
  const [form, setForm] = useState<OrderDraft | null>(null);
  const [demandKey, setDemandKey] = useState(0);
  const load = useAction();
  const refresh = useCallback(() => load.run(async () => setRows((await api<{ orders: ListedOrder[] }>("orders.list", { status })).orders)), [status]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);

  const shown = useMemo(() => {
    const s = search.trim().toLowerCase();
    return rows.filter((r) => !s || `${r.order_id} ${r.customer} ${r.part_no} ${r.pattern_code}`.toLowerCase().includes(s));
  }, [rows, search]);
  const open = rows.filter((r) => r.status === "open");

  return (
    <div className="space-y-4">
      {status === "open" && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Open orders" value={open.length} />
          <Stat label="Overdue" value={open.filter((r) => r.overdue).length} tone="text-red-700" />
          <Stat label="Urgent" value={open.filter((r) => r.priority === "urgent").length} tone="text-amber-700" />
          <Stat label="Planned after due date" value={open.filter((r) => r.late_in_plan).length} tone="text-amber-700" />
        </div>
      )}
      <Card title="Production orders" actions={can("orders.edit") && <Button size="sm" onClick={() => setForm({ customer: "", part_no: "", qty: "", due_date: "", priority: "normal", pattern_code: "", cavities: "", note: "" })}>New order</Button>}>
        <div className="mb-3 flex flex-wrap gap-2">
          <Search value={search} onChange={setSearch} placeholder="Search order, customer, part, pattern" />
          <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-44">
            <option value="open">Open</option>
            <option value="overdue">Overdue</option>
            <option value="done">Done</option>
            <option value="cancelled">Cancelled</option>
            <option value="all">All</option>
          </Select>
        </div>
        <ErrorText>{load.error}</ErrorText>
        <Table
          rows={shown}
          rowKey="order_id"
          empty={rows.length ? "No orders match." : "No production orders yet."}
          onRow={(r) => nav(`/orders/${encodeURIComponent(r.order_id)}`)}
          cols={[
            { key: "priority", label: "Priority", render: (r) => priorityBadge(r.priority) },
            { key: "order_id", label: "Order", render: (r) => <span className="font-medium">{r.order_id}</span> },
            { key: "customer", label: "Customer" },
            { key: "part_no", label: "Part" },
            { key: "pattern_code", label: "Pattern", render: (r) => (r.pattern_code ? `${r.pattern_code} (${r.cavities} cav.)` : <span className="text-amber-700">Not chosen</span>) },
            { key: "qty", label: "Pieces", className: "text-right", render: (r) => r.qty.toLocaleString() },
            { key: "moulds_needed", label: "Moulds needed", className: "text-right", render: (r) => (r.moulds_needed ?? "—").toLocaleString() },
            {
              key: "planned",
              label: "Planned (approved / incl. drafts)",
              className: "text-right",
              render: (r) => (
                <span className={r.remaining_moulds ? "" : r.moulds_needed ? "text-emerald-700" : ""}>
                  {r.planned_moulds.toLocaleString()} / {r.planned_incl_drafts.toLocaleString()}
                  {r.remaining_moulds ? <span className="block text-[11px] text-muted-foreground">{r.remaining_moulds.toLocaleString()} to plan</span> : null}
                </span>
              ),
            },
            {
              key: "due_date",
              label: "Due",
              className: "whitespace-nowrap",
              render: (r) => (
                <span className="flex flex-col gap-0.5">
                  <span className={r.overdue ? "font-medium text-red-700" : ""}>{fmtDay(r.due_date)}</span>
                  {r.overdue && <Badge tone="bad">Overdue</Badge>}
                  {!r.overdue && r.late_in_plan && <Badge tone="warn">Planned to {fmtDay(r.last_planned!)}</Badge>}
                </span>
              ),
            },
            { key: "status", label: "Status", render: (r) => statusBadge(r.status) },
          ]}
        />
      </Card>

      <Demand
        key={demandKey}
        onMakeOrder={(d) => setForm({ demand_id: d.id, customer: d.customer, part_no: d.part_no, qty: String(d.qty), due_date: d.due_date, priority: "normal", pattern_code: "", cavities: "", note: d.note })}
      />

      <OrderForm
        open={!!form}
        initial={form}
        onClose={() => setForm(null)}
        onSaved={(id) => {
          const fromDemand = !!form?.demand_id;
          setForm(null);
          toast.success(`${id} created`);
          void refresh();
          if (fromDemand) setDemandKey((k) => k + 1);
        }}
      />
    </div>
  );
}
