import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Toaster } from "sonner";
import { brand } from "@/brand";
import { AdminPage } from "@/kit/AdminPage";
import { Login } from "@/kit/Login";
import { SessionProvider, useSession } from "@/kit/session";
import { Shell } from "@/kit/Shell";
import { LotDetail } from "@/pages/LotDetail";
import { Lots } from "@/pages/Lots";
import { Overview } from "@/pages/Overview";
import { SettingsForm } from "@/pages/SettingsForm";
import { Watching } from "@/pages/Watching";

function Gate() {
  const { status, error, can } = useSession();
  if (status === "loading") return <p className="p-8 text-sm text-muted-foreground">Loading…</p>;
  if (status !== "in") return <Login appName={brand.appName} description={brand.description} icon={brand.icon} error={error} />;
  const isAdmin = ["admin.users", "admin.roles", "admin.settings", "admin.audit"].some(can);
  const nav = [
    { to: "/", label: "WIP", perm: "wip.view" },
    { to: "/lots", label: "Lots & search", perm: "wip.view" },
    { to: "/watch", label: "On watch", perm: "wip.view" },
    ...(isAdmin ? [{ to: "/admin", label: "Admin" }] : []),
  ];
  return (
    <Shell appName={brand.title} icon={brand.icon} nav={nav}>
      <Routes>
        <Route path="/" element={<Overview />} />
        <Route path="/lots" element={<Lots />} />
        <Route path="/lots/:lotId" element={<LotDetail />} />
        <Route path="/watch" element={<Watching />} />
        <Route path="/admin" element={<AdminPage settings={<SettingsForm />} />} />
        <Route path="*" element={<p className="text-sm text-muted-foreground">Page not found.</p>} />
      </Routes>
    </Shell>
  );
}

export default function App() {
  return (
    <SessionProvider>
      <Toaster richColors position="top-right" />
      <BrowserRouter basename="/modules/wip-traceability">
        <Gate />
      </BrowserRouter>
    </SessionProvider>
  );
}
