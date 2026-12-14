// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import type { Cassette } from "./cassette.ts";
import { ModelUnavailable, SpendCapExceeded } from "./errors.ts";
import { worstCaseUsd } from "./prices.ts";
import type { ChatRequest, ChatResult, Provider, Usage } from "./types.ts";

export interface CallRecord {
  requested: string;
  model: string;
  ok: boolean;
  error?: string;
  usage?: Usage;
  /** Set when this model answered because an earlier one of the chain failed. */
  fallbackFrom?: string;
}

export interface GatewayOptions {
  providers: Provider[];
  cassette?: Cassette;
  /** With replay-only a cassette miss is an error and no provider is ever called (CI, the public demo). */
  replayOnly?: boolean;
  /** Write every live answer to the cassette. */
  record?: boolean;
  /** Per-process spend cap in USD. A call whose worst case could pass it is refused before it is sent. */
  capUsd?: number;
  /** model → models to try, in order, when it gives no usable answer. */
  fallbacks?: Record<string, string[]>;
}

/**
 * The only door to the models. Order for each request: cassette → (replay-only? stop) → the requested model's provider →
 * each fallback in turn. Every attempt lands in `ledger`, with tokens, latency and `cost_usd`.
 */
export class Gateway {
  readonly ledger: CallRecord[] = [];
  spentUsd = 0;

  constructor(private readonly o: GatewayOptions) {}

  get replayOnly(): boolean {
    return !!this.o.replayOnly;
  }

  async chat(req: ChatRequest): Promise<ChatResult> {
    const chain = [req.model, ...(this.o.fallbacks?.[req.model] ?? [])];
    let last: unknown;
    for (const model of chain) {
      const r = { ...req, model };
      try {
        const res = await this.one(r);
        this.ledger.push({ requested: req.model, model, ok: true, usage: res.usage, ...(model !== req.model ? { fallbackFrom: req.model } : {}) });
        return res;
      } catch (err) {
        last = err;
        this.ledger.push({ requested: req.model, model, ok: false, error: (err as Error).message, ...(model !== req.model ? { fallbackFrom: req.model } : {}) });
        if (err instanceof SpendCapExceeded) throw err;
      }
    }
    throw last instanceof Error ? last : new ModelUnavailable(String(last));
  }

  private async one(req: ChatRequest): Promise<ChatResult> {
    const hit = this.o.cassette?.get(req);
    if (hit) return hit;
    if (this.o.replayOnly) throw new ModelUnavailable(`replay-only: no recorded answer for ${req.model} (${req.schemaName})`);
    const provider = this.o.providers.find((p) => p.serves(req.model));
    if (!provider) throw new ModelUnavailable(`no provider serves ${req.model}`);
    const cap = this.o.capUsd ?? 0.5;
    const worst = worstCaseUsd(req.model, req.messages.reduce((n, m) => n + m.content.length, 0), req.maxTokens);
    if (this.spentUsd + worst > cap) throw new SpendCapExceeded(this.spentUsd, worst, cap);
    const res = await provider.chat(req);
    this.spentUsd += res.usage.costUsd;
    if (this.o.record) this.o.cassette?.put(req, res);
    return res;
  }
}
