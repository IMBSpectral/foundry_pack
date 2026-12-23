import { notFound } from "next/navigation";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { mayUse } from "@/lib/external-apps";

export const dynamic = "force-dynamic";

/** An outside app in a suite tab (when it allows being shown inside another page). */
export default async function ExternalAppPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  const app = await db.externalApp.findUnique({ where: { id } });
  if (!app || !session?.user?.id || !(await mayUse(app, session.user.id))) notFound();
  return (
    <main className="flex h-full min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b px-3 py-1.5 text-xs">
        <span className="min-w-0 flex-1 truncate font-medium">{app.name}</span>
        <a href={app.url} target="_blank" rel="noopener noreferrer" className="rounded-lg border px-2 py-1">
          Open in a new window ↗
        </a>
      </div>
      <iframe src={app.url} title={app.name} className="min-h-0 w-full flex-1 border-0" allow="clipboard-read; clipboard-write; fullscreen; camera; microphone; geolocation" />
    </main>
  );
}
