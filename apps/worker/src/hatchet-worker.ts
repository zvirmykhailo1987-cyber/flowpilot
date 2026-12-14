// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
/**
 * Hatchet worker. Needs HATCHET_CLIENT_TOKEN (from the self-hosted Hatchet of compose.yaml), DATABASE_URL and
 * TARGET_SITES_URL. Each run is one task: two retries with exponential backoff for infrastructure failures, a
 * ten-minute execution timeout, two runs at a time per worker (each holds a browser context).
 */
import { HatchetClient } from "@hatchet-dev/typescript-sdk/v1";
import { connect } from "@flowpilot/db";
import { assertFrozen, LocalPlaywright } from "@flowpilot/runner";
import { classifierFactory, productionGateway } from "./config.ts";
import { executeRun } from "./execute.ts";

export const RETRIES = 2;
const hatchet = HatchetClient.init();
const flowVersion = assertFrozen();
const { repo } = connect(process.env.DATABASE_URL ?? "postgres://flowpilot:flowpilot-local@127.0.0.1:5472/flowpilot");
const browser = new LocalPlaywright();
const classifierFor = classifierFactory(productionGateway());
const sites = { base: process.env.TARGET_SITES_URL ?? "http://127.0.0.1:4310", close: async () => {} };

export const runTask = hatchet.task({
  name: "flowpilot-run",
  retries: RETRIES,
  backoff: { factor: 2, maxSeconds: 60 },
  executionTimeout: "10m",
  fn: async (input: { runId: string }, ctx) => {
    try {
      const fin = await executeRun({ repo, browser, sites, classifierFor }, input.runId);
      if (!fin) return { status: "duplicate", success: null, flowVersion };
      return { status: fin.agentStatus, success: fin.success, flowVersion };
    } catch (err) {
      if (ctx.retryCount() >= RETRIES) await repo.fail(input.runId, `after ${RETRIES + 1} attempts: ${(err as Error).message}`);
      throw err;
    }
  },
});

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, "/").replace(/^([A-Z]):/, "/$1:")}` || process.argv[1]?.endsWith("hatchet-worker.ts")) {
  const worker = await hatchet.worker("flowpilot-worker", { workflows: [runTask], slots: 2 });
  console.log(`flowpilot worker, flow version ${flowVersion}`);
  await worker.start();
}
