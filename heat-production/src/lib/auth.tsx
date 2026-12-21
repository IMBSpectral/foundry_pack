import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { cloud } from "@/integrations/cloud/client";

export type Role = "admin" | "manager" | "supervisor";
export type Shift = "A" | "B";
export type Action = "create" | "read" | "update" | "delete";
export const ROLES: Role[] = ["admin", "manager", "supervisor"];
export const PAGES = [
  { id: "entry", label: "Log heats" },
  { id: "furnaces", label: "Furnace status" },
  { id: "log", label: "Entry log" },
  { id: "overview", label: "Overview" },
  { id: "fa", label: "Furnaces (analytics)" },
  { id: "hourly", label: "Hourly" },
  { id: "losses", label: "Losses" },
  { id: "parts", label: "Heats per part" },
  { id: "tonnage", label: "Tonnage" },
  { id: "shifts", label: "Shifts" },
  { id: "users", label: "Users & access" },
];

export interface Perm { id: string; role: string; page: string; can_create: number; can_read: number; can_update: number; can_delete: number }
export interface RoleRow { id: string; email: string; role: string }
export interface ShiftRow { id: string; email: string; shift: string }
export interface AppUser { id: string; email: string; name: string }

/** Pure check, kept separate so it can be tested. */
export function allowed(perms: Perm[], role: string | null, page: string, action: Action): boolean {
  if (!role) return false;
  const p = perms.find((x) => x.role === role && x.page === page);
  return !!p && p[`can_${action}` as const] === 1;
}

/** Pages added after an install was set up have no rows yet: they follow another page until an Admin sets them. */
const FOLLOWS: Record<string, string> = { tonnage: "overview" };
export function allowedPage(perms: Perm[], role: string | null, page: string, action: Action): boolean {
  const base = FOLLOWS[page];
  if (base && !perms.some((x) => x.role === role && x.page === page)) return allowed(perms, role, base, action);
  return allowed(perms, role, page, action);
}

interface AuthCtx {
  email: string | null;
  role: Role | null;
  /** The shift this person is assigned to (A or B), if any. */
  shift: Shift | null;
  /** Admins and managers can work on any hour; supervisors only on their own shift. */
  anyShift: boolean;
  perms: Perm[];
  loading: boolean;
  can: (page: string, action: Action) => boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => void;
  reload: () => Promise<void>;
}
const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [email, setEmail] = useState<string | null>(cloud.auth.user()?.email ?? null);
  const [role, setRole] = useState<Role | null>(null);
  const [shift, setShift] = useState<Shift | null>(null);
  const [perms, setPerms] = useState<Perm[]>([]);
  const [loading, setLoading] = useState(!!cloud.auth.user());

  const reload = useCallback(async () => {
    const u = cloud.auth.user();
    if (!u) { setRole(null); setShift(null); setPerms([]); setLoading(false); return; }
    try {
      const em = u.email.toLowerCase();
      const [r, p, s] = await Promise.all([
        cloud.from<RoleRow>("user_roles").list({ filter: { email: em } }),
        cloud.from<Perm>("role_permissions").list(),
        cloud.from<ShiftRow>("user_shifts").list({ filter: { email: em } }).catch(() => [] as ShiftRow[]),
      ]);
      setRole((r[0]?.role as Role) ?? null);
      setPerms(p);
      const sh = s[0]?.shift;
      setShift(sh === "A" || sh === "B" ? sh : null);
    } catch {
      setRole(null);
    }
    setLoading(false);
  }, []);

  useEffect(() => { const off = cloud.auth.onChange((u) => { setEmail(u?.email ?? null); setLoading(!!u); reload(); }); return () => { off(); }; }, [reload]);
  useEffect(() => { reload(); }, [reload]);

  // Pick up a shift change made by a manager without a refresh (cheap: one tiny row, only while the app is visible).
  useEffect(() => {
    if (!email) return;
    const tick = () => { if (document.visibilityState === "visible") void reload(); };
    const id = window.setInterval(tick, 20000);
    document.addEventListener("visibilitychange", tick);
    return () => { window.clearInterval(id); document.removeEventListener("visibilitychange", tick); };
  }, [email, reload]);

  const value = useMemo<AuthCtx>(() => ({
    email, role, shift, anyShift: role === "admin" || role === "manager", perms, loading, reload,
    can: (page, action) => allowedPage(perms, role, page, action),
    signIn: async (e, p) => {
      // Sign-in goes through the server function, which checks the password managed on the Users & access page.
      const s = await cloud.functions.invoke<{ token: string; user: { id: string; email: string } }>("auth", { action: "login", email: e.trim().toLowerCase(), password: p });
      localStorage.setItem("forge-cloud-session-heat-production", JSON.stringify(s));
      window.location.reload();
    },
    signOut: () => cloud.auth.signOut(),
  }), [email, role, shift, perms, loading, reload]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth must be used inside AuthProvider");
  return v;
}
