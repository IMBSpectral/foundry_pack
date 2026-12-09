// GENERATED from kit/web/Login.tsx by scripts/sync-kit.mjs. Edit kit/, not this copy.
// Foundry module kit: the sign-in screen. Copied into src/kit/ by scripts/sync-kit.mjs.
import { useState } from "react";
import { connected, signIn } from "./cloud";
import { Button, ErrorText, Field, Input, useAction } from "./ui";

export function Login({ appName, description, icon, error: outer }: { appName: string; description: string; icon: string; error?: string }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { busy, error, run } = useAction();
  return (
    <main className="flex min-h-screen items-center justify-center bg-muted/40 p-4">
      <form
        className="w-full max-w-sm space-y-4 rounded-xl border bg-background p-6 shadow-sm"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => signIn(email.trim(), password));
        }}
      >
        <div className="flex items-center gap-3">
          <img src={icon} alt="" className="h-10 w-10 rounded-lg" />
          <div>
            <h1 className="text-lg font-semibold leading-tight">{appName}</h1>
            <p className="text-xs text-muted-foreground">{description}</p>
          </div>
        </div>
        {!connected() && <ErrorText>This app isn't connected to its database yet. Ask your administrator.</ErrorText>}
        <Field label="Email">
          <Input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
        </Field>
        <Field label="Password">
          <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </Field>
        <ErrorText>{error ?? outer}</ErrorText>
        <Button type="submit" className="w-full" disabled={busy || !connected()}>
          {busy ? "Signing in…" : "Sign in"}
        </Button>
        <p className="text-center text-[11px] text-muted-foreground">Your administrator gives you your login.</p>
      </form>
    </main>
  );
}
