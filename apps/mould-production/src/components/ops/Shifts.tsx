import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { Card } from "@/components/ui/card";
import { api } from "@/lib/api";
import { settingNum, useSession } from "@/lib/session";
import { cn } from "@/lib/utils";
import { shiftRangeLabel, type Shift } from "../../../functions/_shared/shifts";

export interface RosterUser {
  uid: string;
  name: string;
  role: string;
  roleName: string;
  shift: "" | Shift;
}

/** Managers pick which shift each person is on; operators can only enter hours that belong to their own shift. */
export default function Shifts() {
  const s = useSession();
  const split = settingNum(s.settings, "shift_split", 12);
  const [users, setUsers] = useState<RosterUser[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setUsers((await api<{ users: RosterUser[] }>("shifts.list")).users);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const set = async (u: RosterUser, shift: "" | Shift) => {
    setBusy(u.uid);
    const before = users;
    setUsers((cur) => cur?.map((x) => (x.uid === u.uid ? { ...x, shift } : x)) ?? cur);
    try {
      await api("shifts.set", { uid: u.uid, shift });
      toast.success(shift ? `${u.name} is on Shift ${shift}` : `${u.name} removed from the shift`);
      await s.reload();
    } catch (e) {
      setUsers(before);
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const col = (shift: Shift) => (users ?? []).filter((u) => u.shift === shift);
  const none = (users ?? []).filter((u) => !u.shift);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold tracking-tight">Shifts</h2>
        <p className="text-sm text-muted-foreground">Choose Shift A or B for each person. An operator can only enter the hours of their own shift, so nobody can enter on the wrong shift. The shift length is set in Admin.</p>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {!users && !error && <div className="h-32 animate-pulse rounded-lg bg-muted" aria-label="Loading" />}
      {users && (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            {(["A", "B"] as Shift[]).map((sh) => (
              <Card key={sh} className="p-4">
                <h3 className="font-semibold">Shift {sh}</h3>
                <p className="mb-3 text-sm text-muted-foreground">{shiftRangeLabel(sh, split)}</p>
                {col(sh).length === 0 ? <p className="text-sm text-muted-foreground">Nobody assigned yet.</p> : (
                  <ul className="space-y-1 text-sm">
                    {col(sh).map((u) => <li key={u.uid} className="flex justify-between"><span className="font-medium">{u.name}</span><span className="text-muted-foreground">{u.roleName}</span></li>)}
                  </ul>
                )}
              </Card>
            ))}
          </div>
          <Card className="p-4">
            <h3 className="mb-1 font-semibold">Assign people</h3>
            {none.length > 0 && <p className="mb-3 text-sm text-muted-foreground">{none.length} without a shift: {none.filter((u) => u.role === "operator").length ? "operators without a shift can't enter hours." : "managers can still enter any hour."}</p>}
            <ul className="divide-y">
              {users.map((u) => (
                <li key={u.uid} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <div>
                    <p className="text-sm font-medium">{u.name}{u.uid === s.me?.uid ? " (you)" : ""}</p>
                    <p className="text-xs text-muted-foreground">{u.roleName}</p>
                  </div>
                  <div className="flex items-center gap-1" role="group" aria-label={`Shift for ${u.name}`}>
                    {busy === u.uid && <Loader2 className="mr-1 h-4 w-4 animate-spin text-muted-foreground" />}
                    {(["A", "B", ""] as const).map((sh) => (
                      <button
                        key={sh || "none"}
                        disabled={busy === u.uid}
                        aria-pressed={u.shift === sh}
                        onClick={() => void set(u, sh)}
                        className={cn("h-9 min-w-[64px] rounded-md border px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", u.shift === sh ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}
                      >
                        {sh ? `Shift ${sh}` : "None"}
                      </button>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        </>
      )}
    </div>
  );
}
