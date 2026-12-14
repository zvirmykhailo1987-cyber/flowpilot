// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import type { ChatRequest, ChatResult, Provider } from "./types.ts";

/** For tests: answers with a function of the request; counts its calls. Free. */
export class FakeProvider implements Provider {
  readonly name = "fake";
  calls = 0;
  constructor(private readonly fn: (req: ChatRequest) => string | Promise<string>, private readonly prefix = "fake") {}
  serves(model: string): boolean {
    return model.startsWith(this.prefix);
  }
  async chat(req: ChatRequest): Promise<ChatResult> {
    this.calls++;
    const text = await this.fn(req);
    return { text, usage: { provider: this.name, model: req.model, inputTokens: 10, outputTokens: 5, latencyMs: 1, costUsd: 0, replayed: false } };
  }
}
