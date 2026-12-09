import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { recordBadge } from "@/kit/revisions";
import { useSession } from "@/kit/session";
import { Badge, Button, Card, ErrorText, Search, Select, Table, useAction } from "@/kit/ui";
import { CONDITION_LABEL, type Cavity, type Condition, type LifeTone } from "@/lib/model";
import { PatternForm } from "./PatternForm";

export type PatternRow = {
  pattern_code: string;
  description: string;
  layout: Cavity[];
  total_cavities: number;
  pair_group_id: string | null;
  status: string;
  rev: string;
  pending_rev: string;
  condition: Condition;
  location: string;
  cycles: number;
  life_limit: number | null;
  life_used: number | null;
  life_tone: LifeTone;
};

const COND_TONE: Record<Condition, "good" | "info" | "warn" | "bad" | "muted"> = { available: "good", in_use: "info", repair: "warn", hold: "warn", retired: "muted" };
export const conditionBadge = (c: Condition) => <Badge tone={COND_TONE[c]}>{CONDITION_LABEL[c]}</Badge>;
export const lifeText = (r: Pick<PatternRow, "cycles" | "life_limit" | "life_used" | "life_tone">) => (
  <span className={r.life_tone === "bad" ? "font-medium text-red-700" : r.life_tone === "warn" ? "font-medium text-amber-700" : ""}>
    {r.cycles.toLocaleString()}
    {r.life_limit ? ` / ${r.life_limit.toLocaleString()} (${r.life_used}%)` : ""}
  </span>
);

function Stat({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div className="rounded-lg border bg-card px-4 py-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`text-2xl font-semibold ${tone ?? ""}`}>{value}</p>
    </div>
  );
}

export function Patterns() {
  const { can } = useSession();
  const nav = useNavigate();
  const [rows, setRows] = useState<PatternRow[]>([]);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("active");
  const [adding, setAdding] = useState(false);
  const load = useAction();
  const refresh = useCallback(() => load.run(async () => setRows((await api<{ patterns: PatternRow[] }>("patterns.list")).patterns)), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);

  const shown = useMemo(() => {
    const s = search.trim().toLowerCase();
    return rows.filter((r) => {
      const f =
        filter === "all" ||
        (filter === "active" && r.status !== "obsolete") ||
        (filter === "pending" && !!r.pending_rev) ||
        (filter === "repair" && (r.condition === "repair" || r.condition === "hold")) ||
        (filter === "life" && (r.life_tone === "warn" || r.life_tone === "bad")) ||
        (filter === "pairs" && !!r.pair_group_id && r.status !== "obsolete");
      return f && (!s || `${r.pattern_code} ${r.description} ${r.location} ${r.layout.map((l) => l.part_no).join(" ")}`.toLowerCase().includes(s));
    });
  }, [rows, search, filter]);
  const live = rows.filter((r) => r.status === "approved");

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Approved patterns" value={live.length} tone="text-emerald-700" />
        <Stat label="Pair groups" value={live.filter((r) => r.pair_group_id).length} />
        <Stat label="Under repair / on hold" value={live.filter((r) => r.condition === "repair" || r.condition === "hold").length} tone="text-amber-700" />
        <Stat label="Near or past end of life" value={live.filter((r) => r.life_tone === "warn" || r.life_tone === "bad").length} tone="text-red-700" />
      </div>
      <Card title="Patterns" actions={can("patterns.edit") && <Button size="sm" onClick={() => setAdding(true)}>New pattern</Button>}>
        <div className="mb-3 flex flex-wrap gap-2">
          <Search value={search} onChange={setSearch} placeholder="Search pattern, part, location" />
          <Select value={filter} onChange={(e) => setFilter(e.target.value)} className="w-56">
            <option value="active">Active (not retired)</option>
            <option value="pending">Waiting for approval</option>
            <option value="pairs">Pair groups</option>
            <option value="repair">Under repair / on hold</option>
            <option value="life">Near or past end of life</option>
            <option value="all">All</option>
          </Select>
        </div>
        <ErrorText>{load.error}</ErrorText>
        <Table
          rows={shown}
          rowKey="pattern_code"
          empty={rows.length ? "No patterns match." : "No patterns yet."}
          onRow={(r) => nav(`/patterns/${encodeURIComponent(r.pattern_code)}`)}
          cols={[
            { key: "pattern_code", label: "Pattern", render: (r) => <span className="font-medium">{r.pattern_code}</span> },
            { key: "layout", label: "Parts × cavities", render: (r) => <span className="text-xs">{r.layout.map((l) => `${l.part_no} ×${l.cavities}`).join(" · ") || "—"}{r.pair_group_id && <Badge tone="info">Pair</Badge>}</span> },
            { key: "location", label: "Kept at" },
            { key: "condition", label: "Condition", render: (r) => conditionBadge(r.condition) },
            { key: "cycles", label: "Moulds made / life", render: lifeText },
            { key: "status", label: "Layout", render: (r) => <span className="flex gap-1">{recordBadge(r.status)}{r.rev && <Badge>Rev {r.rev}</Badge>}{r.pending_rev && <Badge tone="info">Rev {r.pending_rev} waiting</Badge>}</span> },
          ]}
        />
      </Card>
      <PatternForm
        open={adding}
        onClose={() => setAdding(false)}
        onSaved={(code) => {
          setAdding(false);
          toast.success(`${code} added as a draft`);
          nav(`/patterns/${encodeURIComponent(code)}`);
        }}
      />
    </div>
  );
}
