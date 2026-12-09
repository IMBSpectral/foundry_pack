import { useEffect, useState } from "react";
import { Download, Share, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

// The browser fires this once, early; keep it so any button can use it later.
let deferred: InstallEvent | null = null;
const listeners = new Set<() => void>();
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as InstallEvent;
    listeners.forEach((l) => l());
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    listeners.forEach((l) => l());
  });
}

const isStandalone = () =>
  typeof window !== "undefined" &&
  (window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true);
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);

export default function InstallButton({ className, full }: { className?: string; full?: boolean }) {
  const [, force] = useState(0);
  const [help, setHelp] = useState(false);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);

  if (isStandalone()) return null;

  const install = async () => {
    if (deferred) {
      const ev = deferred;
      await ev.prompt();
      const { outcome } = await ev.userChoice;
      if (outcome === "accepted") toast.success("Installing the app on your device");
      deferred = null;
      force((n) => n + 1);
    } else setHelp(true);
  };

  return (
    <>
      <Button size="sm" variant="outline" className={`${full ? "w-full" : ""} ${className ?? ""}`} onClick={install}>
        <Download className="mr-1.5 h-4 w-4" />Install app
      </Button>
      {help && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-foreground/40 p-4 sm:items-center" role="dialog" aria-modal="true" aria-label="Install app" onClick={() => setHelp(false)}>
          <div className="w-full max-w-sm rounded-lg border bg-card p-5 text-sm shadow-lg" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-semibold">Install on your phone</h2>
              <Button size="icon" variant="ghost" aria-label="Close" onClick={() => setHelp(false)}><X className="h-4 w-4" /></Button>
            </div>
            {isIos() ? (
              <ol className="list-decimal space-y-2 pl-5">
                <li>Open this page in <b>Safari</b>.</li>
                <li>Tap the Share button <Share className="inline h-4 w-4" /> at the bottom.</li>
                <li>Choose <b>Add to Home Screen</b>, then <b>Add</b>.</li>
              </ol>
            ) : (
              <ol className="list-decimal space-y-2 pl-5">
                <li>Open this page in <b>Chrome</b> (or Edge).</li>
                <li>Tap the <b>⋮</b> menu at the top right.</li>
                <li>Choose <b>Install app</b> or <b>Add to Home screen</b>.</li>
              </ol>
            )}
            <p className="mt-3 text-xs text-muted-foreground">The one-tap install appears when the browser allows it. If it is not offered, use the steps above.</p>
          </div>
        </div>
      )}
    </>
  );
}
