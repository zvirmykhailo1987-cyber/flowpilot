// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/*/test/**/*.test.ts", "apps/*/test/**/*.test.ts"],
    exclude: ["**/node_modules/**", "**/e2e/**"],
    environment: "node",
    testTimeout: 30_000,
    env: { FLOWPILOT_REPLAY_ONLY: "1" },
  },
});
