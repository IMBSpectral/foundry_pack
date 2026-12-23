import { notFound } from "next/navigation";
import { auth } from "@/lib/auth";
import { isSuperAdmin, moduleSsoToken, moduleUrl, packModule } from "@/lib/iotx/pack-server";
import { shellData } from "@/lib/iotx/shell";

export const dynamic = "force-dynamic";

/**
 * A pack module (e.g. Mould Production) in a suite tab. Modules are standalone apps with their
 * own users and admins. The suite's admins (owner, admins, Super Admins) open it already signed in
 * when the module shares a pass-through key; everyone else signs in to the module inside the tab.
 */
export default async function PackModulePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  const mod = packModule(id);
  if (!mod || !session?.user?.id) notFound();
  const url = moduleUrl(mod);
  if (!url) {
    return (
      <main className="flex h-full flex-1 items-center justify-center p-6">
        <div className="max-w-md rounded-xl border p-6 text-center">
          <h1 className="text-lg font-semibold">{mod.name} isn&apos;t connected yet</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            This server doesn&apos;t know where {mod.name} runs. Set <code>PACK_MODULE_{mod.id.toUpperCase().replace(/[^A-Z0-9]/g, "_")}_URL</code> to the
            module&apos;s address and restart the suite.
          </p>
        </div>
      </main>
    );
  }
  const data = await shellData(session.user.id);
  const role = data?.workspaces.find((w) => w.id === data.workspace.id)?.role;
  const suiteAdmin = role === "OWNER" || role === "ADMIN" || isSuperAdmin(data?.user.email);
  const token = suiteAdmin && data ? moduleSsoToken(mod, { email: data.user.email, name: data.user.name }) : null;
  const src = token ? `${url}/#sso=${token}` : url;
  return (
    <main className="flex h-full min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b px-3 py-1.5 text-xs">
        <span className="min-w-0 flex-1 truncate font-medium">{mod.name}</span>
        <a href={url} target="_blank" rel="noopener noreferrer" className="rounded-lg border px-2 py-1">
          Open in a new window ↗
        </a>
      </div>
      <iframe src={src} title={mod.name} className="min-h-0 w-full flex-1 border-0" allow="clipboard-read; clipboard-write; fullscreen; camera; microphone; geolocation" />
    </main>
  );
}
