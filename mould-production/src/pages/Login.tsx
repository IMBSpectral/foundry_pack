import { useState, type FormEvent } from "react";
import { Factory, Loader2 } from "lucide-react";
import { brand } from "@/brand";
import { cloud } from "@/integrations/cloud/client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import InstallButton from "@/components/InstallButton";

const TOKEN_KEY = "forge-cloud-session-mould-production";

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      // The server checks the email and password and hands back a session.
      const res = await cloud.functions.invoke<{ token: string; user: { id: string; email: string } }>("api", { action: "auth.login", email: email.trim(), password });
      localStorage.setItem(TOKEN_KEY, JSON.stringify(res));
      window.location.reload();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/30 p-4">
      <Card className="w-full max-w-sm p-6">
        <div className="mb-6 flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-primary-foreground"><Factory className="h-5 w-5" /></span>
          <div>
            <h1 className="text-lg font-semibold leading-tight">{brand.title}</h1>
            <p className="text-xs text-muted-foreground">Sign in to continue</p>
          </div>
        </div>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="email">Email</Label>
            <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="password">Password</Label>
            <Input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit" className="w-full" disabled={busy}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Sign in
          </Button>
        </form>
        <div className="mt-4"><InstallButton full /></div>
        <p className="mt-4 text-xs text-muted-foreground">Accounts are created by an Admin. Forgot your password? Ask an Admin to reset it.</p>
      </Card>
    </div>
  );
}
