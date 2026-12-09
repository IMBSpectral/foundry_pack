import { useCallback, useEffect, useState } from "react";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, Table, useAction } from "@/kit/ui";
import type { Equipment } from "./common";
import { EquipmentForm } from "./Forms";

const STATUS: Record<string, string> = { in_use: "In use", out_for_calibration: "Out for calibration", retired: "Retired" };

export function EquipmentPage() {
  const { can } = useSession();
  const [d, setD] = useState<{ equipment: Equipment[]; today: string }>();
  const [form, setForm] = useState<{ item?: Equipment } | null>(null);
  const load = useAction();
  const refresh = useCallback(() => load.run(async () => setD(await api("equipment.list"))), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);
  const mgr = can("lab.approve");
  return (
    <Card title="Test equipment and calibration" actions={mgr && <Button size="sm" onClick={() => setForm({})}>New equipment</Button>}>
      <ErrorText>{load.error}</ErrorText>
      <Table
        rows={d?.equipment ?? []}
        onRow={mgr ? (item) => setForm({ item }) : undefined}
        empty={d ? "No equipment yet." : "Loading…"}
        cols={[
          { key: "code", label: "Code", render: (r) => <span className="font-medium">{r.code}</span> },
          { key: "name", label: "Name" },
          { key: "kind", label: "Kind" },
          { key: "status", label: "Status", render: (r) => STATUS[r.status] ?? r.status },
          { key: "last_cal", label: "Last calibrated", render: (r) => r.last_cal || "—" },
          {
            key: "cal_due",
            label: "Calibration due",
            render: (r) => (!r.cal_due ? "—" : <span>{r.cal_due} {r.status === "in_use" && d && r.cal_due < d.today && <Badge tone="bad">Overdue</Badge>}</span>),
          },
          { key: "notes", label: "Notes" },
        ]}
      />
      <p className="mt-2 text-[11px] text-muted-foreground">A sample tested on equipment past its calibration due date is flagged on the heat.</p>
      <EquipmentForm open={!!form} onClose={() => setForm(null)} onSaved={() => { setForm(null); void refresh(); }} item={form?.item} />
    </Card>
  );
}
