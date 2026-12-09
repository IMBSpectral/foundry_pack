import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "@/kit/cloud";
import { Badge, Card, ErrorText, Table, useAction } from "@/kit/ui";
import type { LotSummary } from "@/lib/model";
import { dash, lotLink, stageName, SyncBar } from "./common";
import type { Watch } from "./types";

type Row = Watch & { lot: LotSummary | null };

export function Watching() {
  const [d, setD] = useState<{ rows: Row[]; lastSynced: string | null }>();
  const load = useAction();
  const refresh = useCallback(() => load.run(async () => setD(await api("watch.list"))), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);
  return (
    <Card title="Lots on watch" actions={d ? <SyncBar lastSynced={d.lastSynced} onDone={() => void refresh()} /> : undefined}>
      <ErrorText>{load.error}</ErrorText>
      <p className="mb-2 text-xs text-muted-foreground">A watch is a note in this app only. It doesn't stop other apps from moving a lot.</p>
      <Table
        rows={d?.rows ?? []}
        empty="No lots on watch."
        cols={[
          { key: "lot_id", label: "Lot", render: (r) => <Link to={lotLink(r.lot_id)} className="font-medium hover:underline">{r.lot_id}</Link> },
          { key: "note", label: "Why" },
          { key: "by", label: "By" },
          { key: "at", label: "Since", render: (r) => r.at.slice(0, 10) },
          { key: "part", label: "Part", render: (r) => dash(r.lot?.part_no) },
          { key: "stage", label: "Furthest stage", render: (r) => (r.lot ? stageName(r.lot.stage) : <Badge tone="warn">Not in the copy</Badge>) },
          { key: "wip", label: "In WIP", className: "text-right", render: (r) => dash(r.lot?.wip) },
          { key: "flags", label: "", render: (r) => (r.lot?.flags.length ? <Badge tone="bad">{r.lot.flags.length} problem(s)</Badge> : null) },
        ]}
      />
    </Card>
  );
}
