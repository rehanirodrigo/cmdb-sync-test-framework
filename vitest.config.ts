import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    // E2E tests share one WireMock server, so run test files one at a time.
    fileParallelism: false,
    testTimeout: 20_000,
    reporters: ["default", "junit"],
    outputFile: { junit: "test-results/junit.xml" },
  },
});
