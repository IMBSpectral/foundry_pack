import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { shellData } from "@/lib/iotx/shell";
import Shell from "@/components/iotx/Shell";
import { ec2Snapshot } from "@/lib/iotx/ec2";
import Ec2View from "@/components/ec2/Ec2View";
import { ownerDashboard } from "@/lib/iotx/owner";

export const dynamic = "force-dynamic";

/** EC2: the Executive Command Centre of an industry pack. */
export default async function Ec2Page({ searchParams }: { searchParams: Promise<{ fresh?: string }> }) {
  const session = await auth();
  const data = await shellData(session!.user!.id);
  if (!data) redirect("/welcome");
  if (data.perms && !data.perms.apps.includes("ec2")) redirect("/home");
  // Refresh asks for new numbers; otherwise the last snapshot shows at once (see ec2Snapshot).
  const snap = await ec2Snapshot({ fresh: (await searchParams).fresh === "1" });
  if (!snap) redirect("/home");
  // The owner dashboard is the foundry pack's; it shows once any module sends facts.
  const owner = snap.packId === "foundry" ? ownerDashboard(snap.modules) : null;
  return (
    <main className="app-editor flex-1 overflow-auto" style={{ minWidth: 0, minHeight: 0 }}>
      <Shell data={data} active="ec2">
        <Ec2View pack={snap.pack} modules={snap.modules} owner={owner} at={snap.at} />
      </Shell>
    </main>
  );
}
