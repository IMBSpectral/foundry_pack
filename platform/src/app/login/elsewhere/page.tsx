import { redirect } from "next/navigation";
import { auth, signOut } from "@/lib/auth";
import { BrandMark } from "@/components/BrandProvider";
import SignedInElsewhere from "@/components/SignedInElsewhere";
import "../login.css";

export const dynamic = "force-dynamic";

/** One sign-in at a time: this sign-in waits while the same account is signed in elsewhere. */
export default async function ElsewherePage({ searchParams }: { searchParams: Promise<{ redirect?: string }> }) {
  const session = (await auth()) as unknown as { user?: { id: string }; heldPending?: boolean; mfaPending?: boolean } | null;
  const { redirect: raw } = await searchParams;
  const to = raw && raw.startsWith("/") && !raw.startsWith("//") && !raw.startsWith("/\\") ? raw : "/home";
  if (session?.user) redirect(to);
  if (session?.mfaPending) redirect(`/login/mfa?redirect=${encodeURIComponent(to)}`);
  if (!session?.heldPending) redirect("/login");

  return (
    <main className="si" style={{ gridTemplateColumns: "1fr" }}>
      <section className="si-form-side" style={{ alignItems: "center" }}>
        <div className="si-form" style={{ maxWidth: 420 }}>
          <BrandMark size={44} />
          <h1 style={{ fontSize: 30, marginTop: 22 }}>You&rsquo;re signed in somewhere else</h1>
          <p className="si-muted">Your account can be signed in on one device at a time.</p>
          <SignedInElsewhere next={to} />
          <form
            action={async () => {
              "use server";
              await signOut({ redirectTo: "/login" });
            }}
          >
            <button className="si-btn" style={{ marginTop: 18, border: 0, color: "#6a6e8a" }}>
              Cancel, and sign in with a different account
            </button>
          </form>
        </div>
      </section>
    </main>
  );
}
