// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { memoryRepo } from "@flowpilot/db/pglite";
import type { FlowRow } from "@flowpilot/evals";
import { describe, expect, it } from "vitest";
import { dispatchOnce } from "../src/dispatcher.ts";
import { executeRun } from "../src/execute.ts";

const row = (success: boolean): FlowRow =>
  ({
    status: success ? "success" : "aborted",
    reason: success ? "cancelled" : "no element declines the offer",
    success,
    cost_usd: 0,
    input_tokens: 1800,
    output_tokens: 140,
    model_latency_ms: 9000,
    path: [
      { label: "account_home", read: "account_home", ops: ["click:Membership"] },
      { label: "retention_offer", read: "retention_offer", ops: ["abort"] },
    ],
    failure: success ? null : { step: 1, label: "retention_offer", read: "retention_offer", error: "no element declines the offer" },
  }) as unknown as FlowRow;

const fakeBrowser = { name: "fake", open: async () => ({ page: {} as never, close: async () => {} }), shutdown: async () => {} };
const sites = { base: "http://sites", close: async () => {} };

describe("worker", () => {
  it("dispatches outbox messages once, then executes the run and stores its steps", async () => {
    const { repo, close } = await memoryRepo();
    const run = await repo.enqueue({ flow: "cancel-retention", split: "heldout", seed: 1001, model: "m", arm: "A", flowVersion: "v" });
    const sent: string[] = [];
    expect(await dispatchOnce(repo, async (id) => void sent.push(id))).toBe(1);
    expect(await dispatchOnce(repo, async (id) => void sent.push(id))).toBe(0);
    expect(sent).toEqual([run.id]);
    const fin = await executeRun({ repo, browser: fakeBrowser, sites, classifierFor: () => ({}) as never, run: async () => ({ row: row(false), run: {} as never }) }, run.id);
    expect(fin?.success).toBe(false);
    const got = await repo.get(run.id);
    expect(got?.run).toMatchObject({ state: "succeeded", success: false, attempts: 1, agentStatus: "aborted" });
    expect(got?.steps[1]?.error).toBe("no element declines the offer");
    await close();
  });

  it("an infrastructure failure propagates (Hatchet retries it) and leaves the run running", async () => {
    const { repo, close } = await memoryRepo();
    const run = await repo.enqueue({ flow: "cancel-maze", split: "train", seed: 1, model: "m", arm: null, flowVersion: "v" });
    const boom = async () => {
      throw new Error("browser crashed");
    };
    await expect(executeRun({ repo, browser: fakeBrowser, sites, classifierFor: () => ({}) as never, run: boom }, run.id)).rejects.toThrow("browser crashed");
    expect((await repo.get(run.id))?.run.state).toBe("running");
    await close();
  });

  it("a duplicate delivery of a finished run does nothing: no second visit, no second attempt, results kept", async () => {
    const { repo, close } = await memoryRepo();
    const run = await repo.enqueue({ flow: "cancel-maze", split: "train", seed: 1, model: "m", arm: null, flowVersion: "v" });
    let visits = 0;
    const visit = async () => (visits++, { row: row(true), run: {} as never });
    const deps = { repo, browser: fakeBrowser, sites, classifierFor: () => ({}) as never, run: visit };
    expect((await executeRun(deps, run.id))?.success).toBe(true);
    expect(await executeRun(deps, run.id)).toBeNull();
    expect(visits).toBe(1);
    expect((await repo.get(run.id))?.run).toMatchObject({ state: "succeeded", attempts: 1, success: true });
    await expect(executeRun(deps, "00000000-0000-0000-0000-000000000000")).rejects.toThrow("does not exist");
    await close();
  });

  it("a crash mid-visit, then a retry: one finished run, its steps written once", async () => {
    const { repo, close } = await memoryRepo();
    const run = await repo.enqueue({ flow: "cancel-maze", split: "train", seed: 2, model: "m", arm: null, flowVersion: "v" });
    let n = 0;
    const flaky = async () => {
      if (n++ === 0) throw new Error("page crashed");
      return { row: row(true), run: {} as never };
    };
    const deps = { repo, browser: fakeBrowser, sites, classifierFor: () => ({}) as never, run: flaky };
    await expect(executeRun(deps, run.id)).rejects.toThrow("page crashed");
    await executeRun(deps, run.id);
    const got = await repo.get(run.id);
    expect(got?.run).toMatchObject({ state: "succeeded", attempts: 2 });
    expect(got?.steps).toHaveLength(2);
    await close();
  });

  it("a run failed for good is not restarted by a late delivery", async () => {
    const { repo, close } = await memoryRepo();
    const run = await repo.enqueue({ flow: "cancel-maze", split: "train", seed: 3, model: "m", arm: null, flowVersion: "v" });
    await repo.fail(run.id, "after 3 attempts: site down");
    expect(await executeRun({ repo, browser: fakeBrowser, sites, classifierFor: () => ({}) as never, run: async () => ({ row: row(true), run: {} as never }) }, run.id)).toBeNull();
    expect((await repo.get(run.id))?.run.state).toBe("failed");
    await close();
  });

  it("the browser is closed even when the visit throws", async () => {
    const { repo, close } = await memoryRepo();
    const run = await repo.enqueue({ flow: "cancel-maze", split: "train", seed: 4, model: "m", arm: null, flowVersion: "v" });
    let closed = 0;
    const browser = { name: "fake", open: async () => ({ page: {} as never, close: async () => void closed++ }), shutdown: async () => {} };
    await expect(executeRun({ repo, browser, sites, classifierFor: () => ({}) as never, run: async () => { throw new Error("x"); } }, run.id)).rejects.toThrow();
    expect(closed).toBe(1);
    await close();
  });
});
