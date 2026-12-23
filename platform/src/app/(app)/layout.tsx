import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { PermsProvider } from "@/components/iotx/PermsProvider";
import SuiteFrame from "@/components/iotx/browser/SuiteFrame";
import { shellData } from "@/lib/iotx/shell";
import { licenceState } from "@/lib/licence";
import { db } from "@/lib/db";
import LicenceBanner from "@/components/LicenceBanner";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth();
  // A session still waiting on its two-step code goes to that step, not back to sign-in.
  if (!session?.user?.id) {
    const s = session as unknown as { mfaPending?: boolean; heldPending?: boolean } | null;
    redirect(s?.mfaPending ? "/login/mfa" : s?.heldPending ? "/login/elsewhere" : "/login");
  }
  // Subscription: closed past the grace period (only the licence page and export stay open).
  const lic = await licenceState();
  if (lic.state === "locked") redirect("/licence");
  // What the person can do here (IOTx Suite permissions), for every screen.
  const data = await shellData(session.user.id);
  // The suite is a browser: a top-level page load gets the frame (tabs, toolbar, sidebar), whose
  // tabs load each page in a same-origin iframe; a page inside a tab gets no chrome. The page
  // itself isn't rendered for the frame (its tab loads it).
  const top = (await headers()).get("sec-fetch-dest") === "document";
  const admin =
    lic.state === "due" || lic.state === "grace"
      ? !!(await db.membership.findFirst({ where: { userId: session.user.id, role: { in: ["OWNER", "ADMIN"] } }, select: { id: true } }))
      : false;
  const banner =
    top && ((lic.state === "due" && admin) || lic.state === "grace") ? (
      <LicenceBanner state={lic.state as "due" | "grace"} date={(lic.state === "due" ? lic.paidUntil : lic.lockAt) ?? ""} days={lic.daysLeft ?? 0} admin={admin} />
    ) : null;
  return (
    <PermsProvider value={data?.perms ?? null}>
      {banner}
      {data ? (
        <SuiteFrame data={data} userId={session.user.id} top={top}>
          {top ? null : children}
        </SuiteFrame>
      ) : (
        // No workspace yet (onboarding): the page alone.
        <div className="flex h-screen flex-col overflow-hidden">
          <div className="app-shell flex min-h-0 flex-1 overflow-hidden">{children}</div>
        </div>
      )}
    </PermsProvider>
  );
}
