import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Toaster } from "sonner";
import { brand } from "@/brand";
import { AdminPage } from "@/kit/AdminPage";
import { Login } from "@/kit/Login";
import { SessionProvider, useSession } from "@/kit/session";
import { Shell } from "@/kit/Shell";
import { Issues } from "@/pages/Issues";
import { Masters } from "@/pages/Masters";
import { Overview } from "@/pages/Overview";
import { PoDetail, Purchasing } from "@/pages/Purchasing";
import { GrnDetail, Receipts } from "@/pages/Receipts";
import { SettingsForm } from "@/pages/SettingsForm";
import { Ledger, MaterialDetail, Stock } from "@/pages/Stock";

function Gate() {
  const { status, error, can } = useSession();
  if (status === "loading") return <p className="p-8 text-sm text-muted-foreground">Loading…</p>;
  if (status !== "in") return <Login appName={brand.appName} description={brand.description} icon={brand.icon} error={error} />;
  const isAdmin = ["admin.users", "admin.roles", "admin.settings", "admin.audit"].some(can);
  const nav = [
    { to: "/", label: "Today", perm: "stores.view" },
    { to: "/stock", label: "Stock", perm: "stores.view" },
    { to: "/receipts", label: "Receipts", perm: "stores.view" },
    { to: "/issues", label: "Issues", perm: "stores.view" },
    { to: "/purchasing", label: "Purchasing", perm: "stores.view" },
    { to: "/ledger", label: "Ledger", perm: "stores.view" },
    { to: "/masters", label: "Masters", perm: "stores.view" },
    ...(isAdmin ? [{ to: "/admin", label: "Admin" }] : []),
  ];
  return (
    <Shell appName={brand.title} icon={brand.icon} nav={nav}>
      <Routes>
        <Route path="/" element={<Overview />} />
        <Route path="/stock" element={<Stock />} />
        <Route path="/materials/:code" element={<MaterialDetail />} />
        <Route path="/receipts" element={<Receipts />} />
        <Route path="/grn/:id" element={<GrnDetail />} />
        <Route path="/issues" element={<Issues />} />
        <Route path="/purchasing" element={<Purchasing />} />
        <Route path="/po/:id" element={<PoDetail />} />
        <Route path="/ledger" element={<Ledger />} />
        <Route path="/masters" element={<Masters />} />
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
      <BrowserRouter basename="/modules/stores">
        <Gate />
      </BrowserRouter>
    </SessionProvider>
  );
}
