// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
/**
 * The whole path on a real Postgres (compose.yaml `db`): migrations → API over HTTP → run + outbox in one transaction →
 * dispatcher claims the outbox → the worker body runs the visit in Chromium on the synthetic sites → the API reports
 * the finished run. Hatchet is replaced by a direct call here; with `--hatchet` the dispatcher enqueues into the
 * self-hosted Hatchet of compose.yaml instead (needs HATCHET_CLIENT_TOKEN and a running `pnpm --filter
 * @flowpilot/worker worker`). Uses the rules baseline, so no model is called. Writes evals/results/live-check.json.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import type { AddressInfo } from "node:net";
import { connect, migrateUrl } from "@flowpilot/db";
import { startSites } from "@flowpilot/evals";
import { LocalPlaywright, repoRoot, RulesClassifier } from "@flowpilot/runner";
import { createApi } from "../apps/api/src/app.ts";
import { dispatchOnce } from "../apps/worker/src/dispatcher.ts";
import { executeRun } from "../apps/worker/src/execute.ts";

const url = process.env.DATABASE_URL ?? "postgres://flowpilot:flowpilot-local@127.0.0.1:5472/flowpilot";
const checks: { check: string; ok: boolean; detail?: string }[] = [];
const check = (name: string, ok: boolean, detail?: string) => {
  checks.push({ check: name, ok, ...(detail ? { detail } : {}) });
  console.log(`${ok ? "✓" : "✗"} ${name}${detail ? ` — ${detail}` : ""}`);
};

await migrateUrl(url, join(repoRoot(), "packages", "db", "drizzle"));
const { repo, close } = connect(url);
const app = createApi({ repo, arms: [{ name: "A", model: "rules", weight: 1 }], flowVersion: "live-check", token: "live-check-token" });  // secret-scan: ignore (local test token, not a secret)
const server = await new Promise<{ base: string; stop: () => void }>((res) => {
  const s = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" }, (i: AddressInfo) => res({ base: `http://127.0.0.1:${i.port}`, stop: () => s.close() }));
});
const viaHatchet = process.argv.includes("--hatchet");
// With Hatchet the worker is another process and reaches the sites on the fixed port it is configured with.
let sites = await startSites(viaHatchet ? 4310 : 0);
const browser = new LocalPlaywright();
const api = (path: string, init: RequestInit = {}) => fetch(`${server.base}${path}`, { ...init, headers: { authorization: "Bearer live-check-token", "content-type": "application/json", ...(init.headers ?? {}) } });
try {
  check("unauthenticated POST is refused", (await fetch(`${server.base}/runs`, { method: "POST", body: "{}" })).status === 401);
  check("invalid request is refused", (await api("/runs", { method: "POST", body: JSON.stringify({ flow: "nope" }) })).status === 400);
  const ids: string[] = [];
  for (const flow of ["quiz-subscribe", "cancel-retention"]) {
    const r = await api("/runs", { method: "POST", body: JSON.stringify({ flow, split: "train", seed: 3 }) });
    const body = (await r.json()) as { id: string; state: string; arm: string };
    check(`POST /runs ${flow} → 202 queued, arm ${body.arm}`, r.status === 202 && body.state === "queued");
    ids.push(body.id);
  }
  if (!viaHatchet) {
    const enqueued: string[] = [];
    const n = await dispatchOnce(repo, async (id) => void enqueued.push(id));
    check("dispatcher claims both outbox messages", n >= 2 && ids.every((i) => enqueued.includes(i)), `${n} dispatched`);
    check("a second dispatch finds nothing (claimed once)", (await dispatchOnce(repo, async () => {})) === 0);
    for (const id of ids) await executeRun({ repo, browser, sites, classifierFor: () => new RulesClassifier() }, id);
  } else {
    const { HatchetClient } = await import("@hatchet-dev/typescript-sdk/v1");
    const task = HatchetClient.init().task<{ runId: string }>({ name: "flowpilot-run" });
    const n = await dispatchOnce(repo, async (id) => void (await task.runNoWait({ runId: id })));
    check("dispatcher hands both outbox messages to Hatchet", n >= 2, `${n} dispatched`);
    await until(async () => (await Promise.all(ids.map((i) => repo.get(i)))).every((g) => g?.run.state === "succeeded"), 180);
    // An infrastructure failure: the sites are down when the worker starts the visit; Hatchet retries with backoff.
    await sites.close();
    const r = await api("/runs", { method: "POST", body: JSON.stringify({ flow: "trial-subscribe", split: "train", seed: 4 }) });
    const retried = ((await r.json()) as { id: string }).id;
    await dispatchOnce(repo, async (id) => void (await task.runNoWait({ runId: id })));
    await until(async () => ((await repo.get(retried))?.run.attempts ?? 0) >= 1, 60);
    sites = await startSites(4310);
    await until(async () => (await repo.get(retried))?.run.state === "succeeded", 180);
    const g = await repo.get(retried);
    check("a visit whose first attempt hit a dead site is retried by Hatchet and succeeds", g?.run.success === true && (g?.run.attempts ?? 0) >= 2, `${g?.run.attempts} attempts`);
  }
  for (const id of ids) {
    const got = (await (await api(`/runs/${id}`)).json()) as { run: { state: string; success: boolean; attempts: number }; steps: unknown[] };
    check(`run of ${ids.indexOf(id) === 0 ? "quiz-subscribe" : "cancel-retention"} finished with success and its steps`, got.run.state === "succeeded" && got.run.success === true && got.steps.length > 3, `${got.steps.length} steps, attempt ${got.run.attempts}`);
  }
  const stats = (await (await api("/stats/models")).json()) as { models: { model: string; runs: number }[] };
  check("per-model stats include the runs", (stats.models.find((m) => m.model === "rules")?.runs ?? 0) >= 2);
} finally {
  await browser.shutdown();
  await sites.close();
  server.stop();
  await close();
}
async function until(cond: () => Promise<boolean>, seconds: number): Promise<void> {
  for (let t = 0; t < seconds * 2; t++) {
    if (await cond()) return;
    await new Promise((r) => setTimeout(r, 500));
  }
}

const ok = checks.every((c) => c.ok);
writeFileSync(join(repoRoot(), "evals", "results", viaHatchet ? "live-check-hatchet.json" : "live-check.json"), `${JSON.stringify({ kind: "live-check", database: "postgres (compose.yaml db)", queue: viaHatchet ? "self-hosted Hatchet (compose.yaml), separate worker process" : "direct call (Hatchet not used)", checks }, null, 1)}\n`);
process.exit(ok ? 0 : 1);
