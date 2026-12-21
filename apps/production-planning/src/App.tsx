import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Toaster } from "sonner";
import { brand } from "@/brand";
import { AdminPage } from "@/kit/AdminPage";
import { Login } from "@/kit/Login";
import { SessionProvider, useSession } from "@/kit/session";
import { Shell } from "@/kit/Shell";
import { OrderDetail } from "@/pages/OrderDetail";
import { Orders } from "@/pages/Orders";
import { PlanActual } from "@/pages/PlanActual";
import { Schedule } from "@/pages/Schedule";
import { SettingsForm } from "@/pages/SettingsForm";

function Gate() {
  const { status, error, can } = useSession();
  if (status === "loading") return <p className="p-8 text-sm text-muted-foreground">Loading…</p>;
  if (status !== "in") return <Login appName={brand.appName} description={brand.description} icon={brand.icon} error={error} />;
  const isAdmin = ["admin.users", "admin.roles", "admin.settings", "admin.audit"].some(can);
  const nav = [
    { to: "/", label: "Orders & demand", perm: "plan.view" },
    { to: "/schedule", label: "Schedule", perm: "plan.view" },
    { to: "/actual", label: "Plan vs actual", perm: "plan.view" },
    ...(isAdmin ? [{ to: "/admin", label: "Admin" }] : []),
  ];
  const view = can("plan.view");
  const none = <p className="text-sm text-muted-foreground">Your role can't see planning. Ask an Admin.</p>;
  return (
    <Shell appName={brand.title} icon={brand.icon} nav={nav}>
      <Routes>
        <Route path="/" element={view ? <Orders /> : none} />
        <Route path="/orders/:id" element={view ? <OrderDetail /> : none} />
        <Route path="/schedule" element={view ? <Schedule /> : none} />
        <Route path="/actual" element={view ? <PlanActual /> : none} />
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
      <BrowserRouter basename="/modules/production-planning">
        <Gate />
      </BrowserRouter>
    </SessionProvider>
  );
}
