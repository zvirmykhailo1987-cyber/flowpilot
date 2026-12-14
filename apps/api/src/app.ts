// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import type { Repo } from "@flowpilot/db";
import { assignArm, type Arm } from "@flowpilot/llm";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { secureHeaders } from "hono/secure-headers";
import { z } from "zod";

export interface ApiDeps {
  repo: Repo;
  arms: Arm[];
  flowVersion: string;
  /** Bearer token for writes; reads are open. Unset only in tests and local development. */
  token?: string;
}

const FLOWS = ["quiz-subscribe", "trial-subscribe", "cancel-retention", "cancel-maze"] as const;
export const RunRequest = z.strictObject({
  flow: z.enum(FLOWS),
  split: z.enum(["train", "heldout", "test", "test2", "test3", "test4"]),
  seed: z.number().int().min(1).max(1_000_000),
  /** Name a model to bypass the A/B split. */
  model: z
    .string()
    .min(1)
    .max(200)
    .regex(/^[A-Za-z0-9._:/@-]+$/, "a model id has letters, digits and . _ : / @ - only")
    .optional(),
});

/** Same length and the same bytes, compared in time that does not depend on where they differ. */
export function sameSecret(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

/** The runs API. Runtime-neutral: the same app is served by Node (src/node.ts) and by Cloudflare Workers (src/worker.ts). */
export function createApi(d: ApiDeps): Hono {
  const app = new Hono();

  app.use("*", secureHeaders({ contentSecurityPolicy: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } }));
  app.use("/runs", bodyLimit({ maxSize: 4 * 1024, onError: (c) => c.json({ error: "request too large" }, 413) }));
  // The detail goes to the log, never to the caller: an error message can carry SQL, paths or connection strings.
  app.onError((err, c) => {
    console.error("api error:", err);
    return c.json({ error: "internal error" }, 500);
  });
  app.notFound((c) => c.json({ error: "not found" }, 404));

  app.get("/health", (c) => c.json({ ok: true, flowVersion: d.flowVersion }));

  app.get("/models", (c) => c.json({ arms: d.arms, flowVersion: d.flowVersion }));

  app.post("/runs", async (c) => {
    if (d.token && !sameSecret(c.req.header("authorization") ?? "", `Bearer ${d.token}`)) return c.json({ error: "unauthorized" }, 401);
    const parsed = RunRequest.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid request", issues: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) }, 400);
    const r = parsed.data;
    const unit = `${r.flow}.${r.split}.${r.seed}`;
    const arm = r.model ? null : assignArm(unit, d.arms);
    const run = await d.repo.enqueue({ flow: r.flow, split: r.split, seed: r.seed, model: r.model ?? (arm as Arm).model, arm: arm?.name ?? null, flowVersion: d.flowVersion });
    return c.json({ id: run.id, model: run.model, arm: run.arm, state: run.state }, 202);
  });

  app.get("/runs", async (c) => {
    const limit = Math.min(Math.max(Number(c.req.query("limit") ?? 50) || 50, 1), 200);
    return c.json({ runs: await d.repo.list(limit) });
  });

  app.get("/runs/:id", async (c) => {
    const id = c.req.param("id");
    if (!/^[0-9a-f-]{36}$/.test(id)) return c.json({ error: "not found" }, 404);
    const got = await d.repo.get(id);
    return got ? c.json(got) : c.json({ error: "not found" }, 404);
  });

  app.get("/stats/models", async (c) => c.json({ models: await d.repo.modelStats() }));

  return app;
}

export function parseArms(json: string | undefined): Arm[] {
  const arms = z.array(z.object({ name: z.string(), model: z.string(), weight: z.number().positive() })).parse(JSON.parse(json ?? "[]"));
  if (!arms.length) throw new Error("FLOWPILOT_ARMS has no arm");
  return arms;
}
