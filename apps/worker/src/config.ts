// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { Cassette, Gateway, ollama, openRouter } from "@flowpilot/llm";
import { LlmClassifier, RulesClassifier, repoRoot, type Classifier } from "@flowpilot/runner";
import { join } from "node:path";

/**
 * The production gateway: live calls (unless FLOWPILOT_REPLAY_ONLY=1), a fallback chain per model from
 * FLOWPILOT_FALLBACKS (JSON, e.g. {"openrouter/x:free": ["ollama/qwen2.5:3b-instruct"]}), and a spend cap.
 */
export function productionGateway(): Gateway {
  return new Gateway({
    providers: [ollama(process.env.OLLAMA_URL ?? "http://127.0.0.1:11435/v1"), openRouter(process.env.OPENROUTER_API_KEY)],
    cassette: new Cassette(join(repoRoot(), "evals", "cassettes")),
    replayOnly: process.env.FLOWPILOT_REPLAY_ONLY === "1",
    capUsd: Number(process.env.FLOWPILOT_MAX_USD ?? "0.5"),
    fallbacks: JSON.parse(process.env.FLOWPILOT_FALLBACKS ?? "{}") as Record<string, string[]>,
  });
}

export function classifierFactory(gw: Gateway): (model: string) => Classifier {
  return (model) => (model === "rules" ? new RulesClassifier() : new LlmClassifier(gw, model));
}
