// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
/**
 * Export to a self-hosted Langfuse over its public HTTP API (basic auth with the project's public and secret key):
 * one trace per episode with a span per step and a generation per model call, scores for success and per-step
 * correctness, and the screen corpus as a dataset with one dataset run per model.
 */
import { sha256 } from "@flowpilot/llm";
import type { FlowRow } from "./harness.ts";
import type { CorpusItem } from "./harness.ts";
import type { ScreenRow } from "./evaluate.ts";

export type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ status: number; text(): Promise<string> }>;

export interface LangfuseConfig {
  host: string;
  publicKey: string;
  secretKey: string;
  fetch?: Fetch;
}

const id = (...parts: string[]) => sha256(parts.join("|")).slice(0, 32);

export class LangfuseExporter {
  private readonly f: Fetch;
  sent = 0;
  constructor(private readonly c: LangfuseConfig) {
    this.f = c.fetch ?? (globalThis.fetch as unknown as Fetch);
  }

  private async post(path: string, body: unknown): Promise<void> {
    const auth = Buffer.from(`${this.c.publicKey}:${this.c.secretKey}`).toString("base64");
    const r = await this.f(`${this.c.host.replace(/\/$/, "")}${path}`, { method: "POST", headers: { authorization: `Basic ${auth}`, "content-type": "application/json" }, body: JSON.stringify(body) });
    if (r.status >= 300) throw new Error(`langfuse ${path}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
    this.sent++;
  }

  /** Flow runs as traces; returns the trace ids. */
  async exportFlows(model: string, runName: string, rows: FlowRow[], at = new Date()): Promise<string[]> {
    const batch: unknown[] = [];
    const ids: string[] = [];
    const ts = at.toISOString();
    for (const r of rows) {
      const traceId = id(runName, model, r.episode);
      ids.push(traceId);
      batch.push({ id: id(traceId, "t"), type: "trace-create", timestamp: ts, body: { id: traceId, name: `flow:${r.flow}`, timestamp: ts, input: { episode: r.episode, goal: r.goal }, output: { status: r.status, outcome: r.outcome }, metadata: { model, split: r.split, run: runName }, tags: [r.split, r.flow, model] } });
      r.path.forEach((p, n) => {
        const spanId = id(traceId, "s", String(n));
        batch.push({ id: id(spanId, "e"), type: "span-create", timestamp: ts, body: { id: spanId, traceId, name: `step ${n}: ${p.read ?? "no reading"}`, startTime: ts, input: { truth: p.label }, output: { read: p.read, ops: p.ops } } });
        batch.push({ id: id(spanId, "score"), type: "score-create", timestamp: ts, body: { id: id(spanId, "sc"), traceId, observationId: spanId, name: "screen_correct", value: p.read === p.label ? 1 : 0, dataType: "NUMERIC" } });
      });
      if (r.model_calls)
        batch.push({ id: id(traceId, "g"), type: "generation-create", timestamp: ts, body: { id: id(traceId, "gen"), traceId, name: "screen_reading (all calls)", model, startTime: ts, usage: { input: r.input_tokens, output: r.output_tokens, unit: "TOKENS" }, costDetails: { total: r.cost_usd }, metadata: { calls: r.model_calls, latency_ms: r.model_latency_ms, repairs: r.repairs } } });
      batch.push({ id: id(traceId, "ok"), type: "score-create", timestamp: ts, body: { id: id(traceId, "success"), traceId, name: "flow_success", value: r.success ? 1 : 0, dataType: "NUMERIC", comment: r.reason } });
    }
    for (let i = 0; i < batch.length; i += 200) await this.post("/api/public/ingestion", { batch: batch.slice(i, i + 200) });
    return ids;
  }

  /** The screen corpus as a dataset, and one model's answers as a dataset run linked to traces. */
  async exportScreens(dataset: string, model: string, runName: string, items: CorpusItem[], rows: ScreenRow[], at = new Date()): Promise<void> {
    await this.post("/api/public/datasets", { name: dataset, description: "flowpilot screen corpus (synthetic sites)" });
    const byId = new Map(rows.map((r) => [r.id, r]));
    const ts = at.toISOString();
    for (const it of items) {
      await this.post("/api/public/dataset-items", { datasetName: dataset, id: id(dataset, it.id), input: { slice: it.slice, goal: it.goal }, expectedOutput: { screen: it.label, oracle: it.oracle }, metadata: { flow: it.flow, split: it.split } });
      const r = byId.get(it.id);
      if (!r) continue;
      const traceId = id(runName, model, it.id);
      await this.post("/api/public/ingestion", {
        batch: [
          { id: id(traceId, "t"), type: "trace-create", timestamp: ts, body: { id: traceId, name: "classify-screen", timestamp: ts, input: { id: it.id }, output: { screen: r.pred }, metadata: { model } } },
          { id: id(traceId, "s"), type: "score-create", timestamp: ts, body: { id: id(traceId, "sc"), traceId, name: "screen_correct", value: r.pred === r.label ? 1 : 0, dataType: "NUMERIC" } },
        ],
      });
      await this.post("/api/public/dataset-run-items", { runName, datasetItemId: id(dataset, it.id), traceId, metadata: { model } });
    }
  }
}

export function langfuseFromEnv(): LangfuseExporter | null {
  const { LANGFUSE_HOST, LANGFUSE_PUBLIC_KEY, LANGFUSE_SECRET_KEY } = process.env;
  return LANGFUSE_HOST && LANGFUSE_PUBLIC_KEY && LANGFUSE_SECRET_KEY ? new LangfuseExporter({ host: LANGFUSE_HOST, publicKey: LANGFUSE_PUBLIC_KEY, secretKey: LANGFUSE_SECRET_KEY }) : null;
}
