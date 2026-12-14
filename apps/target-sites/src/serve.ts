// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { serve } from "@hono/node-server";
import { createSitesApp } from "./app.ts";

const port = Number(process.env.SITES_PORT ?? 4310);
serve({ fetch: createSitesApp().app.fetch, port, hostname: "127.0.0.1" }, () => console.log(`synthetic sites on http://127.0.0.1:${port}`));
