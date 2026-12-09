import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { cloud } from "@/integrations/cloud/client";
import { api } from "@/lib/api";
import { lunchFor, parseLunchDays } from "../../functions/_shared/shifts";

export interface Role {
  key: string;
  name: string;
  system: boolean;
  locked?: boolean;
  permissions: string[];
}
export interface Me {
  uid: string;
  name: string;
  role: string;
  roleName: string;
  perms: string[];
}
type Status = "loading" | "out" | "in" | "error";

interface Ctx {
  status: Status;
  error?: string;
  me?: Me;
  settings: Record<string, string>;
  roles: Role[];
  /** True when the server said this person's role includes the permission. */
  can: (perm: string) => boolean;
  canAny: (perms: string[]) => boolean;
  reload: () => Promise<void>;
  signOut: () => void;
}

const SessionCtx = createContext<Ctx | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>("loading");
  const [error, setError] = useState<string>();
  const [me, setMe] = useState<Me>();
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [roles, setRoles] = useState<Role[]>([]);

  const reload = useCallback(async () => {
    if (!cloud.auth.user()) {
      setMe(undefined);
      setStatus("out");
      return;
    }
    try {
      const r = await api<{ me: Me; settings: Record<string, string>; roles: Role[] }>("bootstrap");
      setMe(r.me);
      setSettings(r.settings);
      setRoles(r.roles);
      setError(undefined);
      setStatus("in");
    } catch (e) {
      setError((e as Error).message);
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    void reload();
    const off = cloud.auth.onChange(() => void reload());
    return () => {
      off();
    };
  }, [reload]);

  const value = useMemo<Ctx>(() => {
    const set = new Set(me?.perms ?? []);
    return {
      status,
      error,
      me,
      settings,
      roles,
      can: (p) => set.has(p),
      canAny: (ps) => ps.some((p) => set.has(p)),
      reload,
      signOut: () => cloud.auth.signOut(),
    };
  }, [status, error, me, settings, roles, reload]);

  return <SessionCtx.Provider value={value}>{children}</SessionCtx.Provider>;
}

export function useSession() {
  const c = useContext(SessionCtx);
  if (!c) throw new Error("useSession outside SessionProvider");
  return c;
}

export const settingNum = (s: Record<string, string>, k: string, fallback: number) => {
  const n = Number(s[k]);
  return Number.isFinite(n) ? n : fallback;
};

/** Lunch hours: the given day's own choice if one was saved, otherwise the default from Admin. */
export function lunchSlots(s: Record<string, string>, date?: string): number[] {
  let d: number[] = [];
  try {
    d = JSON.parse(s.lunch ?? "[]") as number[];
  } catch {}
  return lunchFor(d, parseLunchDays(s.lunch_days), date);
}
