import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Toaster } from "sonner";
import { brand } from "@/brand";
import { AdminPage } from "@/kit/AdminPage";
import { Login } from "@/kit/Login";
import { SessionProvider, useSession } from "@/kit/session";
import { Shell } from "@/kit/Shell";
import { EquipmentPage } from "@/pages/Equipment";
import { HeatDetail } from "@/pages/HeatDetail";
import { SettingsForm } from "@/pages/SettingsForm";
import { Tests } from "@/pages/Tests";
import { Today } from "@/pages/Today";
import { Trends } from "@/pages/Trends";

function Gate() {
  const { status, error, can } = useSession();
  if (status === "loading") return <p className="p-8 text-sm text-muted-foreground">Loading…</p>;
  if (status !== "in") return <Login appName={brand.appName} description={brand.description} icon={brand.icon} error={error} />;
  const isAdmin = ["admin.users", "admin.roles", "admin.settings", "admin.audit"].some(can);
  const nav = [
    { to: "/", label: "Today", perm: "lab.view" },
    { to: "/samples", label: "Samples", perm: "lab.view" },
    { to: "/trends", label: "Trends", perm: "lab.view" },
    { to: "/equipment", label: "Equipment", perm: "lab.view" },
    ...(isAdmin ? [{ to: "/admin", label: "Admin" }] : []),
  ];
  return (
    <Shell appName={brand.title} icon={brand.icon} nav={nav}>
      <Routes>
        <Route path="/" element={<Today />} />
        <Route path="/heats/:heatNo" element={<HeatDetail />} />
        <Route path="/samples" element={<Tests />} />
        <Route path="/trends" element={<Trends />} />
        <Route path="/equipment" element={<EquipmentPage />} />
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
      <BrowserRouter basename="/modules/metallurgy-lab">
        <Gate />
      </BrowserRouter>
    </SessionProvider>
  );
}
