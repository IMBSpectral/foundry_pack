import { useCallback, useEffect, useState } from "react";
import { Download, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { printAdminReport } from "@/lib/adminReport";
import { useSession, type Role } from "@/lib/session";
import { cn } from "@/lib/utils";
import { PERMS } from "../../../functions/_shared/perms";
import UsersAdmin, { type AdminUser } from "@/components/ops/UsersAdmin";
import Escalation from "@/components/ops/Escalation";
import MasterParts from "@/components/ops/MasterParts";

type U = AdminUser;

export default function Admin() {
  const s = useSession();
  const tabs = [
    s.can("admin.users") && { id: "users", label: "Users" },
    s.can("admin.roles") && { id: "roles", label: "Roles & permissions" },
    s.can("admin.settings") && { id: "esc", label: "Goal, escalation & shifts" },
    s.can("admin.settings") && { id: "parts", label: "Master Part Data" },
  ].filter(Boolean) as { id: string; label: string }[];
  const [tab, setTab] = useState(tabs[0]?.id ?? "users");
  const [users, setUsers] = useState<U[]>([]);

  const loadUsers = useCallback(async () => {
    if (!s.can("admin.users")) return;
    setUsers((await api<{ users: U[] }>("users.list")).users);
  }, [s]);
  useEffect(() => { loadUsers().catch((e) => toast.error(e.message)); }, [loadUsers]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Admin</h2>
          <p className="text-sm text-muted-foreground">Every change here is checked on the server against your role.</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => printAdminReport(users, s.roles, s.settings)}><Download className="mr-1.5 h-4 w-4" />Download PDF</Button>
      </div>
      <div className="flex gap-1 overflow-x-auto border-b">
        {tabs.map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)} className={cn("shrink-0 border-b-2 px-3 py-2 text-sm font-medium", tab === t.id ? "border-primary" : "border-transparent text-muted-foreground hover:text-foreground")}>{t.label}</button>
        ))}
      </div>
      {tab === "users" && <UsersAdmin users={users} reload={loadUsers} />}
      {tab === "roles" && <Roles users={users} />}
      {tab === "esc" && <Escalation />}
      {tab === "parts" && <MasterParts />}
    </div>
  );
}

function Roles({ users }: { users: U[] }) {
  const s = useSession();
  const [sel, setSel] = useState(s.roles[0]?.key ?? "");
  const [perms, setPerms] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const role: Role | undefined = s.roles.find((r) => r.key === sel);
  useEffect(() => { setPerms(role?.permissions ?? []); }, [role]);
  const locked = !!role?.locked;
  const groups = [...new Set(PERMS.map((p) => p.group))];

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      await s.reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-4 md:grid-cols-[240px_1fr]">
      <Card className="space-y-2 p-3">
        {s.roles.map((r) => (
          <button key={r.key} onClick={() => setSel(r.key)} className={cn("flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm", sel === r.key ? "bg-primary text-primary-foreground" : "hover:bg-muted")}>
            <span>{r.name}</span><span className="text-xs opacity-70">{users.filter((u) => u.role === r.key).length} users</span>
          </button>
        ))}
        <form
          className="flex gap-2 border-t pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            void run(async () => { const r = await api<{ key: string }>("roles.save", { name, permissions: [] }); setName(""); setSel(r.key); }, "Role added");
          }}
        >
          <Input aria-label="New role name" placeholder="New role name" value={name} onChange={(e) => setName(e.target.value)} />
          <Button type="submit" size="icon" aria-label="Add role" disabled={busy}><Plus className="h-4 w-4" /></Button>
        </form>
      </Card>
      <Card className="p-4">
        {!role ? <p className="text-sm text-muted-foreground">No role selected.</p> : (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold">{role.name}</h3>
              {!role.system && (
                <Button variant="outline" size="sm" disabled={busy} onClick={() => { if (confirm(`Delete the role "${role.name}"?`)) void run(async () => { await api("roles.delete", { key: role.key }); setSel(s.roles[0].key); }, "Role deleted"); }}>
                  <Trash2 className="mr-1.5 h-4 w-4" />Delete
                </Button>
              )}
            </div>
            {locked && <p className="rounded-md bg-muted p-3 text-sm text-muted-foreground">The Admin role always has every permission.</p>}
            {groups.map((g) => (
              <div key={g}>
                <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{g}</p>
                <div className="space-y-1.5">
                  {PERMS.filter((p) => p.group === g).map((p) => (
                    <label key={p.key} className="flex items-center gap-2 text-sm">
                      <input type="checkbox" className="h-4 w-4" disabled={locked} checked={locked || perms.includes(p.key)} onChange={(e) => setPerms((x) => (e.target.checked ? [...x, p.key] : x.filter((k) => k !== p.key)))} />
                      {p.label}
                    </label>
                  ))}
                </div>
              </div>
            ))}
            {!locked && (
              <Button disabled={busy} onClick={() => run(() => api("roles.save", { key: role.key, name: role.name, permissions: perms }), "Permissions saved")}>
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save permissions
              </Button>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
