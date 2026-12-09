import { useCallback, useEffect, useState } from "react";
import { Pencil, Plus, Trash2, UserPlus, X } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cloud } from "@/integrations/cloud/client";
import { PAGES, ROLES, useAuth, type AppUser, type Perm, type RoleRow } from "@/lib/auth";

const ACTIONS = ["create", "read", "update", "delete"] as const;
const sel = "h-9 rounded-md border border-input bg-background px-2 text-sm";
const fn = <T,>(body: Record<string, unknown>) => cloud.functions.invoke<T>("auth", body);

export default function UsersAccess() {
  const { can, email: me, reload } = useAuth();
  const [users, setUsers] = useState<RoleRow[] | null>(null);
  const [logins, setLogins] = useState<AppUser[]>([]);
  const [perms, setPerms] = useState<Perm[]>([]);
  const [err, setErr] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newRole, setNewRole] = useState("supervisor");
  const [edit, setEdit] = useState<{ email: string; newEmail: string; name: string; password: string } | null>(null);
  const [mk, setMk] = useState<{ name: string; email: string; password: string; role: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const cC = can("users", "create"), cU = can("users", "update"), cD = can("users", "delete");

  const load = useCallback(async () => {
    try {
      const [u, p, l] = await Promise.all([
        cloud.from<RoleRow>("user_roles").list({ order: "email" }),
        cloud.from<Perm>("role_permissions").list(),
        cloud.from<AppUser>("app_users").list().catch(() => [] as AppUser[]),
      ]);
      setUsers(u); setPerms(p); setLogins(l); setErr("");
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not load"); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const run = async (f: () => Promise<unknown>, ok: string) => {
    try { await f(); toast.success(ok); await load(); await reload(); } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); }
  };
  const add = () => {
    const e = newEmail.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(e)) return toast.error("Enter a valid email");
    if (users?.some((u) => u.email === e)) return toast.error("That email already has a role");
    run(async () => { await cloud.from("user_roles").insert({ id: crypto.randomUUID(), email: e, role: newRole }); setNewEmail(""); }, "Role assigned");
  };
  const toggle = (p: Perm, a: (typeof ACTIONS)[number]) => {
    const k = `can_${a}` as const;
    run(() => cloud.from<Perm>("role_permissions").update({ id: p.id }, { [k]: p[k] ? 0 : 1 }), "Permission updated");
  };
  const nameOf = (email: string) => logins.find((l) => l.email === email)?.name || "";

  const saveEdit = async () => {
    if (!edit) return;
    if (edit.password && edit.password.length < 8) return toast.error("Password must be at least 8 characters");
    setBusy(true);
    try {
      await fn({ action: "update", email: edit.email, newEmail: edit.newEmail, name: edit.name, password: edit.password });
      toast.success(edit.email === me && edit.newEmail.trim().toLowerCase() !== edit.email ? "Saved. Sign in again with the new email." : "User updated");
      const changedSelf = edit.email === me && edit.newEmail.trim().toLowerCase() !== edit.email;
      setEdit(null);
      if (changedSelf) { cloud.auth.signOut(); return; }
      await load(); await reload();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); }
    setBusy(false);
  };
  const saveNew = async () => {
    if (!mk) return;
    setBusy(true);
    try {
      await fn({ action: "create", ...mk });
      toast.success("Login created");
      setMk(null);
      await load();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); }
    setBusy(false);
  };

  if (err) return <p role="alert" className="glass-panel rounded-xl p-4 text-sm text-destructive">{err}</p>;
  if (!users) return <div className="glass-panel h-40 animate-pulse rounded-xl" />;

  return (
    <div className="space-y-6">
      <section className="glass-panel space-y-3 rounded-xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">People and roles</h2>
          {cC && !mk && <Button size="sm" onClick={() => setMk({ name: "", email: "", password: "", role: "supervisor" })}><UserPlus className="mr-1.5 h-4 w-4" />Create login</Button>}
        </div>
        <p className="text-sm text-muted-foreground">Each person needs a login and a role. Without a role they see "No access".</p>

        {mk && (
          <div className="space-y-3 rounded-lg border bg-background/60 p-3">
            <div className="flex items-center justify-between"><h3 className="font-medium">New login</h3><Button size="icon" variant="ghost" aria-label="Close" onClick={() => setMk(null)}><X className="h-4 w-4" /></Button></div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5"><Label htmlFor="mk-name">Name</Label><Input id="mk-name" value={mk.name} onChange={(e) => setMk({ ...mk, name: e.target.value })} /></div>
              <div className="space-y-1.5"><Label htmlFor="mk-email">Email</Label><Input id="mk-email" type="email" value={mk.email} onChange={(e) => setMk({ ...mk, email: e.target.value })} /></div>
              <div className="space-y-1.5"><Label htmlFor="mk-pw">Password (8+ characters)</Label><Input id="mk-pw" type="text" autoComplete="new-password" value={mk.password} onChange={(e) => setMk({ ...mk, password: e.target.value })} /></div>
              <div className="space-y-1.5"><Label htmlFor="mk-role">Role</Label><select id="mk-role" className={sel + " w-full"} value={mk.role} onChange={(e) => setMk({ ...mk, role: e.target.value })}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select></div>
            </div>
            <Button size="sm" disabled={busy || !mk.email || mk.password.length < 8} onClick={saveNew}>{busy ? "Creating…" : "Create login"}</Button>
          </div>
        )}

        {edit && (
          <div className="space-y-3 rounded-lg border bg-background/60 p-3">
            <div className="flex items-center justify-between"><h3 className="font-medium">Edit {edit.email}</h3><Button size="icon" variant="ghost" aria-label="Close" onClick={() => setEdit(null)}><X className="h-4 w-4" /></Button></div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5"><Label htmlFor="ed-name">Name</Label><Input id="ed-name" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></div>
              <div className="space-y-1.5"><Label htmlFor="ed-email">Email</Label><Input id="ed-email" type="email" value={edit.newEmail} onChange={(e) => setEdit({ ...edit, newEmail: e.target.value })} /></div>
              <div className="space-y-1.5"><Label htmlFor="ed-pw">New password</Label><Input id="ed-pw" type="text" autoComplete="new-password" placeholder="Leave blank to keep" value={edit.password} onChange={(e) => setEdit({ ...edit, password: e.target.value })} /></div>
            </div>
            <p className="text-xs text-muted-foreground">Their role and shift move with a new email. They sign in with the new email and password next time.</p>
            <Button size="sm" disabled={busy} onClick={saveEdit}>{busy ? "Saving…" : "Save changes"}</Button>
          </div>
        )}

        {cC && (
          <div className="flex flex-wrap gap-2">
            <Input className="h-9 max-w-xs" placeholder="Assign a role to an existing email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} aria-label="Email" />
            <select className={sel} value={newRole} onChange={(e) => setNewRole(e.target.value)} aria-label="Role">{ROLES.map((r) => <option key={r}>{r}</option>)}</select>
            <Button size="sm" variant="outline" onClick={add}><Plus className="mr-1.5 h-4 w-4" />Assign role</Button>
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-2">Name</th><th>Email</th><th>Role</th><th className="w-20" /></tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-t">
                  <td className="py-2">{nameOf(u.email) || <span className="text-muted-foreground">–</span>}</td>
                  <td>{u.email}{u.email === me && <span className="ml-2 text-xs text-muted-foreground">(you)</span>}</td>
                  <td>
                    <select className={sel} disabled={!cU || u.email === me} value={u.role} aria-label={`Role for ${u.email}`} onChange={(e) => run(() => cloud.from("user_roles").update({ id: u.id }, { role: e.target.value }), "Role changed")}>
                      {ROLES.map((r) => <option key={r}>{r}</option>)}
                    </select>
                  </td>
                  <td className="whitespace-nowrap">
                    {cU && <Button size="icon" variant="ghost" aria-label={`Edit ${u.email}`} onClick={() => { setMk(null); setEdit({ email: u.email, newEmail: u.email, name: nameOf(u.email), password: "" }); }}><Pencil className="h-4 w-4" /></Button>}
                    {cD && u.email !== me && <Button size="icon" variant="ghost" aria-label={`Remove ${u.email}`} onClick={() => window.confirm(`Remove the role of ${u.email}? They will lose access.`) && run(() => cloud.from("user_roles").remove({ id: u.id }), "Role removed")}><Trash2 className="h-4 w-4" /></Button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="glass-panel space-y-3 rounded-xl p-4">
        <h2 className="text-lg font-semibold">Permissions by page (Create · Read · Update · Delete)</h2>
        <p className="text-sm text-muted-foreground">Tick what each role may do on each page. Admin rows are locked so you can't lock yourself out.</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr><th className="py-2 text-left">Page</th>{ROLES.map((r) => <th key={r} colSpan={4} className="border-l px-2 capitalize">{r}</th>)}</tr>
              <tr><th />{ROLES.flatMap((r) => ACTIONS.map((a, i) => <th key={r + a} className={`px-1 font-normal ${i === 0 ? "border-l" : ""}`}>{a[0].toUpperCase()}</th>))}</tr>
            </thead>
            <tbody>
              {PAGES.map((pg) => (
                <tr key={pg.id} className="border-t">
                  <td className="py-2">{pg.label}</td>
                  {ROLES.flatMap((r) => {
                    const p = perms.find((x) => x.role === r && x.page === pg.id);
                    return ACTIONS.map((a, i) => (
                      <td key={r + a} className={`text-center ${i === 0 ? "border-l" : ""}`}>
                        {p ? <input type="checkbox" className="h-4 w-4 accent-[hsl(var(--primary))]" checked={!!p[`can_${a}` as const]} disabled={!cU || r === "admin"} onChange={() => toggle(p, a)} aria-label={`${r} ${a} ${pg.label}`} /> : "–"}
                      </td>
                    ));
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
