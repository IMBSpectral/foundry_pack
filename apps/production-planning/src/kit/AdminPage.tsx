// GENERATED from kit/web/AdminPage.tsx by scripts/sync-kit.mjs. Edit kit/, not this copy.
// Foundry module kit: Admin for every module: people, roles, settings and the audit log.
// Copied into src/kit/ by scripts/sync-kit.mjs.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { api } from "./cloud";
import { useSession, type Role } from "./session";
import { Badge, Button, Card, ErrorText, Field, fmtDate, Input, Modal, Select, Table, useAction } from "./ui";

type Person = { uid: string; name: string; role: string; email: string; hasLogin: boolean };

function People() {
  const { roles, me } = useSession();
  const [list, setList] = useState<Person[]>([]);
  const [edit, setEdit] = useState<Partial<Person> & { password?: string; isNew?: boolean }>();
  const load = useAction();
  const save = useAction();
  const refresh = useCallback(() => load.run(async () => setList((await api<{ users: Person[] }>("users.list")).users)), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void refresh(), [refresh]);
  const roleName = (k: string) => roles.find((r) => r.key === k)?.name ?? k;

  return (
    <Card title="People" actions={<Button size="sm" onClick={() => setEdit({ isNew: true, role: roles.find((r) => r.key !== "admin")?.key ?? "admin" })}>Add person</Button>}>
      <ErrorText>{load.error}</ErrorText>
      <Table
        rows={list}
        rowKey="uid"
        onRow={(p) => setEdit({ ...p })}
        cols={[
          { key: "name", label: "Name", render: (p) => <span className="font-medium">{p.name}{p.uid === me?.uid && <span className="text-muted-foreground"> (you)</span>}</span> },
          { key: "email", label: "Email" },
          { key: "role", label: "Role", render: (p) => <Badge tone={p.role === "admin" ? "info" : "muted"}>{roleName(p.role)}</Badge> },
        ]}
      />
      <Modal
        open={!!edit}
        title={edit?.isNew ? "Add person" : `Edit ${edit?.name ?? ""}`}
        onClose={() => setEdit(undefined)}
        footer={
          <>
            {!edit?.isNew && edit?.uid !== me?.uid && (
              <Button
                tone="danger"
                className="mr-auto"
                disabled={save.busy}
                onClick={() =>
                  confirm(`Remove ${edit?.name}? They won't be able to sign in.`) &&
                  void save.run(async () => {
                    await api("users.remove", { uid: edit!.uid });
                    setEdit(undefined);
                    toast.success("Removed");
                    await refresh();
                  })
                }
              >
                Remove
              </Button>
            )}
            <Button tone="outline" onClick={() => setEdit(undefined)}>Cancel</Button>
            <Button
              disabled={save.busy}
              onClick={() =>
                void save.run(async () => {
                  if (edit!.isNew) await api("users.create", { name: edit!.name, email: edit!.email, password: edit!.password, role: edit!.role });
                  else await api("users.update", { uid: edit!.uid, name: edit!.name, email: edit!.email, password: edit!.password ?? "", role: edit!.role });
                  setEdit(undefined);
                  toast.success("Saved");
                  await refresh();
                })
              }
            >
              Save
            </Button>
          </>
        }
      >
        {edit && (
          <div className="space-y-3">
            <Field label="Name"><Input value={edit.name ?? ""} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Email"><Input type="email" value={edit.email ?? ""} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></Field>
            <Field label={edit.isNew ? "Password" : "New password"} hint={edit.isNew ? "At least 8 characters. Give it to them yourself." : "Leave empty to keep the current one."}>
              <Input type="password" autoComplete="new-password" value={edit.password ?? ""} onChange={(e) => setEdit({ ...edit, password: e.target.value })} />
            </Field>
            <Field label="Role">
              <Select value={edit.role} onChange={(e) => setEdit({ ...edit, role: e.target.value })}>
                {roles.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}
              </Select>
            </Field>
            <ErrorText>{save.error}</ErrorText>
          </div>
        )}
      </Modal>
    </Card>
  );
}

function Roles() {
  const { roles, perms, reload } = useSession();
  const [edit, setEdit] = useState<Partial<Role>>();
  const save = useAction();
  const groups = [...new Set(perms.map((p) => p.group))];
  return (
    <Card title="Roles" actions={<Button size="sm" onClick={() => setEdit({ name: "", permissions: [] })}>New role</Button>}>
      <Table
        rows={roles}
        rowKey="key"
        onRow={(r) => !r.locked && setEdit({ ...r })}
        cols={[
          { key: "name", label: "Role", render: (r) => <span className="font-medium">{r.name}</span> },
          { key: "permissions", label: "Can", render: (r) => (r.locked ? "Everything" : `${r.permissions.length} of ${perms.length} permissions`) },
          { key: "system", label: "", render: (r) => (r.system ? <Badge>Built-in</Badge> : null) },
        ]}
      />
      <Modal
        open={!!edit}
        wide
        title={edit?.key ? `Edit ${edit.name}` : "New role"}
        onClose={() => setEdit(undefined)}
        footer={
          <>
            {edit?.key && !edit.system && (
              <Button tone="danger" className="mr-auto" disabled={save.busy} onClick={() => void save.run(async () => { await api("roles.delete", { key: edit.key }); setEdit(undefined); await reload(); })}>
                Delete
              </Button>
            )}
            <Button tone="outline" onClick={() => setEdit(undefined)}>Cancel</Button>
            <Button disabled={save.busy} onClick={() => void save.run(async () => { await api("roles.save", edit!); setEdit(undefined); toast.success("Saved"); await reload(); })}>Save</Button>
          </>
        }
      >
        {edit && (
          <div className="space-y-4">
            <Field label="Role name"><Input value={edit.name ?? ""} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            {groups.map((g) => (
              <fieldset key={g}>
                <legend className="mb-1 text-xs font-semibold text-muted-foreground">{g}</legend>
                <div className="grid gap-1 sm:grid-cols-2">
                  {perms.filter((p) => p.group === g).map((p) => (
                    <label key={p.key} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={edit.permissions?.includes(p.key) ?? false}
                        onChange={(e) => setEdit({ ...edit, permissions: e.target.checked ? [...(edit.permissions ?? []), p.key] : (edit.permissions ?? []).filter((x) => x !== p.key) })}
                      />
                      {p.label}
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
            <ErrorText>{save.error}</ErrorText>
          </div>
        )}
      </Modal>
    </Card>
  );
}

function Audit() {
  const [rows, setRows] = useState<{ at: string; who: string; action: string; ref: string; detail: string; ok: boolean }[]>([]);
  const load = useAction();
  useEffect(() => void load.run(async () => setRows((await api("audit.list")).entries)), []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Card title="Audit log">
      <ErrorText>{load.error}</ErrorText>
      <Table
        rows={rows.map((r, i) => ({ ...r, id: i }))}
        empty="No changes recorded yet."
        cols={[
          { key: "at", label: "When", render: (r) => fmtDate(r.at), className: "whitespace-nowrap" },
          { key: "who", label: "Who" },
          { key: "action", label: "What", render: (r) => <code className="text-xs">{r.action}</code> },
          { key: "ref", label: "Record" },
          { key: "ok", label: "", render: (r) => (r.ok ? null : <Badge tone="bad">Edited outside the app</Badge>) },
        ]}
      />
    </Card>
  );
}

/** Admin screen. Pass the module's own settings form, if it has settings. */
export function AdminPage({ settings }: { settings?: ReactNode }) {
  const { can } = useSession();
  const tabs = [
    can("admin.users") && { key: "people", label: "People", el: <People /> },
    can("admin.roles") && { key: "roles", label: "Roles", el: <Roles /> },
    settings && can("admin.settings") && { key: "settings", label: "Settings", el: settings },
    can("admin.audit") && { key: "audit", label: "Audit log", el: <Audit /> },
  ].filter(Boolean) as { key: string; label: string; el: ReactNode }[];
  const [tab, setTab] = useState(tabs[0]?.key);
  if (!tabs.length) return <p className="text-sm text-muted-foreground">Your role has no admin permissions.</p>;
  return (
    <div className="space-y-4">
      <div className="flex gap-1 border-b">
        {tabs.map((t) => (
          <button key={t.key} onClick={() => setTab(t.key)} className={`-mb-px border-b-2 px-3 py-2 text-sm ${tab === t.key ? "border-primary font-medium" : "border-transparent text-muted-foreground"}`}>
            {t.label}
          </button>
        ))}
      </div>
      {tabs.find((t) => t.key === tab)?.el}
    </div>
  );
}
