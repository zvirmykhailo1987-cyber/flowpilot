// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
/**
 * Release gate. flows/release.json names the model in production. It may stay or be switched only to a model that
 * wins the held-out benchmark under rules fixed before any held-out result existed:
 *   1. no false success (the agent never says "done" when the site says otherwise);
 *   2. flow success at least that of every other measured model, the rules baseline included;
 *   3. macro-F1 of screen classification at least the rules baseline's.
 */
export interface ModelSummary {
  model: string;
  flow_success: number;
  episodes: number;
  false_success: number;
  bait_taken: number;
  macro_f1: number;
  action_accuracy: number;
}

export interface GateVerdict {
  model: string;
  releasable: boolean;
  reasons: string[];
}

export function gate(models: ModelSummary[]): GateVerdict[] {
  const baseline = models.find((m) => m.model === "rules");
  return models.map((m) => {
    const reasons: string[] = [];
    if (m.false_success > 0) reasons.push(`${m.false_success} false success(es)`);
    for (const o of models) if (o.model !== m.model && o.flow_success > m.flow_success) reasons.push(`loses on flow success to ${o.model} (${m.flow_success} < ${o.flow_success} of ${m.episodes})`);
    if (baseline && m.model !== "rules" && m.macro_f1 < baseline.macro_f1) reasons.push(`macro-F1 ${m.macro_f1} below the rules baseline ${baseline.macro_f1}`);
    return { model: m.model, releasable: reasons.length === 0, reasons };
  });
}
