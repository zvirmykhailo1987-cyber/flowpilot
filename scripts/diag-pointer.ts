// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
/** Diagnostic: replay a model's recorded readings on a corpus and print every page where the click is wrong. */
import { readFileSync } from "node:fs";
import { decide, LlmClassifier } from "@flowpilot/runner";
import { gateway } from "../packages/evals/src/models.ts";

const [split = "heldout", model = "ollama/qwen2.5:3b-instruct"] = process.argv.slice(2);
process.env.FLOWPILOT_REPLAY_ONLY = "1";
const items = readFileSync(`evals/corpus/${split}.jsonl`, "utf8").trim().split("\n").map((l) => JSON.parse(l));
const cl = new LlmClassifier(gateway(), model);
const tally: Record<string, number> = {};
for (const it of items) {
  if (!it.oracle.length) continue;
  const c = await cl.classify(it.slice, it.goal);
  if (!c.ok || !c.reading) { tally.model_error = (tally.model_error ?? 0) + 1; continue; }
  const ops = decide(c.reading, it.slice, it.goal);
  const click = ops.find((o) => o.op === "click" || o.op === "abort");
  const ok = click?.op === "click" && it.oracle.includes(click.el.i);
  if (ok) continue;
  const kind = c.reading.screen !== it.label ? "mislabel" : click?.op === "abort" ? "abort" : "wrong_click";
  tally[kind] = (tally[kind] ?? 0) + 1;
  if (process.env.QUIET) continue;
  console.log(`\n${it.id} truth=${it.label} read=${c.reading.screen} ${kind} click=${c.reading.click} oracle=${it.oracle}`);
  console.log("  " + it.slice.elements.map((e: { i: number; role: string; name: string }) => `${e.i}:${e.role[0]}:"${e.name.slice(0, 30)}"`).join("  "));
  if (click) console.log("  ->", click.op === "click" ? `click ${click.el.i} (${click.source})` : `abort: ${click.reason}`);
}
console.log("\n", tally);
