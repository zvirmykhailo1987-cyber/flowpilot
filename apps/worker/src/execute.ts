// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import type { FinishedRun, Repo } from "@flowpilot/db";
import { runFlow, type FlowRow, type Sites } from "@flowpilot/evals";
import type { BrowserProvider, Classifier } from "@flowpilot/runner";
import { makeEpisode, type FlowName, type Split } from "@flowpilot/target-sites";

export interface ExecDeps {
  repo: Repo;
  browser: BrowserProvider;
  sites: Sites;
  classifierFor: (model: string) => Classifier;
  /** Runs the visit; replaced in tests. */
  run?: typeof runFlow;
}

export function toFinished(row: FlowRow): FinishedRun {
  return {
    agentStatus: row.status,
    success: row.success,
    reason: row.reason,
    costUsd: row.cost_usd,
    inputTokens: row.input_tokens,
    outputTokens: row.output_tokens,
    modelLatencyMs: row.model_latency_ms,
    steps: row.path.map((p, n) => ({ n, truthLabel: p.label, readLabel: p.read, repairs: 0, ops: p.ops, error: row.failure && row.failure.step === n ? row.failure.error : null })),
  };
}

/**
 * The body of the Hatchet task. Throws only for infrastructure failures (browser, site, database), which Hatchet
 * retries; an agent that fails its visit is a finished run with success = false, and is not retried. Returns null
 * when the run had already finished (the outbox delivers at least once).
 */
export async function executeRun(d: ExecDeps, runId: string): Promise<FinishedRun | null> {
  const run = await d.repo.start(runId);
  if (!run) {
    if (await d.repo.get(runId)) return null; // already finished: a duplicate delivery, nothing to do
    throw new Error(`run ${runId} does not exist`);
  }
  const spec = makeEpisode(run.flow as FlowName, run.split as Split, run.seed);
  const { page, close } = await d.browser.open();
  try {
    const { row } = await (d.run ?? runFlow)(page, d.sites, spec, d.classifierFor(run.model));
    const fin = toFinished(row);
    await d.repo.finish(runId, fin);
    return fin;
  } finally {
    await close();
  }
}
