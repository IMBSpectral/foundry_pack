import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Toaster } from "sonner";
import { brand } from "@/brand";
import { AdminPage } from "@/kit/AdminPage";
import { Login } from "@/kit/Login";
import { SessionProvider, useSession } from "@/kit/session";
import { Shell } from "@/kit/Shell";
import { DispatchDetail } from "@/pages/DispatchDetail";
import { Dispatches } from "@/pages/Dispatches";
import { ReadyPage } from "@/pages/Ready";
import { SettingsForm } from "@/pages/SettingsForm";
import { Adjustments, LotDetail, Stock } from "@/pages/Stock";
import { Today } from "@/pages/Today";

function Gate() {
  const { status, error, can } = useSession();
  if (status === "loading") return <p className="p-8 text-sm text-muted-foreground">Loading…</p>;
  if (status !== "in") return <Login appName={brand.appName} description={brand.description} icon={brand.icon} error={error} />;
  const isAdmin = ["admin.users", "admin.roles", "admin.settings", "admin.audit"].some(can);
  const nav = [
    { to: "/", label: "Today", perm: "stock.view" },
    { to: "/stock", label: "FG stock", perm: "stock.view" },
    { to: "/dispatches", label: "Dispatch notes", perm: "dispatch.view" },
    { to: "/ready", label: "Ready vs ordered", perm: "stock.view" },
    { to: "/adjustments", label: "Adjustments", perm: "stock.view" },
    ...(isAdmin ? [{ to: "/admin", label: "Admin" }] : []),
  ];
  return (
    <Shell appName={brand.title} icon={brand.icon} nav={nav}>
      <Routes>
        <Route path="/" element={can("stock.view") ? <Today /> : <Dispatches />} />
        <Route path="/stock" element={<Stock />} />
        <Route path="/lots/:lotId" element={<LotDetail />} />
        <Route path="/dispatches" element={<Dispatches />} />
        <Route path="/dispatches/:dispatchId" element={<DispatchDetail />} />
        <Route path="/ready" element={<ReadyPage />} />
        <Route path="/adjustments" element={<Adjustments />} />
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
      <BrowserRouter basename="/modules/dispatch">
        <Gate />
      </BrowserRouter>
    </SessionProvider>
  );
}
