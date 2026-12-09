import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  esbuild: { jsx: "automatic" },
  resolve: { alias: { "@": fileURLToPath(new URL("./", import.meta.url)) } },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./tests/setup.ts"],
    include: ["tests/**/*.test.{ts,tsx}"],
    css: false,
    // Node 25+ ships a global localStorage that shadows jsdom's and is undefined without
    // --localstorage-file; disable it so tests use the jsdom implementation.
    poolOptions: { forks: { execArgv: ["--no-experimental-webstorage"] } },
  },
});
