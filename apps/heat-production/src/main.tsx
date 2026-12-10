import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { signInFromSuite } from "@/lib/suite-sso";

void signInFromSuite().finally(() => createRoot(document.getElementById("root")!).render(<App />));
