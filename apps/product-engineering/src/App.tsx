import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Toaster } from "sonner";
import { brand } from "@/brand";
import { AdminPage } from "@/kit/AdminPage";
import { Login } from "@/kit/Login";
import { SessionProvider, useSession } from "@/kit/session";
import { Shell } from "@/kit/Shell";
import { Materials } from "@/pages/Materials";
import { PartDetail } from "@/pages/PartDetail";
import { Parts } from "@/pages/Parts";
import { SettingsForm } from "@/pages/SettingsForm";

const NAV = [
  { to: "/", label: "Parts", perm: "parts.view" },
  { to: "/materials", label: "Materials", perm: "parts.view" },
  { to: "/admin", label: "Admin" },
];

function Gate() {
  const { status, error, can } = useSession();
  if (status === "loading") return <p className="p-8 text-sm text-muted-foreground">Loading…</p>;
  if (status !== "in") return <Login appName={brand.appName} description={brand.description} icon={brand.icon} error={error} />;
  const isAdmin = ["admin.users", "admin.roles", "admin.settings", "admin.audit"].some(can);
  return (
    <Shell appName={brand.title} icon={brand.icon} nav={NAV.filter((n) => n.to !== "/admin" || isAdmin)}>
      <Routes>
        <Route path="/" element={<Parts />} />
        <Route path="/parts/:partNo" element={<PartDetail />} />
        <Route path="/materials" element={<Materials />} />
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
      <BrowserRouter basename="/modules/product-engineering">
        <Gate />
      </BrowserRouter>
    </SessionProvider>
  );
}
