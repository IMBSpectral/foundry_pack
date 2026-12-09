import { useState, type FormEvent } from "react";
import { Loader2, Pencil, Plus, Trash2, UserPlus, Wand2, X } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { selectCls } from "@/components/ops/HourlyEntry";

export interface AdminUser { uid: string; name: string; role: string; email?: string; hasLogin?: boolean }

const genPassword = () => {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const a = crypto.getRandomValues(new Uint32Array(12));
  return Array.from(a, (n) => chars[n % chars.length]).join("");
};

function UserForm({ user, onDone, onCancel }: { user?: AdminUser; onDone: () => Promise<void>; onCancel: () => void }) {
  const s = useSession();
  const isAdmin = s.me?.role === "admin";
  const editing = !!user;
  const [name, setName] = useState(user?.name ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState(user?.role ?? "operator");
  const [busy, setBusy] = useState(false);
  const roles = s.roles.filter((r) => isAdmin || r.key !== "admin");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (editing) await api("users.update", { uid: user!.uid, name, email, role, ...(password ? { password } : {}) });
      else await api("users.create", { name, email, password, role });
      toast.success(editing ? "User updated" : "User added");
      await onDone();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="p-4">
      <form onSubmit={submit} className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold">{editing ? `Edit ${user!.name}` : "Add a user"}</h3>
          <Button type="button" variant="ghost" size="icon" aria-label="Close" onClick={onCancel}><X className="h-4 w-4" /></Button>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="u-name">Name</Label>
            <Input id="u-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Shown in entries and alerts" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="u-email">Email (used to sign in)</Label>
            <Input id="u-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} disabled={editing && !user!.hasLogin} />
          </div>
          {(!editing || isAdmin) && (
            <div className="space-y-1.5">
              <Label htmlFor="u-pass">{editing ? "New password" : "Password"}</Label>
              <div className="flex gap-2">
                <Input id="u-pass" type="text" autoComplete="off" minLength={8} required={!editing} value={password} onChange={(e) => setPassword(e.target.value)} placeholder={editing ? "Leave blank to keep the current one" : "At least 8 characters"} />
                <Button type="button" variant="outline" size="icon" aria-label="Generate a password" onClick={() => setPassword(genPassword())}><Wand2 className="h-4 w-4" /></Button>
              </div>
              <p className="text-xs text-muted-foreground">{editing ? "Only Admins can change passwords." : "Share it with the person; an Admin can reset it later."}</p>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="u-role">Role</Label>
            <select id="u-role" className={selectCls} value={role} onChange={(e) => setRole(e.target.value)}>
              {roles.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}
            </select>
          </div>
        </div>
        {editing && !isAdmin && <p className="rounded-md bg-muted p-3 text-sm text-muted-foreground">Passwords can only be changed by an Admin.</p>}
        <div className="flex gap-2">
          <Button type="submit" disabled={busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{editing ? "Save changes" : "Add user"}</Button>
          <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>
        </div>
      </form>
    </Card>
  );
}

export default function UsersAdmin({ users, reload }: { users: AdminUser[]; reload: () => Promise<void> }) {
  const s = useSession();
  const [form, setForm] = useState<null | "add" | string>(null);
  const [q, setQ] = useState("");
  const shown = users.filter((u) => `${u.name} ${u.email ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()));
  const editUser = users.find((u) => u.uid === form);

  const done = async () => {
    setForm(null);
    await reload();
    await s.reload();
  };
  const remove = async (u: AdminUser) => {
    if (!confirm(`Remove ${u.name}? They will no longer be able to sign in.`)) return;
    try {
      await api("users.remove", { uid: u.uid });
      toast.success("User removed");
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Input aria-label="Search users" className="max-w-xs" placeholder="Search name or email" value={q} onChange={(e) => setQ(e.target.value)} />
        <Button onClick={() => setForm("add")}><UserPlus className="mr-1.5 h-4 w-4" />Add user</Button>
      </div>
      {form === "add" && <UserForm onDone={done} onCancel={() => setForm(null)} />}
      {editUser && <UserForm key={editUser.uid} user={editUser} onDone={done} onCancel={() => setForm(null)} />}
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr><th className="p-3">Name</th><th className="p-3">Email</th><th className="p-3">Role</th><th className="p-3 text-right">Actions</th></tr>
          </thead>
          <tbody>
            {shown.map((u) => (
              <tr key={u.uid} className="border-t">
                <td className="p-3 font-medium">{u.name}{u.uid === s.me?.uid && <span className="ml-2 text-xs text-muted-foreground">(you)</span>}</td>
                <td className="p-3">{u.email || <span className="text-muted-foreground">No login (legacy)</span>}</td>
                <td className="p-3">{s.roles.find((r) => r.key === u.role)?.name ?? u.role}</td>
                <td className="p-3">
                  <div className="flex justify-end gap-1">
                    <Button size="sm" variant="outline" onClick={() => setForm(u.uid)}><Pencil className="mr-1.5 h-3.5 w-3.5" />Edit</Button>
                    <Button size="icon" variant="ghost" aria-label={`Remove ${u.name}`} disabled={u.uid === s.me?.uid} onClick={() => remove(u)}><Trash2 className="h-4 w-4" /></Button>
                  </div>
                </td>
              </tr>
            ))}
            {shown.length === 0 && <tr><td colSpan={4} className="p-6 text-center text-muted-foreground">{users.length ? "No users match your search." : "No users yet. Add the first one."}</td></tr>}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

void Plus;
