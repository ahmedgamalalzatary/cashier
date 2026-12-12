import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // `pnpm test` runs every package at once; on a busy PC a test that takes
    // under a second alone can pass the 5s default
    testTimeout: 30_000,
    environment: "node",
    // Only component tests need a DOM; the pure .ts tests stay on node.
    environmentMatchGlobs: [["**/*.test.tsx", "jsdom"]],
    setupFiles: ["./tests/support/setup.ts"],
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
  },
});
