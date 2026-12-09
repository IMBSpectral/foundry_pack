import { useState } from "react";
import { Factory, LogIn } from "lucide-react";
import { brand } from "@/brand";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/lib/auth";
import InstallButton from "@/components/InstallButton";

export default function Login() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      await signIn(email, password);
    } catch (x) {
      setErr(x instanceof Error ? x.message : "Could not sign in");
    }
    setBusy(false);
  };

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <form onSubmit={submit} className="glass-panel w-full max-w-sm space-y-4 rounded-2xl p-6" noValidate>
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-primary-foreground"><Factory className="h-5 w-5" /></span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">{brand.title}</h1>
            <p className="text-sm text-muted-foreground">Sign in to continue</p>
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="email">Email</Label>
          <Input id="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={!!err} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pw">Password</Label>
          <Input id="pw" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={!!err} />
        </div>
        {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
        <Button type="submit" className="w-full" disabled={busy || !email || !password}><LogIn className="mr-1.5 h-4 w-4" />{busy ? "Signing in…" : "Sign in"}</Button>
        <InstallButton variant="outline" className="w-full" />
        <p className="text-xs text-muted-foreground">Access depends on your role: Admin, Manager or Supervisor.</p>
      </form>
    </div>
  );
}
