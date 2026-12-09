// GENERATED from kit/web/Shell.tsx by scripts/sync-kit.mjs. Edit kit/, not this copy.
// Foundry module kit: the frame around every module screen (name, sections, who is signed in).
// Copied into src/kit/ by scripts/sync-kit.mjs.
import { useState, type ReactNode } from "react";
import { NavLink } from "react-router-dom";
import { useSession } from "./session";
import { cx } from "./ui";

export type NavItem = { to: string; label: string; perm?: string };

export function Shell({ appName, icon, nav, children }: { appName: string; icon: string; nav: NavItem[]; children: ReactNode }) {
  const { me, can, signOut, fromSuite } = useSession();
  const [menu, setMenu] = useState(false);
  const items = nav.filter((n) => !n.perm || can(n.perm));
  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b bg-background/95 backdrop-blur">
        <div className="flex h-12 items-center gap-3 px-4">
          <img src={icon} alt="" className="h-7 w-7 rounded-md" />
          <span className="truncate text-sm font-semibold">{appName}</span>
          <nav className="ml-2 flex min-w-0 flex-1 gap-1 overflow-x-auto">
            {items.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                end={n.to === "/"}
                className={({ isActive }) => cx("whitespace-nowrap rounded-md px-2.5 py-1.5 text-sm", isActive ? "bg-muted font-medium" : "text-muted-foreground hover:bg-muted/60")}
              >
                {n.label}
              </NavLink>
            ))}
          </nav>
          <div className="relative">
            <button onClick={() => setMenu((m) => !m)} className="flex items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-muted">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">{(me?.name ?? "?").slice(0, 1).toUpperCase()}</span>
              <span className="hidden text-left sm:block">
                <span className="block text-xs font-medium leading-tight">{me?.name}</span>
                <span className="block text-[11px] leading-tight text-muted-foreground">{me?.roleName}</span>
              </span>
            </button>
            {menu && (
              <div className="absolute right-0 mt-1 w-56 rounded-md border bg-background p-1 shadow-lg" onMouseLeave={() => setMenu(false)}>
                <p className="truncate px-2 py-1.5 text-xs text-muted-foreground">{me?.email}</p>
                {fromSuite && <p className="px-2 pb-1.5 text-[11px] text-muted-foreground">Signed in from the suite</p>}
                <button onClick={signOut} className="w-full rounded px-2 py-1.5 text-left text-sm hover:bg-muted">
                  Sign out
                </button>
              </div>
            )}
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl flex-1 p-4">{children}</main>
    </div>
  );
}
