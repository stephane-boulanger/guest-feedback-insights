import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Relative base: the build works from any sub-path, GitHub Pages included.
export default defineConfig({
  root: "console",
  base: "./",
  plugins: [react()],
  build: { outDir: "../dist", emptyOutDir: true },
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
});
