import { defineConfig } from "vite";

export default defineConfig({
  base: "/staff/",
  server: { historyApiFallback: true },
  preview: { historyApiFallback: true },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: false,
    assetsInlineLimit: 4096,
  },
});
