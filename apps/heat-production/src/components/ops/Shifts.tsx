import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { cloud } from "@/integrations/cloud/client";
import { useAuth, type RoleRow, type ShiftRow } from "@/lib/auth";
import { cn } from "@/lib/utils";

export const SHIFT_RANGE = { A: "7:00 AM – 7:00 PM", B: "7:00 PM – 7:00 AM" } as const;

/** Managers pick which shift each person is on; supervisors can only enter the hours of their own shift. */
export default function Shifts() {
  const { can, email: me, reload } = useAuth();
  const [people, setPeople] = useState<RoleRow[] | null>(null);
  const [rows, setRows] = useState<ShiftRow[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const cC = can("shifts", "create"), cU = can("shifts", "update"), cD = can("shifts", "delete");

  const load = useCallback(async () => {
    try {
      const [u, s] = await Promise.all([cloud.from<RoleRow>("user_roles").list({ order: "email" }), cloud.from<ShiftRow>("user_shifts").list()]);
      setPeople(u); setRows(s); setErr("");
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not load"); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const shiftOf = (email: string) => rows.find((r) => r.email === email)?.shift ?? "";
  const set = async (p: RoleRow, sh: "A" | "B" | "") => {
    const row = rows.find((r) => r.email === p.email);
    setBusy(p.email);
    try {
      if (!sh) await cloud.from("user_shifts").remove({ id: row!.id });
      else if (row) await cloud.from("user_shifts").update({ id: row.id }, { shift: sh });
      else await cloud.from("user_shifts").insert({ id: crypto.randomUUID(), email: p.email, shift: sh });
      toast.success(sh ? `${p.email} is on Shift ${sh}` : `${p.email} removed from the shift`);
      await load();
      await reload();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); } finally { setBusy(null); }
  };
  const allowedFor = (p: RoleRow, sh: "A" | "B" | "") => {
    const row = rows.find((r) => r.email === p.email);
    if (sh === "") return !!row && cD;
    return row ? cU : cC;
  };

  if (err) return <p role="alert" className="glass-panel rounded-xl p-4 text-sm text-destructive">{err}</p>;
  if (!people) return <div className="glass-panel h-40 animate-pulse rounded-xl" aria-label="Loading" />;
  const col = (sh: "A" | "B") => people.filter((p) => shiftOf(p.email) === sh);
  const none = people.filter((p) => !shiftOf(p.email));

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold tracking-tight">Shifts</h2>
        <p className="text-sm text-muted-foreground">Choose Shift A or B for each person. A supervisor only sees and enters the running hour of their own shift. Admins and managers can enter any hour.</p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {(["A", "B"] as const).map((sh) => (
          <div key={sh} className="glass-panel rounded-xl p-4">
            <h3 className="font-semibold">Shift {sh}</h3>
            <p className="mb-3 text-sm text-muted-foreground">{SHIFT_RANGE[sh]}</p>
            {col(sh).length === 0 ? <p className="text-sm text-muted-foreground">Nobody assigned yet.</p> : (
              <ul className="space-y-1 text-sm">{col(sh).map((p) => <li key={p.id} className="flex justify-between gap-2"><span className="truncate font-medium">{p.email}</span><span className="capitalize text-muted-foreground">{p.role}</span></li>)}</ul>
            )}
          </div>
        ))}
      </div>
      <div className="glass-panel rounded-xl p-4">
        <h3 className="mb-1 font-semibold">Assign people</h3>
        {none.length > 0 && <p className="mb-3 text-sm text-muted-foreground">{none.length} without a shift{none.some((p) => p.role === "supervisor") ? ": supervisors without a shift can't enter hours." : "."}</p>}
        <ul className="divide-y">
          {people.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{p.email}{p.email === me ? " (you)" : ""}</p>
                <p className="text-xs capitalize text-muted-foreground">{p.role}</p>
              </div>
              <div className="flex items-center gap-1" role="group" aria-label={`Shift for ${p.email}`}>
                {busy === p.email && <Loader2 className="mr-1 h-4 w-4 animate-spin text-muted-foreground" />}
                {(["A", "B", ""] as const).map((sh) => (
                  <button key={sh || "none"} type="button" disabled={busy === p.email || !allowedFor(p, sh)} aria-pressed={shiftOf(p.email) === sh} onClick={() => void set(p, sh)}
                    className={cn("h-9 min-w-[64px] rounded-md border px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50", shiftOf(p.email) === sh ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}>
                    {sh ? `Shift ${sh}` : "None"}
                  </button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
