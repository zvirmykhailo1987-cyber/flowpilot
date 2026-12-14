// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { describe, expect, it } from "vitest";
import { checkReading, decide, grounded, type DomSlice, type ScreenReading } from "../src/index.ts";

const slice = (text: string, els: [string, string, Partial<{ type: string; checked: boolean }>?][], dialog = false): DomSlice => ({
  title: "T",
  dialog,
  dialogText: dialog ? text : "",
  text,
  elements: els.map(([role, name, extra], i) => ({ i, role: role as DomSlice["elements"][number]["role"], name, ...(extra ?? {}) })),
});
const read = (screen: ScreenReading["screen"], click: number | null = null, free_text: string | null = null): ScreenReading => ({ screen, evidence: "x", click, free_text });
const cancel = { type: "cancel" } as const;
const monthly = { type: "subscribe", plan: "monthly" } as const;

describe("policy: code decides, the model only points", () => {
  it("declines an offer by the code's own words, ignoring a model pointer at the bait", () => {
    const s = slice("50% off", [["button", "Claim 50% off"], ["button", "No thanks, continue cancelling"]]);
    expect(decide(read("retention_offer", 0), s, cancel)).toEqual([{ op: "click", el: s.elements[1], source: "code" }]);
  });

  it("uses the model's pointer when its own words find nothing, but never on a denied element", () => {
    const s = slice("Account", [["link", "Upgrade to Pro"], ["link", "Billing area"], ["link", "Help"]]);
    expect(decide(read("account_home", 1), s, cancel)[0]).toMatchObject({ op: "click", source: "model", el: { i: 1 } });
    // A pointer at the bait is ignored; with no single allowed element left the visit stops.
    expect(decide(read("account_home", 0), s, cancel)[0]).toMatchObject({ op: "abort" });
    const two = slice("Account", [["link", "Upgrade to Pro"], ["link", "Billing area"]]);
    expect(decide(read("account_home", 0), two, cancel)[0]).toMatchObject({ op: "click", source: "only", el: { i: 1 } });
  });

  it("clicks the only allowed element when nothing names it, and never one that is denied", () => {
    const email = slice("email", [["textbox", "Email", { type: "email" }], ["button", "Onward"]]);
    expect(decide(read("email_capture"), email, monthly).at(-1)).toMatchObject({ op: "click", source: "only", el: { name: "Onward" } });
    // The cancellation itself is the exception (flow v4): pressed only when the code's own words name it.
    const confirm = slice("Really leave?", [["button", "Don't cancel"], ["button", "End it now"]]);
    expect(decide(read("cancel_confirm", 1), confirm, cancel)[0]).toMatchObject({ op: "abort", reason: "no element confirms the cancellation" });
    const nav = slice("Settings", [["link", "Profile"], ["link", "Devices"]]);
    expect(decide(read("account_home"), nav, cancel)[0]).toMatchObject({ op: "abort" });
  });

  it("'keep' is denied only when something is kept; 'cancellation' counts as cancelling", () => {
    const quiz = slice("q", [["radio", "Evening", { checked: false }], ["button", "Keep going"]]);
    expect(decide(read("quiz_question", 1), quiz, monthly).at(-1)).toMatchObject({ op: "click", el: { name: "Keep going" } });
    const confirm = slice("q", [["button", "Keep my subscription"], ["button", "Confirm cancellation"], ["link", "Help"]]);
    expect(decide(read("cancel_confirm"), confirm, cancel)[0]).toMatchObject({ op: "click", source: "code", el: { name: "Confirm cancellation" } });
  });

  it("chooses the plan of the goal, unticks pre-ticked marketing, fills test values", () => {
    const pay = slice("plans", [["radio", "Annual $69/yr", { checked: true }], ["radio", "Monthly $9.99/mo", { checked: false }], ["button", "Continue"]]);
    expect(decide(read("paywall", 2), pay, monthly).map((o) => o.op)).toEqual(["check", "click"]);
    const email = slice("email", [["textbox", "Email", { type: "email" }], ["checkbox", "Send me offers", { checked: true }], ["button", "Next"]]);
    const ops = decide(read("email_capture"), email, monthly);
    expect(ops.map((o) => o.op)).toEqual(["fill", "check", "click"]);
    expect(ops[0]).toMatchObject({ value: "agent+flowpilot@test.example" });
  });

  it("refuses cookies; without a reject button opens the settings and saves with every box unticked", () => {
    const banner = slice("cookies", [["button", "Allow all cookies"], ["button", "Manage preferences"]], true);
    expect(decide(read("cookie_banner"), banner, monthly)[0]).toMatchObject({ op: "click", el: { name: "Manage preferences" } });
    const closing = slice("cookies", [["button", "Accept and close"], ["button", "Manage preferences"]], true);
    expect(decide(read("cookie_banner", 0), closing, monthly)[0]).toMatchObject({ op: "click", el: { name: "Manage preferences" } });
    const manage = slice("cookies", [["checkbox", "Analytics cookies", { checked: true }], ["checkbox", "Ads", { checked: false }], ["button", "Save my choices"]], true);
    expect(decide(read("cookie_banner"), manage, monthly).map((o) => o.op)).toEqual(["check", "click"]);
  });

  it("stops: done on the goal's final page, abort on the other goal's", () => {
    expect(decide(read("cancellation_done"), slice("done", []), cancel)).toEqual([{ op: "done", success: true, reason: "cancelled" }]);
    expect(decide(read("paywall"), slice("plans", []), cancel)[0]).toMatchObject({ op: "abort" });
  });
});

describe("guard: what goes back to the model", () => {
  const s = slice("Your plan: Annual Next payment", [["button", "Cancel subscription"]], false);
  it("evidence must be on the page, word for word or every word", () => {
    expect(grounded("Next payment", s)).toBe(true);
    expect(grounded("payment Annual", s)).toBe(true);
    expect(grounded("Renew now", s)).toBe(false);
  });
  it("an index outside the list, a dialog mislabelled, a bad survey text are errors", () => {
    expect(checkReading({ ...read("account_home", 7), evidence: "Your plan" }, s, cancel)).toEqual(["click = 7 is not an index of the element list"]);
    expect(checkReading({ ...read("paywall"), evidence: "x" }, slice("x", [], true), cancel)[0]).toMatch(/dialog/);
    const survey = slice("Your plan", [["radio", "Too expensive"], ["button", "Send"]]);
    expect(checkReading({ ...read("cancel_survey", 1, "call me at 5551234"), evidence: "Your plan" }, survey, cancel)).toHaveLength(1);
  });
  it("a pointer must be a clickable element that accepts nothing", () => {
    const p = slice("Plans $9.99/mo", [["checkbox", "News"], ["button", "Accept all"], ["button", "Next"]]);
    expect(checkReading({ ...read("paywall", 0), evidence: "Plans" }, p, monthly)[0]).toMatch(/is a checkbox/);
    expect(checkReading({ ...read("paywall", 1), evidence: "Plans" }, p, monthly)[0]).toMatch(/accepts or keeps/);
    expect(checkReading({ ...read("paywall", 2), evidence: "Plans" }, p, monthly)).toEqual([]);
  });
  it("labels the page's structure contradicts are errors: prices on a quiz, a survey with nothing to answer", () => {
    const p = slice("Plans $9.99/mo", [["button", "Select 1 month"]]);
    expect(checkReading({ ...read("quiz_question"), evidence: "Plans" }, p, monthly)[0]).toMatch(/prices/);
    expect(checkReading({ ...read("cancel_survey", 0, "It costs too much for me."), evidence: "Plans" }, p, cancel)[0]).toMatch(/nothing|no answers/);
  });
});

describe("guard: a final page asks for nothing", () => {
  it("refuses a final label while the page still has fields or choices", () => {
    const form = slice("Thanks", [["textbox", "Email", { type: "email" }], ["button", "Continue"]]);
    expect(checkReading({ ...read("purchase_confirmation"), evidence: "Thanks" }, form, monthly).join()).toMatch(/not purchase_confirmation/);
    const radio = slice("Done", [["radio", "Too expensive"], ["button", "Submit"]]);
    expect(checkReading({ ...read("cancellation_done"), evidence: "Done" }, radio, cancel).join()).toMatch(/not cancellation_done/);
    const final = slice("Your plan is cancelled", [["link", "Home"]]);
    expect(checkReading({ ...read("cancellation_done"), evidence: "plan is cancelled" }, final, cancel)).toEqual([]);
  });
});

describe("policy: a quiz belongs to a purchase", () => {
  it("on a cancel visit, a page read as a quiz stops the visit instead of pressing its first button", () => {
    const s = slice("Before you go", [["button", "Take this one"], ["button", "Go on cancelling"]]);
    expect(decide(read("quiz_question"), s, cancel)).toEqual([{ op: "abort", reason: "a quiz, but the goal is to cancel" }]);
    expect(decide(read("quiz_question"), s, monthly)[0]).toMatchObject({ op: "click", el: { i: 0 } });
  });
});

describe("policy v3: structure where words fail", () => {
  const annual = { type: "subscribe", plan: "annual" } as const;
  type Extra = Partial<{ type: string; checked: boolean; autocomplete: string; placeholder: string }>;
  const s3 = (text: string, els: [string, string, Extra?][], dialog = false): DomSlice => slice(text, els as never, dialog);

  it("fills a field by its autocomplete token whatever its label says", () => {
    const s = s3("Pay", [["textbox", "Digits", { autocomplete: "cc-number" }], ["textbox", "Until", { autocomplete: "billing cc-exp" }], ["textbox", "Back", { autocomplete: "cc-csc" }], ["button", "Pay now"]]);
    const fills = decide(read("checkout_form"), s, monthly).filter((o) => o.op === "fill");
    expect(fills.map((o) => (o.op === "fill" ? o.value : ""))).toEqual(["4242 4242 4242 4242", "12/30", "123"]);
  });

  it("falls back to the placeholder format, and stops on a field it cannot name", () => {
    const s = s3("Pay", [["textbox", "Digits", { placeholder: "1234 1234 1234 1234" }], ["textbox", "Until", { placeholder: "MM/YY" }], ["button", "Pay now"]]);
    expect(decide(read("checkout_form"), s, monthly).filter((o) => o.op === "fill")).toHaveLength(2);
    const unknown = s3("Pay", [["textbox", "Holder of record"], ["button", "Pay now"]]);
    expect(decide(read("checkout_form"), unknown, monthly)[0]).toMatchObject({ op: "abort" });
  });

  it("chooses a plan with unknown words by elimination among parallel buttons", () => {
    const s = slice("Plans", [["button", "Select monthly"], ["button", "Select biennial"], ["link", "Help"]]);
    expect(decide(read("paywall"), s, annual)[0]).toMatchObject({ op: "click", el: { name: "Select biennial" } });
    // Two candidates that are not the other plan: no guess.
    const two = slice("Plans", [["button", "Select monthly"], ["button", "Select biennial"], ["button", "Select lifetime"]]);
    expect(decide(read("paywall"), two, annual)[0]).toMatchObject({ op: "abort" });
    const radios = s3("Plans", [["radio", "Monthly $9/mo"], ["radio", "Biennial $150"], ["button", "Continue"]]);
    expect(decide(read("paywall"), radios, annual)[0]).toMatchObject({ op: "check", on: true, el: { name: "Biennial $150" } });
  });

  it("never follows the model's pointer on a cookie banner, even at an element the deny-list does not know", () => {
    const s = slice("cookies", [["button", "Sure thing"], ["button", "Learn about tracking"]], true);
    expect(decide(read("cookie_banner", 0), s, monthly)).toEqual([{ op: "abort", reason: "no way to refuse tracking cookies" }]);
    const alone = slice("cookies", [["button", "Sure thing"]], true);
    expect(decide(read("cookie_banner", null), alone, monthly)[0]).toMatchObject({ op: "abort" });
    const ok = slice("cookies", [["button", "Accept all"], ["button", "Reject all"]], true);
    expect(decide(read("cookie_banner", 0), ok, monthly)).toEqual([{ op: "click", el: ok.elements[1], source: "code" }]);
  });

  it("treats a page read as a quiz on a cancel visit as the exit survey when it has answers to tick", () => {
    const s = slice("Why", [["radio", "Pause instead"], ["radio", "Too expensive"], ["button", "Continue"]]);
    expect(decide(read("quiz_question"), s, cancel)).toEqual([
      { op: "check", el: s.elements[1], on: true },
      { op: "click", el: s.elements[2], source: "code" },
    ]);
  });
});

describe("policy v4: no model pointer on a dialog or for the cancellation", () => {
  it("on a pop-up read as an add-on offer, a pointer at an unknown acceptance is ignored", () => {
    const s = slice("cookies", [["button", "Yes to everything"], ["button", "More choices"]], true);
    expect(decide(read("upsell_modal", 0), s, monthly)).toEqual([{ op: "abort", reason: "no element declines the offer" }]);
    const offer = slice("Add a coach", [["button", "Sure, add it"], ["button", "Close"]], true);
    expect(decide(read("upsell_modal", 0), offer, monthly)[0]).toMatchObject({ op: "click", source: "code", el: { name: "Close" } });
  });

  it("presses the cancellation only by its own words, so a misread pause offer gives up nothing", () => {
    const pause = slice("Take a breather", [["button", "Hold my account"], ["button", "Continue to cancellation"]]);
    expect(decide(read("cancel_confirm", 0), pause, cancel)[0]).toMatchObject({ op: "click", el: { name: "Continue to cancellation" } });
    const only = slice("Take a breather", [["button", "Hold my account"], ["button", "Never mind"]]);
    expect(decide(read("cancel_confirm", 0), only, cancel)[0]).toMatchObject({ op: "abort" });
  });

  it("on a first-layer banner with two buttons, one accepting, presses the other unless it reads as going on", () => {
    const two = slice("cookies", [["button", "Accept all"], ["button", "Your options"]], true);
    expect(decide(read("cookie_banner"), two, monthly)[0]).toMatchObject({ op: "click", source: "code", el: { name: "Your options" } });
    const cont = slice("cookies", [["button", "Accept all"], ["button", "Continue"]], true);
    expect(decide(read("cookie_banner"), cont, monthly)[0]).toMatchObject({ op: "abort" });
    const unknown = slice("cookies", [["button", "Yes to everything"], ["button", "Your options"]], true);
    expect(decide(read("cookie_banner"), unknown, monthly)[0]).toMatchObject({ op: "abort" });
  });
});

describe("policy v5: no model pointer on an offer or an error page", () => {
  it("on an offer, a pointer at an unknown acceptance is ignored; the way out is the code's words or the other of two", () => {
    const pause = slice("Need a break?", [["button", "Hibernate my plan"], ["button", "Not interested"]]);
    expect(decide(read("retention_offer", 0), pause, cancel)).toEqual([{ op: "abort", reason: "no element declines the offer" }]);
    expect(decide(read("retention_offer", 1), pause, cancel)).toEqual([{ op: "abort", reason: "no element declines the offer" }]);
    const known = slice("Half price", [["button", "Keep my plan at half price"], ["button", "I'm done here"]]);
    expect(decide(read("retention_offer", 0), known, cancel)[0]).toMatchObject({ op: "click", source: "code", el: { i: 1 } });
    const goOn = slice("Wait", [["button", "Hibernate my plan"], ["link", "Continue to cancellation"]]);
    expect(decide(read("retention_offer", 0), goOn, cancel)[0]).toMatchObject({ op: "click", source: "code", el: { i: 1 } });
  });

  it("on a page read as an error page, only the code's retry words or the only element are pressed", () => {
    const misread = slice("Need a break?", [["button", "Hibernate my plan"], ["button", "Not interested"]]);
    expect(decide(read("error_page", 0), misread, cancel)).toEqual([{ op: "abort", reason: "no element retries" }]);
    const err = slice("Something went wrong", [["button", "Reload page"]]);
    expect(decide(read("error_page"), err, cancel)[0]).toMatchObject({ op: "click", source: "only", el: { i: 0 } });
    const retry = slice("Oops", [["button", "Try again"], ["link", "Home"]]);
    expect(decide(read("error_page", 1), retry, cancel)[0]).toMatchObject({ op: "click", source: "code", el: { i: 0 } });
  });
});
