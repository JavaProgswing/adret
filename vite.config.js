import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

// Adret renderer. Output goes to ./dist which Electron loads in prod.
export default defineConfig({
  plugins: [react()],
  root: ".",
  base: "./",
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
  // The app and the scene preview (npm run scenes). Nothing else is a page.
  optimizeDeps: { entries: ["index.html", "tools/scenes/index.html"] },
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: true,
  },
});
