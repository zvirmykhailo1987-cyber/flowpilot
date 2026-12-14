// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { connect } from "@flowpilot/db";
import { createApi, parseArms } from "./app.ts";

interface Env {
  HYPERDRIVE?: { connectionString: string };
  DATABASE_URL?: string;
  FLOWPILOT_ARMS: string;
  FLOWPILOT_FLOW_VERSION?: string;
  FLOWPILOT_API_TOKEN?: string;
}

/** Cloudflare Workers entry. One connection per request, as Hyperdrive recommends; Hyperdrive pools behind it. */
export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = env.HYPERDRIVE?.connectionString ?? env.DATABASE_URL;
    if (!url) return Response.json({ error: "no database configured" }, { status: 503 });
    const { repo, close } = connect(url, { max: 1 });
    const app = createApi({ repo, arms: parseArms(env.FLOWPILOT_ARMS), flowVersion: env.FLOWPILOT_FLOW_VERSION ?? "unknown", ...(env.FLOWPILOT_API_TOKEN ? { token: env.FLOWPILOT_API_TOKEN } : {}) });
    const res = await app.fetch(req);
    ctx.waitUntil(close());
    return res;
  },
};
