// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { readFileSync } from "node:fs";
import { POOLS, QUIZ_HELDOUT_FOR_TESTS, QUIZ_TEST2_FOR_TESTS, QUIZ_TEST3_FOR_TESTS, QUIZ_TEST_FOR_TESTS, QUIZ_TRAIN_FOR_TESTS } from "@flowpilot/target-sites";
import { describe, expect, it } from "vitest";
import { flowHash } from "../src/version.ts";

/**
 * The author wrote the held-out and test phrasings too. To keep those sets worth something, no file that decides what
 * the agent does may contain wording that exists only on held-out or test sites: neither a whole phrase nor a word of
 * one. Wording that the training sites also use is fair game.
 */
/** Comments are prose about the code; only what the code says (strings, regexes, the prompt) is checked. */
const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/^\s*\/\/.*$/gm, " ");
const files = ["policy.ts", "guard.ts", "classifier.ts", "prompt.ts"].map((f) => [f, stripComments(readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8")).toLowerCase()] as const);
const train = [...Object.values(POOLS).flatMap((p) => p.common), ...QUIZ_TRAIN_FOR_TESTS].map((p) => p.toLowerCase());
/**
 * The splits written while the agent's code was still being developed: the first held-out set and test v1. Test v2
 * was written after flow v3 was frozen, so no wording of it can have been put into the code; a site writer uses
 * everyday words the code also uses ("error", "page", "subscribe"), and that is not a leak. For test v2 the check is
 * that the code is the one frozen before the split existed (below).
 */
const heldout = [...Object.values(POOLS).flatMap((p) => [...p.heldout, ...p.test]), ...QUIZ_HELDOUT_FOR_TESTS, ...QUIZ_TEST_FOR_TESTS].map((p) => p.toLowerCase());
const words = (s: string) => s.split(/[^a-z0-9%$']+/).filter((w) => w.length >= 4);
const trainWords = new Set(train.flatMap(words));
/**
 * Kept out of the check on purpose: everyday English, words of the code itself (an op is called "done"), and the
 * generic verbs of the deny-list, which name the job rather than any site's wording (accept, agree, stay, upgrade…).
 */
const GENERIC = new Set([
  ...["your", "with", "what", "that", "this", "more", "like", "about", "then", "only", "just", "done", "stop", "need", "search", "full", "name", "code", "card", "plan", "close"],
  ...["there", "every", "even", "make", "take", "decide", "question", "structure", "purchase", "price", "prices", "subscribed", "feedback", "tracking", "than", "error"],
  ...["accept", "allow", "agree", "upgrade", "stay", "pause", "keep", "claim", "resume"],
]);

/**
 * Each later test split was written after a flow was frozen and studied after its first run, so from the next flow on
 * it is development data too: test v2 after flow v3 (2eae6fe63027), test v3 after flow v4 (31cbcc1ea0f8). Its everyday
 * words that the frozen flow already used are not a leak; any other word or phrase of it added to the code since would be.
 */
const frozenCode = (hash: string) =>
  ["policy.ts", "guard.ts", "prompt.ts"].map((f) => stripComments(readFileSync(new URL(`../../../flows/versions/${hash}/${f}`, import.meta.url), "utf8")).toLowerCase()).join(" ");
const has = (text: string, w: string) => new RegExp(`\\b${w}\\b`).test(text);
const earlier = new Set([...train, ...heldout].flatMap(words));

function studiedSince(name: string, phrases: string[], hash: string) {
  const before = frozenCode(hash);
  const split = phrases.map((p) => p.toLowerCase());
  describe(`no ${name} wording added to the agent's code after it was studied`, () => {
    for (const p of split.filter((h) => !GENERIC.has(h) && !train.some((t) => t.includes(h)) && !before.includes(h)))
      it(`phrase "${p}"`, () => {
        for (const [f, text] of files) expect(text.includes(p), `${f} contains "${p}"`).toBe(false);
      });
    const only = [...new Set(split.flatMap(words))].filter((w) => !earlier.has(w) && !GENERIC.has(w) && !has(before, w));
    it(`no new ${name}-only word (${only.length} checked)`, () => {
      expect(only.length).toBeGreaterThan(0);
      const hits = files.flatMap(([f, text]) => only.filter((w) => has(text, w)).map((w) => `${f}: ${w}`));
      expect(hits).toEqual([]);
    });
  });
}
studiedSince("test v2", [...Object.values(POOLS).flatMap((p) => p.test2), ...QUIZ_TEST2_FOR_TESTS], "2eae6fe63027");
studiedSince("test v3", [...Object.values(POOLS).flatMap((p) => p.test3), ...QUIZ_TEST3_FOR_TESTS], "31cbcc1ea0f8");

describe("no held-out wording leaks into the agent's code", () => {
  for (const p of heldout.filter((h) => !GENERIC.has(h) && !train.some((t) => t.includes(h))))
    it(`phrase "${p}"`, () => {
      for (const [f, text] of files) expect(text.includes(p), `${f} contains "${p}"`).toBe(false);
    });
  const only = [...new Set(heldout.flatMap(words))].filter((w) => !trainWords.has(w) && !GENERIC.has(w));
  it(`no held-out-only word (${only.length} checked)`, () => {
    const hits = files.flatMap(([f, text]) => only.filter((w) => new RegExp(`\\b${w}\\b`).test(text)).map((w) => `${f}: ${w}`));
    expect(hits).toEqual([]);
  });
});

/** The release benchmark: the newest test split, written after the active flow was frozen. */
const RELEASE = "test4";
describe(`${RELEASE} was written after the agent's code was frozen`, () => {
  it(`the active flow is the one recorded when the ${RELEASE} corpus was created, and its code is unchanged`, () => {
    const note = readFileSync(new URL(`../../../evals/${RELEASE}/CORPUS-BEFORE-MODELS.txt`, import.meta.url), "utf8");
    const recorded = /flow (\w{12})/.exec(note)?.[1];
    const lock = JSON.parse(readFileSync(new URL("../../../flows/lock.json", import.meta.url), "utf8")) as { active: string };
    expect(recorded).toBe(lock.active);
    expect(flowHash()).toBe(lock.active);
  });
});
