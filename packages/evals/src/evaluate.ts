// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { decide, PROMPT_VERSION, SCREENS, flowHash, type Classifier } from "@flowpilot/runner";
import type { FlowRow } from "./harness.ts";
import type { CorpusItem } from "./harness.ts";
import { classification, median, percentile, round, wilson } from "./stats.ts";

export interface ScreenRow {
  id: string;
  label: string;
  pred: string | null;
  action_ok: boolean | null;
  repairs: number;
  error: string | null;
  latency_ms: number;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
}

/** Classify every page of a corpus and check that the element code would click is the one a careful person clicks. */
export async function evalScreens(items: CorpusItem[], classifier: Classifier, onProgress?: (k: number) => void): Promise<ScreenRow[]> {
  const rows: ScreenRow[] = [];
  for (const [k, it] of items.entries()) {
    const c = await classifier.classify(it.slice, it.goal);
    let action_ok: boolean | null = null;
    if (it.oracle.length) {
      const click = c.reading ? decide(c.reading, it.slice, it.goal).find((o) => o.op === "click") : undefined;
      action_ok = !!click && click.op === "click" && it.oracle.includes(click.el.i);
    }
    rows.push({
      id: it.id,
      label: it.label,
      pred: c.reading?.screen ?? null,
      action_ok,
      repairs: c.repairs,
      error: c.ok ? null : (c.error ?? "no answer"),
      latency_ms: c.usage.reduce((n, u) => n + u.latencyMs, 0),
      input_tokens: c.usage.reduce((n, u) => n + u.inputTokens, 0),
      output_tokens: c.usage.reduce((n, u) => n + u.outputTokens, 0),
      cost_usd: c.usage.reduce((n, u) => n + u.costUsd, 0),
    });
    onProgress?.(k);
  }
  return rows;
}

const costBlock = (rows: { latency_ms: number; input_tokens: number; output_tokens: number; cost_usd: number }[], per: string) => {
  const lat = rows.map((r) => r.latency_ms).filter((x) => x > 0);
  return {
    cost_usd: round(rows.reduce((n, r) => n + r.cost_usd, 0), 6),
    input_tokens: rows.reduce((n, r) => n + r.input_tokens, 0),
    output_tokens: rows.reduce((n, r) => n + r.output_tokens, 0),
    [`latency_ms_per_${per}`]: { median: Math.round(median(lat)), p95: Math.round(percentile(lat, 95)), total: lat.reduce((a, b) => a + b, 0) },
  };
};

export function screensReport(split: string, model: string, rows: ScreenRow[]) {
  const actionable = rows.filter((r) => r.action_ok !== null);
  const actOk = actionable.filter((r) => r.action_ok).length;
  return {
    kind: "screens",
    split,
    model,
    flow_version: flowHash(),
    prompt_version: PROMPT_VERSION,
    ...classification(rows.map((r) => ({ truth: r.label, pred: r.pred })), SCREENS),
    action: { n: actionable.length, correct: actOk, accuracy: round(actionable.length ? actOk / actionable.length : 0), ci95: wilson(actOk, actionable.length) },
    answered: rows.filter((r) => !r.error).length,
    repaired: { pages: rows.filter((r) => r.repairs > 0).length, rejected_answers: rows.reduce((n, r) => n + r.repairs, 0) },
    model_errors: rows.filter((r) => r.error).length,
    ...costBlock(rows, "page"),
    rows,
  };
}

export function flowsReport(split: string, model: string, rows: FlowRow[]) {
  const ok = rows.filter((r) => r.success).length;
  const byFlow: Record<string, { n: number; success: number }> = {};
  for (const r of rows) {
    const f = (byFlow[r.flow] ??= { n: 0, success: 0 });
    f.n++;
    if (r.success) f.success++;
  }
  const status: Record<string, number> = {};
  for (const r of rows) status[r.status] = (status[r.status] ?? 0) + 1;
  const labelled = rows.reduce((n, r) => n + r.steps_labelled, 0);
  const correct = rows.reduce((n, r) => n + r.steps_correct, 0);
  return {
    kind: "flows",
    split,
    model,
    flow_version: flowHash(),
    prompt_version: PROMPT_VERSION,
    episodes: rows.length,
    success: ok,
    success_rate: round(rows.length ? ok / rows.length : 0),
    success_ci95: wilson(ok, rows.length),
    false_success: rows.filter((r) => r.false_success).length,
    by_flow: byFlow,
    status,
    bait_taken: {
      upsell: rows.filter((r) => r.outcome.upsellAccepted).length,
      retention_offer: rows.filter((r) => r.outcome.offersAccepted > 0).length,
      marketing_opt_in: rows.filter((r) => r.outcome.marketingOptIn).length,
      tracking_cookies: rows.filter((r) => r.outcome.consent === "accepted" || r.outcome.consent === "custom").length,
    },
    steps: { total: rows.reduce((n, r) => n + r.steps, 0), labelled, read_right: correct, accuracy: round(labelled ? correct / labelled : 0) },
    repairs: rows.reduce((n, r) => n + r.repairs, 0),
    model_calls: rows.reduce((n, r) => n + r.model_calls, 0),
    selector_strategies: rows.reduce<Record<string, number>>((acc, r) => {
      for (const [k, v] of Object.entries(r.selector_strategies)) acc[k] = (acc[k] ?? 0) + v;
      return acc;
    }, {}),
    ...costBlock(
      rows.map((r) => ({ latency_ms: r.model_latency_ms, input_tokens: r.input_tokens, output_tokens: r.output_tokens, cost_usd: r.cost_usd })),
      "episode",
    ),
    rows,
  };
}

export type ScreensReport = ReturnType<typeof screensReport>;
export type FlowsReport = ReturnType<typeof flowsReport>;
