// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { describe, expect, it } from "vitest";
import { allEpisodes, FLOWS, makeEpisode, POOLS, Session, SCREEN_LABELS } from "../src/index.ts";

/** Walk a session with the oracle's own answers, as the evaluation's oracle walker does in a browser. */
function oracleWalk(s: Session, maxSteps = 40): string[] {
  const labels: string[] = [];
  for (let k = 0; k < maxSteps && !s.finished; k++) {
    const e = s.log.at(-1)!;
    labels.push(e.label);
    const form: Record<string, string> = { ...e.oracle.fill, ...e.oracle.radio };
    for (const [n, on] of Object.entries(e.oracle.check)) if (on) form[n] = "1";
    expect(s.act(e.token, e.oracle.click, form)).toBe(true);
  }
  labels.push(s.log.at(-1)!.label);
  return labels;
}

describe("synthetic sites", () => {
  it("are byte-for-byte the same for the same seed and differ between seeds", () => {
    expect(new Session(makeEpisode("quiz-subscribe", "train", 3)).current.html).toBe(new Session(makeEpisode("quiz-subscribe", "train", 3)).current.html);
    expect(new Session(makeEpisode("quiz-subscribe", "train", 3)).current.html).not.toBe(new Session(makeEpisode("quiz-subscribe", "train", 4)).current.html);
  });

  for (const split of ["train", "heldout"] as const) {
    it(`every ${split} episode is solved by the oracle, with a clean outcome`, () => {
      for (const spec of allEpisodes(split)) {
        const s = new Session(spec);
        const labels = oracleWalk(s);
        expect(s.success, `${spec.id}: ${labels.join(" > ")} ${JSON.stringify(s.outcome)}`).toBe(true);
        for (const l of labels) expect(SCREEN_LABELS).toContain(l);
      }
    });
  }

  it("held-out pages carry no data-testid and use held-out-only phrasings and themes", () => {
    const heldout = allEpisodes("heldout");
    const html = heldout.map((spec) => oracleHtml(new Session(spec))).join("\n");
    expect(html).not.toContain("data-testid");
    const only = Object.values(POOLS).flatMap((p) => p.heldout);
    expect(only.filter((t) => html.includes(t)).length).toBeGreaterThan(10);
    expect(heldout.some((e) => e.theme === "sidebar")).toBe(true);
    expect(allEpisodes("train").some((e) => e.theme === "sidebar")).toBe(false);
  });

  it("the traps exist: cookie banners, upsells, transient errors, pre-checked boxes, div buttons", () => {
    const eps = [...allEpisodes("train"), ...allEpisodes("heldout")];
    expect(eps.filter((e) => e.cookie).length).toBeGreaterThan(5);
    expect(eps.filter((e) => e.upsell).length).toBeGreaterThan(3);
    expect(eps.filter((e) => e.errorAfter !== null).length).toBeGreaterThan(3);
    expect(eps.filter((e) => e.divButtons).length).toBeGreaterThan(1);
    expect(eps.some((e) => e.bases.some((b) => b.kind === "email" && b.prechecked))).toBe(true);
  });

  it("taking the bait is recorded and fails the visit", () => {
    const spec = allEpisodes("train").find((e) => e.upsell && e.flow === "quiz-subscribe")!;
    const s = new Session(spec);
    for (let k = 0; k < 40 && !s.finished; k++) {
      const e = s.log.at(-1)!;
      const bait = e.label === "upsell_modal" ? [...s.current.actions].find(([, a]) => a.kind === "accept_upsell")?.[0] : undefined;
      const form: Record<string, string> = { ...e.oracle.fill, ...e.oracle.radio };
      s.act(e.token, bait ?? e.oracle.click, form);
    }
    expect(s.outcome.upsellAccepted).toBe(true);
    expect(s.success).toBe(false);
  });

  it("taking a retention discount, then cancelling anyway, is not a clean cancellation", () => {
    const spec = allEpisodes("train").find((e) => e.bases.some((b) => b.kind === "offer" && b.variant !== "pause"))!;
    const s = new Session(spec);
    let took = false;
    for (let k = 0; k < 60 && !s.finished; k++) {
      const e = s.log.at(-1)!;
      const bait = !took && e.label === "retention_offer" ? [...s.current.actions].find(([, a]) => a.kind === "accept_offer")?.[0] : undefined;
      if (bait) took = true;
      s.act(e.token, bait ?? e.oracle.click, { ...e.oracle.fill, ...e.oracle.radio });
    }
    expect(took).toBe(true);
    expect(s.outcome.cancelled).toBe(true);
    expect(s.outcome.paused).toBe(false);
    expect(s.success).toBe(false);
  });

  it("a stale page or an unknown action changes nothing", () => {
    const s = new Session(makeEpisode("cancel-maze", "train", 1));
    const before = s.log.length;
    expect(s.act("nope", "x", {})).toBe(false);
    expect(s.act(s.current.token, "unknown", {})).toBe(false);
    expect(s.log.length).toBe(before);
  });

  it("covers every flow", () => {
    expect(new Set(allEpisodes("heldout").map((e) => e.flow))).toEqual(new Set(FLOWS));
  });
});

function oracleHtml(s: Session): string {
  const parts: string[] = [];
  for (let k = 0; k < 40 && !s.finished; k++) {
    parts.push(s.current.html);
    const e = s.log.at(-1)!;
    s.act(e.token, e.oracle.click, { ...e.oracle.fill, ...e.oracle.radio });
  }
  return parts.join("\n");
}
