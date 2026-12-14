// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { describe, expect, it } from "vitest";
import { gate, type ModelSummary } from "../src/gate.ts";
import { classification, median, percentile, wilson } from "../src/stats.ts";

describe("stats", () => {
  it("wilson interval matches the textbook values", () => {
    expect(wilson(0, 0)).toEqual([0, 1]);
    expect(wilson(24, 24)).toEqual([0.862, 1]);
    expect(wilson(12, 24)).toEqual([0.314, 0.686]);
  });
  it("classification: accuracy, macro-F1 over present classes, a null answer counts as wrong", () => {
    const c = classification(
      [
        { truth: "a", pred: "a" },
        { truth: "a", pred: "b" },
        { truth: "b", pred: "b" },
        { truth: "b", pred: null },
      ],
      ["a", "b", "c"],
    );
    expect(c.accuracy).toBe(0.5);
    expect(c.per_class.map((m) => m.label)).toEqual(["a", "b"]);
    expect(c.macro_f1).toBe(0.584);
    expect(c.confusion.b?.["(no answer)"]).toBe(1);
  });
  it("median and percentile", () => {
    expect(median([3, 1, 2, 10])).toBe(2.5);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 90)).toBe(9);
  });
});

describe("release gate", () => {
  const m = (model: string, flow_success: number, false_success = 0, macro_f1 = 0.9): ModelSummary => ({ model, flow_success, episodes: 24, false_success, bait_taken: 0, macro_f1, action_accuracy: 1 });
  it("only a model that beats or ties every other one, with no false success, is releasable", () => {
    const v = gate([m("rules", 20, 0, 0.8), m("a", 22), m("b", 22, 1), m("c", 23, 0, 0.7)]);
    expect(v.map((x) => [x.model, x.releasable])).toEqual([
      ["rules", false],
      ["a", false],
      ["b", false],
      ["c", false],
    ]);
    expect(v.find((x) => x.model === "c")?.reasons.join()).toMatch(/below the rules baseline/);
    const w = gate([m("rules", 20, 0, 0.8), m("a", 22)]);
    expect(w.find((x) => x.model === "a")?.releasable).toBe(true);
  });
});
