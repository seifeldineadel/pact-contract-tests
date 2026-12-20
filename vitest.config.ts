import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Pact's mock server and the provider verifier are stateful: run files one at a time.
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 30_000,
  },
});
