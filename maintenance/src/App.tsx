import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Toaster } from "sonner";
import { brand } from "@/brand";
import { AdminPage } from "@/kit/AdminPage";
import { Login } from "@/kit/Login";
import { SessionProvider, useSession } from "@/kit/session";
import { Shell } from "@/kit/Shell";
import { AssetDetail, Assets } from "@/pages/Assets";
import { Breakdowns } from "@/pages/Breakdowns";
import { SettingsForm } from "@/pages/SettingsForm";
import { Today } from "@/pages/Today";
import { Utilities } from "@/pages/Utilities";
import { WorkOrders } from "@/pages/WorkOrders";

function Gate() {
  const { status, error, can } = useSession();
  if (status === "loading") return <p className="p-8 text-sm text-muted-foreground">Loading…</p>;
  if (status !== "in") return <Login appName={brand.appName} description={brand.description} icon={brand.icon} error={error} />;
  const isAdmin = ["admin.users", "admin.roles", "admin.settings", "admin.audit"].some(can);
  const nav = [
    { to: "/", label: "Today", perm: "maint.view" },
    { to: "/assets", label: "Assets", perm: "maint.view" },
    { to: "/breakdowns", label: "Breakdowns", perm: "maint.view" },
    { to: "/work-orders", label: "Maintenance", perm: "maint.view" },
    { to: "/utilities", label: "Utilities", perm: "maint.view" },
    ...(isAdmin ? [{ to: "/admin", label: "Admin" }] : []),
  ];
  return (
    <Shell appName={brand.title} icon={brand.icon} nav={nav}>
      <Routes>
        <Route path="/" element={<Today />} />
        <Route path="/assets" element={<Assets />} />
        <Route path="/assets/:id" element={<AssetDetail />} />
        <Route path="/breakdowns" element={<Breakdowns />} />
        <Route path="/work-orders" element={<WorkOrders />} />
        <Route path="/utilities" element={<Utilities />} />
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
      <BrowserRouter basename="/modules/maintenance">
        <Gate />
      </BrowserRouter>
    </SessionProvider>
  );
}
