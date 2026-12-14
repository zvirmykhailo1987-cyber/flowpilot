// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { createHash } from "node:crypto";
import type { Attempt, Usage } from "@flowpilot/llm";
import type { Page } from "playwright";
import { runOp, type OpResult } from "./act.ts";
import type { Classifier } from "./classifier.ts";
import { decide, type Goal, type Op } from "./policy.ts";
import type { ScreenReading } from "./schema.ts";
import { settledSlice, type DomSlice } from "./slice.ts";

export interface StepTrace {
  n: number;
  /** Path of the page, kept for joining with the truth; the model never sees it. */
  path: string;
  slice: DomSlice;
  reading?: ScreenReading;
  attempts: Attempt[];
  repairs: number;
  ops: Op[];
  results: OpResult[];
  usage: Usage[];
  classifyMs: number;
  actMs: number;
  error?: string;
  screenshot?: string;
}

export type RunStatus = "success" | "wrong_goal" | "aborted" | "stuck" | "step_limit" | "model_error" | "action_error";

export interface RunResult {
  status: RunStatus;
  reason: string;
  steps: StepTrace[];
  costUsd: number;
  inputTokens: number;
  outputTokens: number;
  ms: number;
}

export interface RunOptions {
  maxSteps?: number;
  /** Called with a PNG of every page (or only failing ones); returns where it was stored. */
  screenshot?: "all" | "failures" | "none";
  saveScreenshot?: (n: number, png: Buffer) => Promise<string>;
}

/** One visit: observe → classify (model) → decide (code) → act (code) until done, aborted or out of steps. */
export async function runEpisode(page: Page, startUrl: string, goal: Goal, classifier: Classifier, o: RunOptions = {}): Promise<RunResult> {
  const t0 = Date.now();
  const steps: StepTrace[] = [];
  const seen = new Map<string, number>();
  const maxSteps = o.maxSteps ?? 25;
  const finish = (status: RunStatus, reason: string): RunResult => {
    const usage = steps.flatMap((s) => s.usage);
    return {
      status,
      reason,
      steps,
      costUsd: usage.reduce((n, u) => n + u.costUsd, 0),
      inputTokens: usage.reduce((n, u) => n + u.inputTokens, 0),
      outputTokens: usage.reduce((n, u) => n + u.outputTokens, 0),
      ms: Date.now() - t0,
    };
  };
  const shot = async (step: StepTrace) => {
    if (o.saveScreenshot) step.screenshot = await o.saveScreenshot(step.n, await page.screenshot({ fullPage: false }));
  };

  await page.goto(startUrl, { waitUntil: "domcontentloaded" });
  for (let n = 0; n < maxSteps; n++) {
    const slice = await settledSlice(page);
    const step: StepTrace = { n, path: new URL(page.url()).pathname, slice, attempts: [], repairs: 0, ops: [], results: [], usage: [], classifyMs: 0, actMs: 0 };
    steps.push(step);
    if (o.screenshot === "all") await shot(step);

    const key = createHash("sha1").update(slice.text + slice.elements.map((e) => `${e.role}${e.name}${e.checked ?? ""}`).join("|")).digest("hex");
    seen.set(key, (seen.get(key) ?? 0) + 1);
    if ((seen.get(key) ?? 0) >= 3) {
      step.error = "the same page came back three times";
      if (o.screenshot === "failures") await shot(step);
      return finish("stuck", step.error);
    }

    const c0 = Date.now();
    const c = await classifier.classify(slice, goal);
    step.classifyMs = Date.now() - c0;
    step.attempts = c.attempts;
    step.repairs = c.repairs;
    step.usage = c.usage;
    if (!c.ok || !c.reading) {
      step.error = c.error ?? "no reading";
      if (o.screenshot === "failures") await shot(step);
      return finish("model_error", step.error);
    }
    step.reading = c.reading;
    step.ops = decide(c.reading, slice, goal);

    const a0 = Date.now();
    for (const op of step.ops) {
      if (op.op === "done") {
        step.actMs = Date.now() - a0;
        return finish(op.success ? "success" : "wrong_goal", op.reason);
      }
      if (op.op === "abort") {
        step.error = op.reason;
        if (o.screenshot === "failures") await shot(step);
        return finish("aborted", op.reason);
      }
      const r = await runOp(page, op);
      step.results.push(r);
      if (!r.ok) {
        step.error = `${op.op} "${r.element?.name}": ${r.error}`;
        if (o.screenshot === "failures") await shot(step);
        return finish("action_error", step.error);
      }
    }
    step.actMs = Date.now() - a0;
  }
  return finish("step_limit", `no end after ${maxSteps} steps`);
}
