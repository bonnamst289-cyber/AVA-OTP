import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    testTimeout: 15000,
    env: {
      APP_ENV: "test",
      SESSION_SECRET: "test-session-secret-must-be-at-least-32-chars-long!!",
      CREDENTIAL_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
      WORKER_API_KEY: "test-worker-api-key-0123456789abcdef",
    },
  },
  resolve: {
    alias: {
      "@ava-otp/core": path.resolve(__dirname, "packages/core/src/index.ts"),
    },
  },
});
