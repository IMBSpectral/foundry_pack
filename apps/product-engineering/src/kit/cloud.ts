// GENERATED from kit/web/cloud.ts by scripts/sync-kit.mjs. Edit kit/, not this copy.
// Foundry module kit: the app's connection to its own backend. Copied into src/kit/ by scripts/sync-kit.mjs.
// Set per client in .env. There is deliberately no default: a copy must never talk to another client's database.
const URL: string = import.meta.env.VITE_FORGE_CLOUD_URL ?? "";
const ANON_KEY: string = import.meta.env.VITE_FORGE_CLOUD_ANON_KEY ?? "";
const TOKEN_KEY = "forge-cloud-session-product-engineering";

export type User = { id: string; email: string };
type Session = { token: string; user: User };
const listeners = new Set<(u: User | null) => void>();

function session(): Session | null {
  try {
    return JSON.parse(localStorage.getItem(TOKEN_KEY) ?? "null");
  } catch {
    return null;
  }
}

export const connected = () => !!URL && !!ANON_KEY;

/** Calls the module's server function (functions/api.ts). Every read and write goes through it. */
export async function api<T = any>(action: string, body: Record<string, unknown> = {}): Promise<T> {
  if (!connected()) throw new Error("This app is not connected to a database yet. Set VITE_FORGE_CLOUD_URL and VITE_FORGE_CLOUD_ANON_KEY in .env.");
  const s = session();
  const res = await fetch(URL + "/functions/api", {
    method: "POST",
    headers: { apikey: ANON_KEY, "content-type": "application/json", ...(s ? { authorization: "Bearer " + s.token } : {}) },
    body: JSON.stringify({ action, ...body }),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && s && !action.startsWith("auth.")) signOut();
  if (!res.ok) throw new Error(data.error ?? "Request failed (" + res.status + ")");
  return data as T;
}

function keep(s: Session) {
  localStorage.setItem(TOKEN_KEY, JSON.stringify(s));
  listeners.forEach((fn) => fn(s.user));
  return s.user;
}

export const currentUser = (): User | null => session()?.user ?? null;
export async function signIn(email: string, password: string) {
  return keep(await api<Session>("auth.login", { email, password }));
}
/** Admin pass-through: the suite opens the module with #sso=<token>. */
export async function signInFromSuite(token: string) {
  return keep(await api<Session>("auth.sso", { token }));
}
export function signOut() {
  localStorage.removeItem(TOKEN_KEY);
  listeners.forEach((fn) => fn(null));
}
export function onAuthChange(fn: (u: User | null) => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
