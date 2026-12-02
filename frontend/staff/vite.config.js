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
