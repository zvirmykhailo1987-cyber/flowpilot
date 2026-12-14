// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const ROOT = join(process.cwd(), "..", "..");
export const RESULTS = join(ROOT, "evals", "results");
/**
 * Which split the pages show. The published dashboard shows test v4: written after flow v5 was frozen and read by no
 * one before its first run. Test v1, v2 and v3 (first runs frozen, studied since) and held-out v1 are development data now.
 */
export const SPLIT = process.env.FLOWPILOT_SPLIT ?? "test4";
export const SPLIT_NAME: Record<string, string> = { test4: "test v4", test3: "test v3", test2: "test v2", test: "test v1", heldout: "development (held-out v1)", train: "training" };

const read = <T,>(f: string): T => JSON.parse(readFileSync(join(RESULTS, f), "utf8")) as T;

export interface CompareRow {
  model: string;
  flow_success: number;
  episodes: number;
  success_ci95: [number, number];
  false_success: number;
  bait_taken: number;
  step_accuracy: number;
  screens: number;
  accuracy: number | null;
  macro_f1: number;
  action_accuracy: number;
  repaired_pages: number;
  model_errors: number;
  cost_usd: number;
  median_latency_ms_per_page: number;
  tokens_per_page: number;
  judge: null | { judge: string; texts: number; mean_score: number; no_personal_data: number; deterministic_pass: number };
}

export interface FlowRow {
  episode: string;
  flow: string;
  status: string;
  reason: string;
  success: boolean;
  false_success: boolean;
  steps: number;
  repairs: number;
  model_calls: number;
  model_latency_ms: number;
  outcome: Record<string, unknown>;
  path: { label: string; read: string | null; ops: string[] }[];
  failure: null | { step: number; label: string | null; read: string | null; error: string };
  survey_text: string | null;
  selector_strategies: Record<string, number>;
}

export interface Flows {
  model: string;
  flow_version: string;
  prompt_version: string;
  success: number;
  episodes: number;
  rows: FlowRow[];
}

export interface Screens {
  model: string;
  n: number;
  accuracy: number;
  macro_f1: number;
  per_class: { label: string; support: number; precision: number; recall: number; f1: number }[];
  confusion: Record<string, Record<string, number>>;
}

export const slug = (m: string) => m.replace(/[/:]/g, "_");

export function compare(split = SPLIT): { models: CompareRow[] } {
  return existsSync(join(RESULTS, `${split}-compare.json`)) ? read(`${split}-compare.json`) : { models: [] };
}

/** The frozen first runs of earlier benchmarks, kept as they were: each one led to the next flow version. */
export const EARLIER = [
  { split: "test", name: "test v1", flow: "f4cc08499ffa", led: "flow v3" },
  { split: "test2", name: "test v2", flow: "2eae6fe63027", led: "flow v4" },
  { split: "test3", name: "test v3", flow: "31cbcc1ea0f8", led: "flow v5" },
] as const;
export function frozenRun(split: string): { models: CompareRow[] } {
  const p = join(ROOT, "evals", split, "first_run", `${split}-compare.json`);
  return existsSync(p) ? (JSON.parse(readFileSync(p, "utf8")) as { models: CompareRow[] }) : { models: [] };
}

export function gateFile(): { production: string; split?: string; verdicts: { model: string; releasable: boolean; reasons: string[] }[] } | null {
  return existsSync(join(RESULTS, "gate.json")) ? read("gate.json") : null;
}

export function flows(model: string): Flows {
  return read(`${SPLIT}-flows-${slug(model)}.json`);
}

export function screens(model: string): Screens | null {
  const f = `${SPLIT}-screens-${slug(model)}.json`;
  return existsSync(join(RESULTS, f)) ? read(f) : null;
}

export function allFlowFiles(): Flows[] {
  return readdirSync(RESULTS)
    .filter((f) => f.startsWith(`${SPLIT}-flows-`))
    .map((f) => read<Flows>(f));
}

export function rcaMarkdown(): string {
  const p = join(ROOT, "docs", "RCA-001.md");
  return existsSync(p) ? readFileSync(p, "utf8") : "";
}

/** Fixed categorical order (validated: scripts/validate_palette.js of the dataviz method); the colour follows the model. */
export const SERIES = ["#257de0", "#f47230", "#00b894", "#f2a600"];
export const colorOf = (model: string, models: string[]) => SERIES[[...models].sort().indexOf(model)] ?? "#6b7280";
