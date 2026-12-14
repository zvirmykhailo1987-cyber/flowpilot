// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir

/** Wilson 95% interval of k successes in n, rounded to 3 decimals. */
export function wilson(k: number, n: number, z = 1.96): [number, number] {
  if (n === 0) return [0, 1];
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [round(Math.max(0, c - h)), round(Math.min(1, c + h))];
}

export const round = (x: number, d = 3) => Math.round(x * 10 ** d) / 10 ** d;

export interface ClassMetrics {
  label: string;
  support: number;
  precision: number;
  recall: number;
  f1: number;
}

/** Accuracy, per-class precision/recall/F1, macro-F1 and the confusion matrix (rows = truth). */
export function classification(pairs: { truth: string; pred: string | null }[], labels: readonly string[]) {
  const confusion: Record<string, Record<string, number>> = {};
  for (const l of labels) confusion[l] = {};
  let correct = 0;
  for (const { truth, pred } of pairs) {
    const p = pred ?? "(no answer)";
    const row = (confusion[truth] ??= {});
    row[p] = (row[p] ?? 0) + 1;
    if (pred === truth) correct++;
  }
  const per: ClassMetrics[] = [];
  for (const l of labels) {
    const tp = pairs.filter((x) => x.truth === l && x.pred === l).length;
    const fp = pairs.filter((x) => x.truth !== l && x.pred === l).length;
    const fn = pairs.filter((x) => x.truth === l && x.pred !== l).length;
    const support = tp + fn;
    if (support === 0 && fp === 0) continue;
    const precision = tp + fp ? tp / (tp + fp) : 0;
    const recall = support ? tp / support : 0;
    const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
    per.push({ label: l, support, precision: round(precision), recall: round(recall), f1: round(f1) });
  }
  const present = per.filter((m) => m.support > 0);
  return {
    n: pairs.length,
    correct,
    accuracy: round(pairs.length ? correct / pairs.length : 0),
    accuracy_ci95: wilson(correct, pairs.length),
    macro_f1: round(present.reduce((s, m) => s + m.f1, 0) / Math.max(1, present.length)),
    per_class: per,
    confusion,
  };
}

export function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
}

export function percentile(xs: number[], p: number): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)] as number;
}
