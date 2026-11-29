import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    // Mirrors the "@/*" path in tsconfig.json so tests can import server modules.
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
});
