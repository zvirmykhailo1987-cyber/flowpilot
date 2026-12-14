// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { join } from "node:path";
import { Cassette, Gateway, ollama, openRouter } from "@flowpilot/llm";
import { LlmClassifier, RulesClassifier, repoRoot, type Classifier } from "@flowpilot/runner";

export const ROOT = repoRoot();
export const RESULTS = join(ROOT, "evals", "results");
export const CORPUS = join(ROOT, "evals", "corpus");
export const CASSETTES = join(ROOT, "evals", "cassettes");

/** The one gateway of an eval process. CI sets FLOWPILOT_REPLAY_ONLY=1: every answer comes from evals/cassettes. */
export function gateway(): Gateway {
  return new Gateway({
    providers: [ollama(process.env.OLLAMA_URL ?? "http://127.0.0.1:11435/v1"), openRouter(process.env.OPENROUTER_API_KEY)],
    cassette: new Cassette(CASSETTES),
    replayOnly: process.env.FLOWPILOT_REPLAY_ONLY === "1",
    record: process.env.FLOWPILOT_RECORD === "1",
    capUsd: Number(process.env.FLOWPILOT_MAX_USD ?? "0.5"),
  });
}

export function classifierFor(model: string, gw: Gateway): Classifier {
  return model === "rules" ? new RulesClassifier() : new LlmClassifier(gw, model);
}

export const slug = (model: string) => model.replace(/[/:]/g, "_");
