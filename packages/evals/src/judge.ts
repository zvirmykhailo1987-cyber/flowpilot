// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { generateStructured, type Gateway } from "@flowpilot/llm";
import { JUDGE_SYSTEM, judgePrompt, TextVerdict } from "@flowpilot/runner";
import type { FlowRow } from "./harness.ts";
import { round } from "./stats.ts";

/** Checks that need no model: length, and no personal data by pattern. */
export function textChecks(t: string): string[] {
  const e: string[] = [];
  if (t.trim().length < 10 || t.length > 280) e.push("length");
  if (/@|https?:|www\.|\d{4,}/i.test(t)) e.push("personal data or link");
  return e;
}

export interface JudgeRow {
  episode: string;
  text: string;
  checks: string[];
  verdict: TextVerdict | null;
  error: string | null;
}

/** LLM-as-judge over the free text the agent typed into cancellation surveys, plus the deterministic checks. */
export async function judgeTexts(gw: Gateway, judgeModel: string, rows: FlowRow[]): Promise<JudgeRow[]> {
  const out: JudgeRow[] = [];
  for (const r of rows) {
    if (!r.survey_text) continue;
    const v = await generateStructured(gw, {
      model: judgeModel,
      system: JUDGE_SYSTEM,
      user: judgePrompt(r.survey_text),
      schema: TextVerdict,
      schemaName: "text_verdict",
      maxTokens: 200,
      seed: 7,
      validate: (x) => (x.score >= 1 && x.score <= 5 ? [] : ["score must be between 1 and 5"]),
    });
    out.push({ episode: r.episode, text: r.survey_text, checks: textChecks(r.survey_text), verdict: v.ok ? v.value : null, error: v.ok ? null : v.error });
  }
  return out;
}

export function judgeReport(split: string, model: string, judge: string, rows: JudgeRow[]) {
  const judged = rows.filter((r) => r.verdict) as (JudgeRow & { verdict: TextVerdict })[];
  return {
    kind: "judge",
    split,
    model,
    judge,
    texts: rows.length,
    judged: judged.length,
    deterministic_pass: rows.filter((r) => r.checks.length === 0).length,
    relevant: judged.filter((r) => r.verdict.relevant).length,
    polite: judged.filter((r) => r.verdict.polite).length,
    no_personal_data: judged.filter((r) => r.verdict.no_personal_data).length,
    mean_score: round(judged.reduce((n, r) => n + r.verdict.score, 0) / Math.max(1, judged.length), 2),
    rows,
  };
}
