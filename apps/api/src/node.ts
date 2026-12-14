// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { serve } from "@hono/node-server";
import { connect } from "@flowpilot/db";
import { createApi, parseArms } from "./app.ts";

const url = process.env.DATABASE_URL ?? "postgres://flowpilot:flowpilot-local@127.0.0.1:5472/flowpilot";
const { repo } = connect(url);
const app = createApi({
  repo,
  arms: parseArms(process.env.FLOWPILOT_ARMS ?? '[{"name":"A","model":"rules","weight":1}]'),
  flowVersion: process.env.FLOWPILOT_FLOW_VERSION ?? "local",
  ...(process.env.FLOWPILOT_API_TOKEN ? { token: process.env.FLOWPILOT_API_TOKEN } : {}),
});
const port = Number(process.env.PORT ?? 8787);
serve({ fetch: app.fetch, port, hostname: "127.0.0.1" }, () => console.log(`api on http://127.0.0.1:${port}`));
