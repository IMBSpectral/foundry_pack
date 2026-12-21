import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Toaster } from "sonner";
import { brand } from "@/brand";
import { AdminPage } from "@/kit/AdminPage";
import { Login } from "@/kit/Login";
import { SessionProvider, useSession } from "@/kit/session";
import { Shell } from "@/kit/Shell";
import { Analytics } from "@/pages/Analytics";
import { InspectionDetail } from "@/pages/InspectionDetail";
import { Records } from "@/pages/Records";
import { SettingsForm } from "@/pages/SettingsForm";
import { Today } from "@/pages/Today";

function Gate() {
  const { status, error, can } = useSession();
  if (status === "loading") return <p className="p-8 text-sm text-muted-foreground">Loading…</p>;
  if (status !== "in") return <Login appName={brand.appName} description={brand.description} icon={brand.icon} error={error} />;
  const isAdmin = ["admin.users", "admin.roles", "admin.settings", "admin.audit"].some(can);
  const nav = [
    { to: "/", label: "Today", perm: "quality.view" },
    { to: "/records", label: "Inspection lots", perm: "quality.view" },
    { to: "/analytics", label: "Analytics", perm: "quality.view" },
    ...(isAdmin ? [{ to: "/admin", label: "Admin" }] : []),
  ];
  return (
    <Shell appName={brand.title} icon={brand.icon} nav={nav}>
      <Routes>
        <Route path="/" element={<Today />} />
        <Route path="/inspections/:inspectionId" element={<InspectionDetail />} />
        <Route path="/records" element={<Records />} />
        <Route path="/analytics" element={<Analytics />} />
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
      <BrowserRouter basename="/modules/quality">
        <Gate />
      </BrowserRouter>
    </SessionProvider>
  );
}
