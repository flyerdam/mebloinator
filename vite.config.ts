import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // Relative asset URLs: the build works at any path (GitHub Pages serves it under /mebloinator/).
  base: "./",
  // planegcs ships its own wasm loader; keep Vite from pre-bundling it
  optimizeDeps: { exclude: ["@salusoft89/planegcs"] },
  // The 3D view (three.js) is one lazily loaded chunk of ~1 MB; that is expected.
  build: { chunkSizeWarningLimit: 1200 },
});
