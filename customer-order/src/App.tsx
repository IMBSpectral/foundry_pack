import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Toaster } from "sonner";
import { brand } from "@/brand";
import { AdminPage } from "@/kit/AdminPage";
import { Login } from "@/kit/Login";
import { SessionProvider, useSession } from "@/kit/session";
import { Shell } from "@/kit/Shell";
import { CustomerDetail, Customers } from "@/pages/Customers";
import { OrderDetail } from "@/pages/OrderDetail";
import { Orders } from "@/pages/Orders";
import { DuePage, OverviewPage } from "@/pages/Overview";
import { SettingsForm } from "@/pages/SettingsForm";

function Gate() {
  const { status, error, can } = useSession();
  if (status === "loading") return <p className="p-8 text-sm text-muted-foreground">Loading…</p>;
  if (status !== "in") return <Login appName={brand.appName} description={brand.description} icon={brand.icon} error={error} />;
  const isAdmin = ["admin.users", "admin.roles", "admin.settings", "admin.audit"].some(can);
  const nav = [
    { to: "/", label: "Overview", perm: "orders.view" },
    { to: "/orders", label: "Orders", perm: "orders.view" },
    { to: "/due", label: "Due", perm: "orders.view" },
    { to: "/customers", label: "Customers", perm: "customers.view" },
    ...(isAdmin ? [{ to: "/admin", label: "Admin" }] : []),
  ];
  return (
    <Shell appName={brand.title} icon={brand.icon} nav={nav}>
      <Routes>
        <Route path="/" element={can("orders.view") ? <OverviewPage /> : <Customers />} />
        <Route path="/orders" element={<Orders />} />
        <Route path="/orders/:orderId" element={<OrderDetail />} />
        <Route path="/due" element={<DuePage />} />
        <Route path="/customers" element={<Customers />} />
        <Route path="/customers/:customerId" element={<CustomerDetail />} />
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
      <BrowserRouter basename="/modules/customer-order">
        <Gate />
      </BrowserRouter>
    </SessionProvider>
  );
}
