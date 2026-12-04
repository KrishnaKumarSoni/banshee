import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// Relative base so the static build loads from a GitHub Pages sub-path.
export default defineConfig({
  base: "./",
  plugins: [react()],
  test: {
    include: ["src/**/*.test.ts", "src/**/*.test.tsx", "tests/**/*.test.ts", "scripts/**/*.test.ts"],
    environment: "node",
    passWithNoTests: true,
  },
});
