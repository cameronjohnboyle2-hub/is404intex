// The staff/field build uses Vite to bundle React assets and configure route bases, aliases and test settings for this application.
import { defineConfig } from "vitest/config";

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
  test: {
    environment: "jsdom",
    setupFiles: ["./test/setup.js"],
    restoreMocks: true,
  },
});
