import path from "path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { brandPlugin, loadBrand } from "./brand.plugin";

// Dev-only: lets the editor highlight and select elements in the preview.
// It is not applied to builds, so it never ships with the app.
const editorBridge = {
  name: "editor-bridge",
  apply: "serve" as const,
  transformIndexHtml(html: string) {
    const origin = process.env.EDITOR_ORIGIN || "http://localhost:3000";
    return html.replace(
      "</body>",
      '<script src="' + origin + '/inspector.js"></script></body>',
    );
  },
};

export default defineConfig({
  plugins: [react(), brandPlugin(loadBrand()), editorBridge],
  resolve: {
    alias: { "@": path.resolve(__dirname, "./src") },
  },
  server: {
    host: true,
    // The editor frames this origin directly, so the default HMR transport
    // works as-is. Polling is required because the project is a bind mount:
    // inotify does not see host writes from inside the container.
    port: 5216,
    allowedHosts: true,
    watch: { usePolling: true, interval: 300 },
  },
});
