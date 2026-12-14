// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { defineConfig } from "drizzle-kit";

export default defineConfig({ dialect: "postgresql", schema: "./src/schema.ts", out: "./drizzle" });
