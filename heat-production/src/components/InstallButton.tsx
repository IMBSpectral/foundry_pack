import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";

type Prompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

let deferred: Prompt | null = null;
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e as Prompt; });
  if ("serviceWorker" in navigator) window.addEventListener("load", () => { navigator.serviceWorker.register(import.meta.env.BASE_URL + "sw.js").catch(() => {}); });
}

const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

export default function InstallButton({ className, variant = "secondary" }: { className?: string; variant?: "secondary" | "outline" }) {
  const [installed, setInstalled] = useState(isStandalone());
  const [, tick] = useState(0);

  useEffect(() => {
    const onPrompt = () => tick((n) => n + 1);
    const onInstalled = () => { deferred = null; setInstalled(true); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => { window.removeEventListener("beforeinstallprompt", onPrompt); window.removeEventListener("appinstalled", onInstalled); };
  }, []);

  if (installed) return null;

  const install = async () => {
    if (deferred) {
      await deferred.prompt();
      const r = await deferred.userChoice;
      deferred = null;
      if (r.outcome === "accepted") setInstalled(true);
      tick((n) => n + 1);
      return;
    }
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    toast.info(ios ? "Install on iPhone / iPad" : "Install this app", {
      description: ios
        ? "Tap the Share button in Safari, then “Add to Home Screen”."
        : "Open your browser menu (⋮) and choose “Install app” or “Add to Home screen”.",
      duration: 10000,
    });
  };

  return (
    <Button type="button" size="sm" variant={variant} className={className} onClick={install}>
      <Download className="mr-1.5 h-4 w-4" />Download app
    </Button>
  );
}
