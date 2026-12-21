import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Toaster } from "@/components/ui/sonner";
import { registerServiceWorker } from "@/lib/notify";
import { SessionProvider } from "@/lib/session";
import Index from "./pages/Index";
import NotFound from "./pages/NotFound";

const queryClient = new QueryClient();
registerServiceWorker();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <Toaster />
    <SessionProvider>
      <BrowserRouter basename="/modules/mould-production">
        <Routes>
          <Route path="/" element={<Index />} />
          {/* Add routes above the catch-all. */}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </SessionProvider>
  </QueryClientProvider>
);

export default App;
