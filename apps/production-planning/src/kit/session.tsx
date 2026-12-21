// GENERATED from kit/web/session.tsx by scripts/sync-kit.mjs. Edit kit/, not this copy.
// Foundry module kit: who is signed in and what their role allows. Copied into src/kit/ by scripts/sync-kit.mjs.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, currentUser, onAuthChange, signInFromSuite, signOut } from "./cloud";

export interface Role { key: string; name: string; system: boolean; locked?: boolean; permissions: string[] }
export interface Perm { key: string; label: string; group: string }
export interface Me { uid: string; name: string; role: string; roleName: string; perms: string[]; email: string }
type Status = "loading" | "out" | "in" | "error";

interface Ctx {
  status: Status;
  error?: string;
  me?: Me;
  settings: Record<string, string>;
  roles: Role[];
  perms: Perm[];
  /** True when this person was signed in by the suite (admin pass-through). */
  fromSuite: boolean;
  can: (perm: string) => boolean;
  reload: () => Promise<void>;
  signOut: () => void;
}

const SessionCtx = createContext<Ctx | null>(null);
const SUITE_FLAG = "kit-from-suite-production-planning";

/** Take #sso=<token> out of the address (so it isn't kept in history) and sign in with it. */
async function suiteToken() {
  const m = location.hash.match(/[#&]sso=([^&]+)/);
  if (!m) return false;
  history.replaceState(null, "", location.pathname + location.search);
  await signInFromSuite(decodeURIComponent(m[1]));
  sessionStorage.setItem(SUITE_FLAG, "1");
  return true;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>("loading");
  const [error, setError] = useState<string>();
  const [data, setData] = useState<{ me?: Me; settings: Record<string, string>; roles: Role[]; perms: Perm[] }>({ settings: {}, roles: [], perms: [] });

  const reload = useCallback(async () => {
    if (!currentUser()) {
      setData({ settings: {}, roles: [], perms: [] });
      setStatus("out");
      return;
    }
    try {
      const r = await api<{ me: Me; settings: Record<string, string>; roles: Role[]; perms: Perm[] }>("bootstrap");
      setData(r);
      setError(undefined);
      setStatus("in");
    } catch (e) {
      setError((e as Error).message);
      setStatus(currentUser() ? "error" : "out");
    }
  }, []);

  useEffect(() => {
    let off = () => {};
    (async () => {
      try {
        await suiteToken();
      } catch (e) {
        setError((e as Error).message);
      }
      await reload();
      off = onAuthChange(() => void reload());
    })();
    return () => off();
  }, [reload]);

  const value = useMemo<Ctx>(() => {
    const set = new Set(data.me?.perms ?? []);
    return {
      status,
      error,
      ...data,
      fromSuite: sessionStorage.getItem(SUITE_FLAG) === "1",
      can: (p) => set.has(p),
      reload,
      signOut: () => {
        sessionStorage.removeItem(SUITE_FLAG);
        signOut();
      },
    };
  }, [status, error, data, reload]);

  return <SessionCtx.Provider value={value}>{children}</SessionCtx.Provider>;
}

export function useSession() {
  const c = useContext(SessionCtx);
  if (!c) throw new Error("useSession outside SessionProvider");
  return c;
}
