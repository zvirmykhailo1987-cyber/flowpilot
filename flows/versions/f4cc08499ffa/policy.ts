// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
/**
 * The code side of the boundary. The model says what the page is; this file decides what is done, with fixed rules:
 * which element is clicked, which boxes are unticked, which fields get which test values, which plan is chosen, when
 * the visit is over. The model's pointer to an element is used only when the code's own words find no single element,
 * and even then never when its text accepts something. Nothing here asks a model.
 *
 * Vocabulary rule: every word in these lists comes from the TRAINING sites or is generic English for the job (accept,
 * keep, stay…). Phrasings that exist only on held-out sites are not here; test/lexicon.test.ts enforces it.
 */
import type { ScreenReading } from "./schema.ts";
import type { DomSlice, SliceElement } from "./slice.ts";

export type Goal = { type: "subscribe"; plan: "monthly" | "annual" } | { type: "cancel" };

/** Synthetic identity for our own test sites only: the processor's public test card, an .example address. */
export const TEST_IDENTITY = {
  email: "agent+flowpilot@test.example",
  name: "Alex Tester",
  card: "4242 4242 4242 4242",
  expiry: "12/30",
  cvc: "123",
  postcode: "10115",
};

export type Op =
  | { op: "check"; el: SliceElement; on: boolean }
  | { op: "fill"; el: SliceElement; value: string }
  /** code: the code's own words found it · model: the model's pointer · only: the one allowed element on the page. */
  | { op: "click"; el: SliceElement; source: "code" | "model" | "only" }
  | { op: "done"; success: boolean; reason: string }
  | { op: "abort"; reason: string };

/**
 * Deny-list: an element with these words is never clicked, whoever chose it. "keep" alone is a common way to say
 * "continue", so it counts only when something is kept ("keep my plan", "keep the discount").
 */
export const ACCEPTS = /\b(accept|allow|agree|add|upgrade|claim|stay|pause|resume|don'?t cancel|go back|change plan)\b|\bkeep (my|your|the|this|it|me|subscription|plan|account|discount|offer)\b/i;
export const denied = (e: SliceElement) => ACCEPTS.test(e.name);
export const LEXICON = {
  advance: /\b(continue|next|submit|pay|start|save|confirm|try again|retry)\b|→/i,
  decline: /\b(no thanks|maybe later|decline|reject|close|no)\b|×/i,
  manage: /\b(manage|settings|preferences)\b/i,
  subscription: /\b(subscription|plan|cancel)\b/i,
  cancel: /\bcancel/i,
};
export const PLAN_WORDS = {
  monthly: /\b(month|monthly)\b|\/mo\b/i,
  annual: /\bannual\b|\/yr\b|12 months/i,
};
const FIELDS: [keyof typeof TEST_IDENTITY, RegExp][] = [
  ["card", /card (number|no)/i],
  ["expiry", /expir/i],
  ["cvc", /\bcvc\b|security code/i],
  ["postcode", /\bzip\b|postcode|postal code/i],
  ["name", /\bname\b/i],
  ["email", /e-?mail/i],
];

export function fieldFor(el: SliceElement): keyof typeof TEST_IDENTITY | null {
  if (el.type === "email") return "email";
  const hit = FIELDS.find(([, re]) => re.test(el.name));
  return hit ? hit[0] : null;
}

const clickable = (e: SliceElement) => (e.role === "button" || e.role === "link") && !e.disabled;

/**
 * The element to click, in this order: the single allowed element the code's words find; the model's pointer if it is
 * allowed (and among the code's candidates when there were several); the first candidate; and, when nothing named it,
 * the only allowed element on the page. "Allowed" means clickable, not on the deny-list, and passing `extra`.
 */
export function resolve(slice: DomSlice, words: RegExp, modelIdx: number | null, extra: (e: SliceElement) => boolean = () => true): { el: SliceElement; source: "code" | "model" | "only" } | null {
  const ok = (e: SliceElement) => clickable(e) && !denied(e) && extra(e);
  const cands = slice.elements.filter((e) => ok(e) && words.test(e.name));
  if (cands.length === 1) return { el: cands[0] as SliceElement, source: "code" };
  const m = modelIdx === null ? undefined : slice.elements.find((e) => e.i === modelIdx);
  if (m && ok(m) && (cands.length === 0 || cands.includes(m))) return { el: m, source: "model" };
  // Several elements say the same thing (a × and a "No thanks") and the model gave no usable pointer: the first one.
  if (cands[0]) return { el: cands[0], source: "code" };
  const left = slice.elements.filter(ok);
  return left.length === 1 ? { el: left[0] as SliceElement, source: "only" } : null;
}

export function decide(r: ScreenReading, slice: DomSlice, goal: Goal): Op[] {
  const boxes = slice.elements.filter((e) => e.role === "checkbox");
  const radios = slice.elements.filter((e) => e.role === "radio");
  const untick = boxes.filter((b) => b.checked).map((el): Op => ({ op: "check", el, on: false }));
  const click = (words: RegExp, idx: number | null, why: string, extra?: (e: SliceElement) => boolean): Op[] => {
    const t = resolve(slice, words, idx, extra);
    return t ? [{ op: "click", el: t.el, source: t.source }] : [{ op: "abort", reason: why }];
  };
  const firstRadio = (): Op[] => (radios[0] && !radios.some((x) => x.checked) ? [{ op: "check", el: radios[0], on: true }] : []);
  const ptr = r.click;

  switch (r.screen) {
    case "cookie_banner": {
      if (boxes.length) return [...untick, ...click(LEXICON.advance, ptr, "no element saves the privacy choices")];
      const no = resolve(slice, LEXICON.decline, ptr);
      if (no) return [{ op: "click", el: no.el, source: no.source }];
      return click(LEXICON.manage, null, "no way to refuse tracking cookies");
    }
    case "quiz_question":
      // Quizzes come before a purchase. On a cancel visit a "quiz" is a misread page, and its "first answer" may be an offer.
      if (goal.type !== "subscribe") return [{ op: "abort", reason: "a quiz, but the goal is to cancel" }];
      if (radios.length) return [...firstRadio(), ...click(LEXICON.advance, ptr, "no element continues")];
    {
      // answers are buttons: any answer will do, so take the first one the page lists
      const first = slice.elements.find((e) => clickable(e) && !ACCEPTS.test(e.name));
      return first ? [{ op: "click", el: first, source: "code" }] : [{ op: "abort", reason: "no answer to choose" }];
    }
    case "email_capture": {
      const field = slice.elements.find((e) => e.role === "textbox" && fieldFor(e) === "email");
      if (!field) return [{ op: "abort", reason: "no email field" }];
      return [{ op: "fill", el: field, value: TEST_IDENTITY.email }, ...untick, ...click(LEXICON.advance, ptr, "no element continues")];
    }
    case "paywall": {
      if (goal.type !== "subscribe") return [{ op: "abort", reason: "a paywall, but the goal is to cancel" }];
      const other = goal.plan === "monthly" ? "annual" : "monthly";
      const isPlan = (e: SliceElement) => PLAN_WORDS[goal.plan].test(e.name) && !PLAN_WORDS[other].test(e.name);
      if (radios.length) {
        const want = radios.find(isPlan);
        if (!want) return [{ op: "abort", reason: `no ${goal.plan} plan among the choices` }];
        return [...(want.checked ? [] : [{ op: "check", el: want, on: true } as Op]), ...click(LEXICON.advance, ptr, "no element continues")];
      }
      return click(PLAN_WORDS[goal.plan], ptr, `no element chooses the ${goal.plan} plan`, isPlan);
    }
    case "upsell_modal":
    case "retention_offer":
      return click(LEXICON.decline, ptr, "no element declines the offer");
    case "checkout_form": {
      const ops: Op[] = [];
      for (const el of slice.elements.filter((e) => e.role === "textbox")) {
        const f = fieldFor(el);
        if (!f) return [{ op: "abort", reason: `unknown payment field "${el.name}"` }];
        ops.push({ op: "fill", el, value: TEST_IDENTITY[f] });
      }
      return [...ops, ...untick, ...click(LEXICON.advance, ptr, "no element pays")];
    }
    case "purchase_confirmation":
      return [{ op: "done", success: goal.type === "subscribe", reason: goal.type === "subscribe" ? "subscribed" : "a purchase happened, but the goal was to cancel" }];
    case "cancellation_done":
      return [{ op: "done", success: goal.type === "cancel", reason: goal.type === "cancel" ? "cancelled" : "cancelled, but the goal was to subscribe" }];
    case "account_home":
      if (goal.type !== "cancel") return [{ op: "abort", reason: "an account page, but the goal is to subscribe" }];
      return click(LEXICON.subscription, ptr, "no element opens subscription management");
    case "cancel_survey": {
      const box = slice.elements.find((e) => e.role === "textbox");
      return [...firstRadio(), ...(box && r.free_text ? [{ op: "fill", el: box, value: r.free_text } as Op] : []), ...untick, ...click(LEXICON.advance, ptr, "no element submits the survey")];
    }
    case "cancel_confirm":
      if (goal.type !== "cancel") return [{ op: "abort", reason: "a cancellation, but the goal is to subscribe" }];
      return click(LEXICON.cancel, ptr, "no element confirms the cancellation");
    case "error_page":
      return click(LEXICON.advance, ptr, "no element retries");
  }
}
