import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Toaster } from "sonner";
import { brand } from "@/brand";
import { AdminPage } from "@/kit/AdminPage";
import { Login } from "@/kit/Login";
import { SessionProvider, useSession } from "@/kit/session";
import { Shell } from "@/kit/Shell";
import { BatchDetail } from "@/pages/BatchDetail";
import { Batches } from "@/pages/Batches";
import { BoxDetail, Boxes } from "@/pages/Boxes";
import { Readiness } from "@/pages/Readiness";
import { SettingsForm } from "@/pages/SettingsForm";
import { StockPage } from "@/pages/Stock";
import { Today } from "@/pages/Today";

function Gate() {
  const { status, error, can } = useSession();
  if (status === "loading") return <p className="p-8 text-sm text-muted-foreground">Loading…</p>;
  if (status !== "in") return <Login appName={brand.appName} description={brand.description} icon={brand.icon} error={error} />;
  const isAdmin = ["admin.users", "admin.roles", "admin.settings", "admin.audit"].some(can);
  const nav = [
    { to: "/", label: "Today", perm: "cores.view" },
    { to: "/batches", label: "Batches", perm: "cores.view" },
    { to: "/stock", label: "Stock", perm: "cores.view" },
    { to: "/readiness", label: "Readiness", perm: "cores.view" },
    { to: "/boxes", label: "Core boxes", perm: "cores.view" },
    ...(isAdmin ? [{ to: "/admin", label: "Admin" }] : []),
  ];
  return (
    <Shell appName={brand.title} icon={brand.icon} nav={nav}>
      <Routes>
        <Route path="/" element={<Today />} />
        <Route path="/batches" element={<Batches />} />
        <Route path="/batches/:batchId" element={<BatchDetail />} />
        <Route path="/stock" element={<StockPage />} />
        <Route path="/readiness" element={<Readiness />} />
        <Route path="/boxes" element={<Boxes />} />
        <Route path="/boxes/:code" element={<BoxDetail />} />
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
      <BrowserRouter basename="/modules/core-shop">
        <Gate />
      </BrowserRouter>
    </SessionProvider>
  );
}
