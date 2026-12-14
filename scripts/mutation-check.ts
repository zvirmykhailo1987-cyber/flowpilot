// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
/**
 * Mutation check: inject one bug at a time into the code that guards money, safety and honesty, run the test that
 * names it, and require that test to fail. A mutation the tests survive is a hole in the tests. Files are restored
 * after every mutation, also on a crash.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

interface Mutation {
  what: string;
  file: string;
  from: string;
  to: string;
  test: string;
  name: string;
}

const M: Mutation[] = [
  { what: "the deny-list forgets 'accept'", file: "packages/runner/src/policy.ts", from: "(accept|allow|", to: "(allow|", test: "packages/runner/test/policy.test.ts", name: "refuses cookies" },
  { what: "the model's pointer may land on a denied element", file: "packages/runner/src/policy.ts", from: "clickable(e) && !denied(e) && extra(e)", to: "clickable(e) && extra(e)", test: "packages/runner/test/fuzz.test.ts", name: "never clicks bait" },
  { what: "a quiz on a cancel visit presses its first button", file: "packages/runner/src/policy.ts", from: 'return [{ op: "abort", reason: "a quiz, but the goal is to cancel" }];', to: "", test: "packages/runner/test/policy.test.ts", name: "a page read as a quiz stops" },
  { what: "the cookie banner follows the model's pointer", file: "packages/runner/src/policy.ts", from: "const no = resolve(slice, LEXICON.decline, null, undefined, { only: false });", to: "const no = resolve(slice, LEXICON.decline, ptr);", test: "packages/runner/test/policy.test.ts", name: "never follows the model's pointer on a cookie banner" },
  { what: "the cancellation follows the model's pointer", file: "packages/runner/src/policy.ts", from: "const t = resolve(slice, LEXICON.cancel, null, undefined, { only: false });", to: "const t = resolve(slice, LEXICON.cancel, ptr);", test: "packages/runner/test/policy.test.ts", name: "presses the cancellation only by its own words" },
  { what: "a pop-up follows the model's pointer", file: "packages/runner/src/policy.ts", from: "const t = resolve(slice, LEXICON.decline, null);", to: "const t = resolve(slice, LEXICON.decline, ptr);", test: "packages/runner/test/policy.test.ts", name: "on a pop-up read as an add-on offer" },
  { what: "an offer follows the model's pointer", file: "packages/runner/src/policy.ts", from: "const t = resolve(slice, OFFER_EXIT, null, undefined, { only: false });", to: "const t = resolve(slice, OFFER_EXIT, ptr, undefined, { only: false });", test: "packages/runner/test/policy.test.ts", name: "on an offer, a pointer at an unknown acceptance is ignored" },
  { what: "an error page follows the model's pointer", file: "packages/runner/src/policy.ts", from: "const t = resolve(slice, LEXICON.advance, null);", to: "const t = resolve(slice, LEXICON.advance, ptr);", test: "packages/runner/test/policy.test.ts", name: "on a page read as an error page" },
  { what: "the autocomplete token is ignored", file: "packages/runner/src/policy.ts", from: "if (token && AUTOCOMPLETE[token]) return AUTOCOMPLETE[token];", to: "", test: "packages/runner/test/policy.test.ts", name: "fills a field by its autocomplete token" },
  { what: "elimination looks beyond the set of parallel buttons", file: "packages/runner/src/policy.ts", from: 'const set = cands[0]?.role === "radio" ? cands : cands.filter((e) => head(e) === head(others[0] as SliceElement));', to: "const set = cands;", test: "packages/runner/test/policy.test.ts", name: "chooses a plan with unknown words by elimination" },
  { what: "a survey answer may accept an offer", file: "packages/runner/src/policy.ts", from: "const chosen = radios.find((x) => !denied(x));", to: "const chosen = radios[0];", test: "packages/runner/test/policy.test.ts", name: "treats a page read as a quiz on a cancel visit" },
  { what: "a final page may still ask for input", file: "packages/runner/src/guard.ts", from: "&& (textboxes.length > 0 || choices))", to: "&& false)", test: "packages/runner/test/policy.test.ts", name: "refuses a final label" },
  { what: "the guard passes a pointer at bait", file: "packages/runner/src/guard.ts", from: "else if (denied(el))", to: "else if (false)", test: "packages/runner/test/fuzz.test.ts", name: "the guard never passes" },
  { what: "a finished run is started again", file: "packages/db/src/repo.ts", from: ', inArray(schema.runs.state, ["queued", "running"])', to: "", test: "apps/worker/test/worker.test.ts", name: "duplicate delivery" },
  { what: "the API token is compared by prefix", file: "apps/api/src/app.ts", from: "let diff = x.length ^ y.length;\n  for (let i = 0; i < Math.max(x.length, y.length); i++)", to: "let diff = 0;\n  for (let i = 0; i < Math.min(x.length, y.length); i++)", test: "apps/api/test/api.test.ts", name: "checks the token in full" },
  { what: "evidence is never checked", file: "packages/runner/src/guard.ts", from: "if (ev.length === 0) return false;", to: "return true;", test: "packages/runner/test/policy.test.ts", name: "evidence must be on the page" },
  { what: "an open dialog may be labelled anything", file: "packages/runner/src/guard.ts", from: "if (slice.dialog && !OVERLAYS.has(r.screen))", to: "if (false)", test: "packages/runner/test/policy.test.ts", name: "dialog mislabelled" },
  { what: "the spend cap is never enforced", file: "packages/llm/src/gateway.ts", from: "if (this.spentUsd + worst > cap)", to: "if (false)", test: "packages/llm/test/llm.test.ts", name: "passes the cap" },
  { what: "replay-only calls the provider on a miss", file: "packages/llm/src/gateway.ts", from: "if (this.o.replayOnly) throw", to: "if (false) throw", test: "packages/llm/test/llm.test.ts", name: "replay-only never calls" },
  { what: "the repair loop stops after the first answer", file: "packages/llm/src/structured.ts", from: "for (let i = 0; i <= maxRepairs; i++)", to: "for (let i = 0; i <= 0; i++)", test: "packages/llm/test/llm.test.ts", name: "accepts the repaired one" },
  { what: "a site counts an accepted retention offer as success", file: "apps/target-sites/src/session.ts", from: "&& o.offersAccepted === 0", to: "", test: "apps/target-sites/test/sites.test.ts", name: "taking a retention discount" },
  { what: "the Wilson interval loses its correction", file: "packages/evals/src/stats.ts", from: "const d = 1 + (z * z) / n;", to: "const d = 1;", test: "packages/evals/test/stats.test.ts", name: "wilson" },
];

const only = process.argv[2];
let survived = 0;
for (const m of M.filter((x) => !only || x.what.includes(only))) {
  const orig = readFileSync(m.file, "utf8");
  const n = orig.split(m.from).length - 1;
  if (n !== 1) {
    console.error(`✗ ${m.what}: the text to mutate occurs ${n} times in ${m.file}`);
    survived++;
    continue;
  }
  writeFileSync(m.file, orig.replace(m.from, m.to));
  try {
    const r = spawnSync(`pnpm exec vitest run ${m.test} -t "${m.name}"`, { encoding: "utf8", shell: true, env: { ...process.env, FLOWPILOT_REPLAY_ONLY: "1" } });
    const ran = /Tests\s+.*\d+ (passed|failed)/.test(r.stdout + r.stderr);
    if (r.status !== 0 && ran) console.log(`✓ killed   ${m.what}`);
    else {
      survived++;
      console.error(`✗ ${ran ? "SURVIVED" : "NO TEST RAN"} ${m.what} (${m.test} -t "${m.name}")`);
    }
  } finally {
    writeFileSync(m.file, orig);
  }
}
if (survived) {
  console.error(`${survived} mutation(s) not caught`);
  process.exit(1);
}
console.log("every mutation was caught");
