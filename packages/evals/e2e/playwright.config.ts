// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: /.*\.e2e\.ts/,
  timeout: 180_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: { headless: true, viewport: { width: 1280, height: 860 }, locale: "en-US", timezoneId: "UTC" },
});
