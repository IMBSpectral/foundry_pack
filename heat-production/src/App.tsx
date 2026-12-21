import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Toaster } from "@/components/ui/sonner";
import { StoreProvider } from "@/lib/store";
import { AuthProvider } from "@/lib/auth";
import Index from "./pages/Index";
import NotFound from "./pages/NotFound";

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <AuthProvider><StoreProvider>
      <Toaster />
      <BrowserRouter basename="/modules/heat-production">
        <Routes>
          <Route path="/" element={<Index />} />
          {/* Add routes above the catch-all. */}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </StoreProvider></AuthProvider>
  </QueryClientProvider>
);

export default App;
