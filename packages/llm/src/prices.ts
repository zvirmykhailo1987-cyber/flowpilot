// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir

/**
 * USD per million tokens (input, output), used for the cost column and the spend cap.
 *
 * Only the free rows are used by this repository: local models served by Ollama and OpenRouter's `:free` variants
 * cost 0. Paid rows are ASSUMED list prices kept for the cap only (🔒 not called from here); check the provider's page.
 * An unknown model is charged at the most expensive row, so the cap errs on the safe side.
 */
export const PRICES: Record<string, readonly [number, number]> = {
  "openai/gpt-5-mini": [0.25, 2.0],
  "anthropic/claude-haiku-5-5": [0.1, 0.5],
};
export const WORST: readonly [number, number] = [15, 75];

export function pricePerMillion(model: string): readonly [number, number] {
  if (model.startsWith("ollama/") || model.endsWith(":free") || model.startsWith("fake")) return [0, 0];
  return PRICES[model] ?? WORST;
}

export function costUsd(model: string, inputTokens: number, outputTokens: number): number {
  const [pin, pout] = pricePerMillion(model);
  return (inputTokens * pin + outputTokens * pout) / 1_000_000;
}

/** A pessimistic token count for the cap: one token per three characters of the prompt. */
export function worstCaseUsd(model: string, promptChars: number, maxTokens: number): number {
  return costUsd(model, Math.ceil(promptChars / 3), maxTokens);
}
