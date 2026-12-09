import { LogOut } from "lucide-react";
import Shell from "@/components/Shell";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import Login from "./Login";

const Index = () => {
  const { email, role, loading, perms, signOut } = useAuth();
  if (!email) return <Login />;
  if (loading) return <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">Loading your access…</div>;
  const any = perms.some((p) => p.role === role && p.can_read === 1);
  if (!role || !any) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4">
        <div className="glass-panel max-w-sm space-y-3 rounded-2xl p-6 text-center">
          <h1 className="text-xl font-semibold">No access</h1>
          <p className="text-sm text-muted-foreground">{email} has no role yet. Ask an Admin to assign you one.</p>
          <Button variant="outline" onClick={signOut}><LogOut className="mr-1.5 h-4 w-4" />Sign out</Button>
        </div>
      </div>
    );
  }
  return <Shell />;
};

export default Index;
