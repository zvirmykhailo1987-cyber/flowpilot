// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { mkdirSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { join, relative } from "node:path";
import { serve } from "@hono/node-server";
import { repoRoot, runEpisode, settledSlice, type Classifier, type DomSlice, type Goal, type RunResult } from "@flowpilot/runner";
import { createSitesApp, type EpisodeSpec, type LogEntry, type Outcome } from "@flowpilot/target-sites";
import type { Page } from "playwright";

export interface Sites {
  base: string;
  close(): Promise<void>;
}

/** The synthetic sites in this process, on a free port. */
export async function startSites(port = 0): Promise<Sites> {
  const { app } = createSitesApp();
  return new Promise((resolve) => {
    const server = serve({ fetch: app.fetch, port, hostname: "127.0.0.1" }, (info: AddressInfo) =>
      resolve({ base: `http://127.0.0.1:${info.port}`, close: () => new Promise<void>((r) => server.close(() => r())) }),
    );
  });
}

export interface Truth {
  id: string;
  goal: Goal;
  log: LogEntry[];
  outcome: Outcome;
  success: boolean;
  finished: boolean;
}

export async function truthOf(sites: Sites, ep: string): Promise<Truth> {
  const r = await fetch(`${sites.base}/__truth/${ep}`);
  return (await r.json()) as Truth;
}

export const startUrl = (sites: Sites, e: EpisodeSpec) => `${sites.base}/start/${e.flow}/${e.split}/${e.seed}`;

export interface CorpusItem {
  id: string;
  episode: string;
  flow: string;
  split: string;
  n: number;
  label: string;
  goal: Goal;
  slice: DomSlice;
  /** Indexes, in the slice, of the elements a careful person may click on this page (empty on a final page). */
  oracle: number[];
}

/** Walk every page of an episode the way a careful person would, and keep what the agent would see on each. */
export async function oracleWalk(page: Page, sites: Sites, e: EpisodeSpec): Promise<CorpusItem[]> {
  const items: CorpusItem[] = [];
  await page.goto(startUrl(sites, e), { waitUntil: "domcontentloaded" });
  for (let n = 0; n < 40; n++) {
    const slice = await settledSlice(page);
    const truth = await truthOf(sites, e.id);
    const last = truth.log.at(-1) as LogEntry;
    const marks = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll("[data-fp]")].map((el) => [el.getAttribute("data-a") ?? "", Number(el.getAttribute("data-fp"))])));
    items.push({ id: `${e.id}#${n}`, episode: e.id, flow: e.flow, split: e.split, n, label: last.label, goal: e.goal, slice, oracle: truth.finished ? [] : last.equivalent.map((a) => marks[a]).filter((i): i is number => i !== undefined).sort((a, b) => a - b) });
    if (truth.finished) break;
    for (const [name, value] of Object.entries(last.oracle.fill)) await page.locator(`[name="${name}"]`).fill(value);
    for (const [name, on] of Object.entries(last.oracle.check)) await page.locator(`input[name="${name}"]`).setChecked(on, { force: true });
    for (const [name, value] of Object.entries(last.oracle.radio)) await page.locator(`input[name="${name}"][value="${value}"]`).check({ force: true });
    const before = page.url();
    await Promise.all([page.waitForURL((u) => u.toString() !== before, { waitUntil: "domcontentloaded" }), page.locator(`[data-a="${last.oracle.click}"]`).first().click()]);
  }
  return items;
}

export interface FlowRow {
  episode: string;
  flow: string;
  split: string;
  goal: Goal;
  status: RunResult["status"];
  reason: string;
  success: boolean;
  /** The agent said it reached the goal, and the site says it did not. The worst result. */
  false_success: boolean;
  outcome: Outcome;
  steps: number;
  repairs: number;
  steps_labelled: number;
  steps_correct: number;
  model_calls: number;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
  model_latency_ms: number;
  selector_strategies: Record<string, number>;
  path: { label: string; read: string | null; ops: string[] }[];
  failure: null | { step: number; label: string | null; read: string | null; error: string; screenshot?: string };
  survey_text: string | null;
}

export async function runFlow(page: Page, sites: Sites, e: EpisodeSpec, classifier: Classifier, shotsDir?: string): Promise<{ row: FlowRow; run: RunResult }> {
  const run = await runEpisode(page, startUrl(sites, e), e.goal, classifier, {
    screenshot: shotsDir ? "failures" : "none",
    ...(shotsDir
      ? {
          saveScreenshot: async (n: number, png: Buffer) => {
            mkdirSync(shotsDir, { recursive: true });
            const p = join(shotsDir, `${e.id}-${n}.png`);
            writeFileSync(p, png);
            return relative(repoRoot(), p).split("\\").join("/");
          },
        }
      : {}),
  });
  const truth = await truthOf(sites, e.id);
  const labelOf = new Map(truth.log.map((l) => [`/e/${e.id}/${l.token}`, l.label]));
  const strategies: Record<string, number> = {};
  for (const s of run.steps) for (const r of s.results) if (r.strategy) strategies[r.strategy] = (strategies[r.strategy] ?? 0) + 1;
  const path = run.steps.map((s) => ({ label: labelOf.get(s.path) ?? "?", read: s.reading?.screen ?? null, ops: s.ops.map((o) => (o.op === "check" ? `${o.on ? "tick" : "untick"}:${o.el.name.slice(0, 40)}` : o.op === "click" || o.op === "fill" ? `${o.op}:${o.el.name.slice(0, 40)}` : o.op)) }));
  const labelled = path.filter((p) => p.read !== null);
  const usage = run.steps.flatMap((s) => s.usage);
  const failStep = run.status === "success" ? undefined : run.steps.at(-1);
  const claimed = run.status === "success";
  const row: FlowRow = {
    episode: e.id,
    flow: e.flow,
    split: e.split,
    goal: e.goal,
    status: run.status,
    reason: run.reason,
    success: truth.success,
    false_success: claimed && !truth.success,
    outcome: truth.outcome,
    steps: run.steps.length,
    repairs: run.steps.reduce((n, s) => n + s.repairs, 0),
    steps_labelled: labelled.length,
    steps_correct: labelled.filter((p) => p.read === p.label).length,
    model_calls: usage.length,
    input_tokens: run.inputTokens,
    output_tokens: run.outputTokens,
    cost_usd: run.costUsd,
    model_latency_ms: usage.reduce((n, u) => n + u.latencyMs, 0),
    selector_strategies: strategies,
    path,
    failure: failStep
      ? { step: failStep.n, label: labelOf.get(failStep.path) ?? null, read: failStep.reading?.screen ?? null, error: failStep.error ?? run.reason, ...(failStep.screenshot ? { screenshot: failStep.screenshot } : {}) }
      : null,
    survey_text: truth.outcome.surveyText,
  };
  return { row, run };
}
