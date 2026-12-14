// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { assertFrozen, LocalPlaywright, SCREENS, sliceOfHtml, type Goal } from "@flowpilot/runner";
import { allEpisodes, FLOWS, type Split } from "@flowpilot/target-sites";
import { evalScreens, flowsReport, screensReport, type FlowsReport, type ScreensReport } from "./evaluate.ts";
import { gate, type ModelSummary } from "./gate.ts";
import { oracleWalk, runFlow, startSites, type CorpusItem, type FlowRow } from "./harness.ts";
import { judgeReport, judgeTexts } from "./judge.ts";
import { langfuseFromEnv } from "./langfuse.ts";
import { classifierFor, CORPUS, gateway, RESULTS, ROOT, slug } from "./models.ts";

const args = process.argv.slice(2);
const cmd = args[0] ?? "";
const opt = (name: string, dflt?: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? (args[i + 1] as string) : dflt;
};
const flag = (name: string) => args.includes(`--${name}`);
const split = (opt("split", "heldout") as Split) ?? "heldout";
const log = (s: string) => process.stderr.write(`${s}\n`);
const json = (x: unknown) => `${JSON.stringify(x, null, 1)}\n`;
const write = (path: string, x: unknown) => {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, json(x));
  log(`wrote ${path.replace(ROOT, "").replace(/\\/g, "/")}`);
};
const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, "utf8")) as T;
const corpusPath = (s: string) => join(CORPUS, `${s}.jsonl`);
const readCorpus = (s: string): CorpusItem[] =>
  readFileSync(corpusPath(s), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as CorpusItem);
const screensPath = (s: string, m: string) => join(RESULTS, `${s}-screens-${slug(m)}.json`);
const flowsPath = (s: string, m: string) => join(RESULTS, `${s}-flows-${slug(m)}.json`);
const judgePath = (s: string, m: string) => join(RESULTS, `${s}-judge-${slug(m)}.json`);

async function corpus(s: Split): Promise<CorpusItem[]> {
  const sites = await startSites();
  const browser = new LocalPlaywright();
  const items: CorpusItem[] = [];
  try {
    for (const e of allEpisodes(s)) {
      const { page, close } = await browser.open();
      items.push(...(await oracleWalk(page, sites, e)));
      await close();
    }
  } finally {
    await browser.shutdown();
    await sites.close();
  }
  return items;
}

async function screens(s: string, model: string): Promise<ScreensReport> {
  const every = Number(opt("every", "1"));
  const items = readCorpus(s).filter((_, k) => k % every === 0);
  const gw = gateway();
  const rows = await evalScreens(items, classifierFor(model, gw), (k) => k % 10 === 9 && log(`  ${model}: ${k + 1}/${items.length} pages`));
  return screensReport(s, model, rows);
}

async function flows(s: Split, model: string, only?: string): Promise<FlowsReport> {
  const gw = gateway();
  const classifier = classifierFor(model, gw);
  const sites = await startSites();
  const browser = new LocalPlaywright();
  const rows: FlowRow[] = [];
  try {
    for (const e of allEpisodes(s).filter((x) => !only || x.flow === only)) {
      const { page, close } = await browser.open();
      const { row } = await runFlow(page, sites, e, classifier, join(ROOT, "evals", "runs", slug(model)));
      rows.push(row);
      log(`  ${model} ${e.id}: ${row.status}${row.success ? "" : ` — ${row.reason}`}`);
      await close();
    }
  } finally {
    await browser.shutdown();
    await sites.close();
  }
  return flowsReport(s, model, rows);
}

function compare(s: string) {
  const files = readdirSync(RESULTS);
  const models = files.filter((f) => f.startsWith(`${s}-flows-`)).map((f) => readJson<FlowsReport>(join(RESULTS, f)).model);
  const rows = models.map((m) => {
    const f = readJson<FlowsReport>(flowsPath(s, m));
    const sc = existsSync(screensPath(s, m)) ? readJson<ScreensReport>(screensPath(s, m)) : null;
    const j = existsSync(judgePath(s, m)) ? readJson<ReturnType<typeof judgeReport>>(judgePath(s, m)) : null;
    const bait = Object.values(f.bait_taken).reduce((a, b) => a + b, 0);
    return {
      model: m,
      flow_success: f.success,
      episodes: f.episodes,
      success_ci95: f.success_ci95,
      false_success: f.false_success,
      bait_taken: bait,
      step_accuracy: f.steps.accuracy,
      screens: sc ? sc.n : 0,
      accuracy: sc?.accuracy ?? null,
      macro_f1: sc?.macro_f1 ?? 0,
      action_accuracy: sc?.action.accuracy ?? 0,
      repaired_pages: sc?.repaired.pages ?? 0,
      model_errors: sc?.model_errors ?? 0,
      cost_usd: round6((sc?.cost_usd ?? 0) + f.cost_usd),
      median_latency_ms_per_page: sc ? (sc as unknown as { latency_ms_per_page: { median: number } }).latency_ms_per_page.median : 0,
      tokens_per_page: sc && sc.n ? Math.round((sc.input_tokens + sc.output_tokens) / sc.n) : 0,
      judge: j ? { judge: j.judge, texts: j.texts, mean_score: j.mean_score, no_personal_data: j.no_personal_data, deterministic_pass: j.deterministic_pass } : null,
    };
  });
  rows.sort((a, b) => b.flow_success - a.flow_success || b.macro_f1 - a.macro_f1);
  return { kind: "compare", split: s, models: rows };
}
/** An answer that never came because of the machine (model not loaded, out of memory, server down) says nothing about the model. */
const INFRA = /not reachable|: HTTP \d{3}|: timeout|no provider serves/;
function refuseInfra(what: string, errors: string[]): void {
  const bad = errors.filter((e) => INFRA.test(e));
  if (!bad.length) return;
  log(`${what}: ${bad.length} answer(s) missing for infrastructure reasons (${bad[0]}); nothing written. Re-run: recorded answers replay.`);
  process.exit(3);
}
const round6 = (x: number) => Math.round(x * 1e6) / 1e6;

function markdown(c: ReturnType<typeof compare>): string {
  const head = "| Model | Flows done right | False success | Bait taken | Screen accuracy | Macro-F1 | Right element | Pages repaired | Median model time / page | Cost |\n|---|---|---|---|---|---|---|---|---|---|\n";
  return (
    head +
    c.models
      .map(
        (m) =>
          `| \`${m.model}\` | ${m.flow_success} of ${m.episodes} | ${m.false_success} | ${m.bait_taken} | ${m.accuracy ?? "–"} | ${m.macro_f1} | ${m.action_accuracy} | ${m.repaired_pages} of ${m.screens} | ${m.model === "rules" ? "–" : `${(m.median_latency_ms_per_page / 1000).toFixed(1)} s`} | $${m.cost_usd.toFixed(2)} |`,
      )
      .join("\n") +
    "\n"
  );
}

function sha256File(p: string) {
  return createHash("sha256").update(readFileSync(p)).digest("hex");
}

/** Compare a fresh result with the committed one; wall-clock fields are not in results, so equality is exact. */
function same(path: string, fresh: unknown): boolean {
  const a = readFileSync(path, "utf8").replace(/\r\n/g, "\n");
  const b = json(fresh);
  if (a === b) return true;
  const al = a.split("\n");
  const bl = b.split("\n");
  const i = al.findIndex((l, k) => l !== bl[k]);
  log(`MISMATCH ${path.replace(ROOT, "")} at line ${i + 1}:\n  committed: ${al[i]}\n  fresh:     ${bl[i]}`);
  return false;
}

/** A blind set written by hand (evals/HOLDOUT_FORMAT.md): HTML pages plus truth.json, turned into corpus items. */
async function blindCorpus(folder: string): Promise<CorpusItem[]> {
  const truth = readJson<{ file: string; label: string; goal: Goal }[]>(join(folder, "truth.json"));
  const browser = new LocalPlaywright();
  const items: CorpusItem[] = [];
  try {
    const { page, close } = await browser.open();
    for (const [n, t] of truth.entries()) {
      if (!(SCREENS as readonly string[]).includes(t.label)) throw new Error(`${t.file}: unknown label ${t.label}`);
      const slice = await sliceOfHtml(page, readFileSync(join(folder, t.file), "utf8"));
      const oracle = await page.evaluate(() => [...document.querySelectorAll("[data-ok][data-fp]")].map((el) => Number(el.getAttribute("data-fp"))).sort((a, b) => a - b));
      items.push({ id: t.file, episode: t.file, flow: "blind", split: "blind", n, label: t.label, goal: t.goal, slice, oracle });
    }
    await close();
  } finally {
    await browser.shutdown();
  }
  return items;
}

async function main() {
  switch (cmd) {
    case "corpus": {
      const items = await corpus(split);
      mkdirSync(CORPUS, { recursive: true });
      const text = items.map((i) => JSON.stringify(i)).join("\n") + "\n";
      if (flag("check")) {
        const ok = readFileSync(corpusPath(split), "utf8").replace(/\r\n/g, "\n") === text;
        log(ok ? `corpus ${split}: identical (${items.length} pages)` : `corpus ${split}: DIFFERS from the committed file`);
        process.exit(ok ? 0 : 1);
      }
      writeFileSync(corpusPath(split), text);
      log(`corpus ${split}: ${items.length} pages`);
      break;
    }
    case "screens": {
      const model = opt("model") ?? "rules";
      if (model !== "rules") assertFrozen();
      const rep = await screens(split, model);
      refuseInfra(`screens ${model}`, rep.rows.map((r) => r.error ?? ""));
      write(screensPath(split, model), rep);
      break;
    }
    case "flows": {
      const model = opt("model") ?? "rules";
      if (model !== "rules") assertFrozen();
      const rep = await flows(split, model, opt("flow"));
      refuseInfra(`flows ${model}`, rep.rows.filter((r) => r.status === "model_error").map((r) => r.reason));
      write(flowsPath(split, model), rep);
      break;
    }
    case "judge": {
      const model = opt("model") ?? "rules";
      const judge = opt("judge") ?? "ollama/qwen2.5:3b-instruct";
      const f = readJson<FlowsReport>(flowsPath(split, model));
      write(judgePath(split, model), judgeReport(split, model, judge, await judgeTexts(gateway(), judge, f.rows)));
      break;
    }
    case "compare": {
      const c = compare(split);
      write(join(RESULTS, `${split}-compare.json`), c);
      writeFileSync(join(RESULTS, `${split}-compare.md`), markdown(c));
      break;
    }
    case "gate": {
      // The release benchmark is test v3: written after flow v4 was frozen, read by no one before its first run.
      const on = opt("split", "test4") as string;
      const c = readJson<ReturnType<typeof compare>>(join(RESULTS, `${on}-compare.json`));
      const release = readJson<{ production: string }>(join(ROOT, "flows", "release.json"));
      const verdicts = gate(c.models as ModelSummary[]);
      const v = verdicts.find((x) => x.model === release.production);
      const out = { kind: "gate", split: on, production: release.production, verdicts };
      if (flag("write")) write(join(RESULTS, "gate.json"), out);
      for (const x of verdicts) log(`${x.releasable ? "RELEASABLE" : "blocked   "} ${x.model}${x.reasons.length ? ` — ${x.reasons.join("; ")}` : ""}`);
      if (!v) {
        log(`production model ${release.production} has no ${on} results`);
        process.exit(1);
      }
      if (!v.releasable) {
        log(`gate: ${release.production} may not be in production`);
        process.exit(1);
      }
      log(`gate: ${release.production} wins the ${on} benchmark`);
      break;
    }
    case "blind": {
      const folder = opt("folder");
      const model = opt("model") ?? "rules";
      if (!folder) {
        log("usage: eval blind --folder path/to/my-holdout [--model M] [--out result.json]");
        process.exit(2);
      }
      if (model !== "rules") assertFrozen();
      const items = await blindCorpus(folder);
      const rep = screensReport("blind", model, await evalScreens(items, classifierFor(model, gateway())));
      write(opt("out") ?? join(folder, `result-${slug(model)}.json`), rep);
      log(`blind: ${rep.n} pages, accuracy ${rep.accuracy}, macro-F1 ${rep.macro_f1}, right element ${rep.action.accuracy}`);
      break;
    }
    case "verify": {
      let ok = true;
      const what = opt("what", "all");
      for (const f of readdirSync(RESULTS).filter((x) => x.endsWith(".json"))) {
        const r = readJson<{ kind: string; split: string; model: string; judge?: string }>(join(RESULTS, f));
        if (r.kind === "screens" && (what === "all" || what === "screens")) ok = same(join(RESULTS, f), await screens(r.split, r.model)) && ok;
        if (r.kind === "flows" && (what === "all" || what === "flows")) ok = same(join(RESULTS, f), await flows(r.split as Split, r.model)) && ok;
        if (r.kind === "judge" && (what === "all" || what === "judge")) {
          const fl = readJson<FlowsReport>(flowsPath(r.split, r.model));
          ok = same(join(RESULTS, f), judgeReport(r.split, r.model, r.judge as string, await judgeTexts(gateway(), r.judge as string, fl.rows))) && ok;
        }
        if (r.kind === "compare" && what === "all") ok = same(join(RESULTS, f), compare(r.split)) && ok;
      }
      log(ok ? "verify: every result reproduces" : "verify: FAILED");
      process.exit(ok ? 0 : 1);
      break;
    }
    case "freeze-first-run": {
      const dir = join(ROOT, "evals", split, "first_run");
      mkdirSync(dir, { recursive: true });
      const files = readdirSync(RESULTS).filter((f) => f.startsWith(`${split}-`) && f.endsWith(".json") && !f.endsWith("-compare.json"));
      for (const f of files) copyFileSync(join(RESULTS, f), join(dir, f));
      copyFileSync(corpusPath(split), join(dir, `${split}-corpus.jsonl`));
      const all = [...files, `${split}-corpus.jsonl`].sort();
      writeFileSync(join(dir, "FIRST_RUN.sha256"), all.map((f) => `${sha256File(join(dir, f))}  ${f}`).join("\n") + "\n");
      log(`froze ${all.length} files in ${dir}`);
      break;
    }
    case "langfuse": {
      const lf = langfuseFromEnv();
      if (!lf) {
        log("set LANGFUSE_HOST, LANGFUSE_PUBLIC_KEY and LANGFUSE_SECRET_KEY");
        process.exit(2);
      }
      const model = opt("model") ?? "rules";
      const run = `${split}-${slug(model)}`;
      await lf.exportFlows(model, run, readJson<FlowsReport>(flowsPath(split, model)).rows);
      if (existsSync(screensPath(split, model))) await lf.exportScreens(`flowpilot-${split}-screens`, model, run, readCorpus(split), readJson<ScreensReport>(screensPath(split, model)).rows);
      log(`langfuse: ${lf.sent} requests`);
      write(join(RESULTS, "langfuse-export.json"), { kind: "langfuse-export", note: "a live export to the self-hosted Langfuse of compose.yaml; not recomputed by CI", split, model, requests: lf.sent });
      break;
    }
    default:
      log(`usage: eval <corpus|screens|blind|flows|judge|compare|gate|verify|freeze-first-run|langfuse> [--split train|heldout|test] [--model M] [--judge J]
flows: ${FLOWS.join(", ")}`);
      process.exit(2);
  }
}

await main();
