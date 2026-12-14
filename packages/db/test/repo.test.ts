// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { describe, expect, it } from "vitest";
import { memoryRepo } from "../src/pglite.ts";

const NEW = { flow: "cancel-maze", split: "heldout", seed: 1001, model: "ollama/qwen2.5:3b-instruct", arm: "A", flowVersion: "abc" };

describe("runs repository on real Postgres (PGlite)", () => {
  it("enqueues a run and its outbox message together, dispatches each message once", async () => {
    const { repo, close } = await memoryRepo();
    const run = await repo.enqueue(NEW);
    expect(run.state).toBe("queued");
    const claimed = await repo.claimOutbox();
    expect(claimed.map((c) => c.runId)).toEqual([run.id]);
    await repo.markDispatched(claimed[0]!.id);
    expect(await repo.claimOutbox()).toEqual([]);
    await close();
  });

  it("counts attempts, stores steps, and rewrites them on a retried attempt", async () => {
    const { repo, close } = await memoryRepo();
    const run = await repo.enqueue(NEW);
    await repo.start(run.id);
    await repo.start(run.id);
    const fin = { agentStatus: "success", success: true, reason: "cancelled", costUsd: 0, inputTokens: 900, outputTokens: 80, modelLatencyMs: 4200 };
    await repo.finish(run.id, { ...fin, steps: [{ n: 0, truthLabel: "account_home", readLabel: "account_home", repairs: 0, ops: ["click:Membership"], error: null }] });
    await repo.finish(run.id, { ...fin, steps: [{ n: 0, truthLabel: "account_home", readLabel: "account_home", repairs: 1, ops: [], error: null }, { n: 1, truthLabel: "cancel_confirm", readLabel: "cancel_confirm", repairs: 0, ops: [], error: null }] });
    const got = await repo.get(run.id);
    expect(got?.run).toMatchObject({ state: "succeeded", attempts: 2, success: true, inputTokens: 900 });
    expect(got?.steps.map((s) => s.n)).toEqual([0, 1]);
    const stats = await repo.modelStats();
    expect(stats).toEqual([{ model: NEW.model, runs: 1, succeeded: 1, costUsd: 0, meanLatencyMs: 4200 }]);
    await close();
  });

  it("marks a run whose task failed after its retries", async () => {
    const { repo, close } = await memoryRepo();
    const run = await repo.enqueue(NEW);
    await repo.fail(run.id, "browser crashed");
    expect((await repo.get(run.id))?.run).toMatchObject({ state: "failed", reason: "browser crashed" });
    expect((await repo.list()).length).toBe(1);
    await close();
  });
});
