import { Loader2 } from "lucide-react";
import Shell from "@/components/Shell";
import { Button } from "@/components/ui/button";
import { OpsProvider } from "@/lib/ops";
import { useSession } from "@/lib/session";
import Login from "@/pages/Login";

export default function Index() {
  const s = useSession();
  if (s.status === "loading") {
    return <div className="flex min-h-screen items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-label="Loading" /></div>;
  }
  if (s.status === "out") return <Login />;
  if (s.status === "error") {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="max-w-md text-sm text-destructive">{s.error}</p>
        <div className="flex gap-2">
          <Button onClick={() => void s.reload()}>Try again</Button>
          <Button variant="outline" onClick={s.signOut}>Sign out</Button>
        </div>
      </div>
    );
  }
  return (
    <OpsProvider>
      <Shell />
    </OpsProvider>
  );
}
