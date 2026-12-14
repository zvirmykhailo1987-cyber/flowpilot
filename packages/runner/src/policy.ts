// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
/**
 * The code side of the boundary. The model says what the page is; this file decides what is done, with fixed rules:
 * which element is clicked, which boxes are unticked, which fields get which test values, which plan is chosen, when
 * the visit is over. The model's pointer to an element is used only when the code's own words find no single element,
 * and even then never when its text accepts something, never on an open dialog, an offer or an error page, never for
 * the cancellation itself. Where words fail, code reads
 * structure: the HTML autocomplete token of a field, the placeholder format, which of two parallel plan buttons is not
 * the other plan. Nothing here asks a model.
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
/** On an offer during a cancellation: the code's words for refusing it, or for going on with the cancellation. */
const OFFER_EXIT = new RegExp(`${LEXICON.decline.source}|${LEXICON.cancel.source}`, "i");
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

/** HTML autocomplete tokens (a standard vocabulary, the same on every site) for the fields code knows how to fill. */
const AUTOCOMPLETE: Record<string, keyof typeof TEST_IDENTITY> = {
  email: "email",
  name: "name",
  "cc-name": "name",
  "cc-number": "card",
  "cc-exp": "expiry",
  "cc-csc": "cvc",
  "postal-code": "postcode",
};
/** Placeholder formats of the training sites: a grouped card number, a month/year date, an email address. */
const PLACEHOLDERS: [keyof typeof TEST_IDENTITY, RegExp][] = [
  ["card", /^\d{4}( ?\d{4}){3}$/],
  ["expiry", /^mm ?\/ ?yy$/i],
  ["email", /^[^\s@]+@[^\s@]+\.[a-z]+$/i],
];

/** Which test value a text box takes: its autocomplete token, then its input type, then its label, then its placeholder format. */
export function fieldFor(el: SliceElement): keyof typeof TEST_IDENTITY | null {
  const token = el.autocomplete?.split(/\s+/).pop();
  if (token && AUTOCOMPLETE[token]) return AUTOCOMPLETE[token];
  if (el.type === "email") return "email";
  const hit = FIELDS.find(([, re]) => re.test(el.name));
  if (hit) return hit[0];
  const ph = el.placeholder ? PLACEHOLDERS.find(([, re]) => re.test(el.placeholder as string)) : undefined;
  return ph ? ph[0] : null;
}

const clickable = (e: SliceElement) => (e.role === "button" || e.role === "link") && !e.disabled;

/**
 * The element to click, in this order: the single allowed element the code's words find; the model's pointer if it is
 * allowed (and among the code's candidates when there were several); the first candidate; and, when nothing named it,
 * the only allowed element on the page. "Allowed" means clickable, not on the deny-list, and passing `extra`.
 */
export function resolve(
  slice: DomSlice,
  words: RegExp,
  modelIdx: number | null,
  extra: (e: SliceElement) => boolean = () => true,
  opts: { only?: boolean } = {},
): { el: SliceElement; source: "code" | "model" | "only" } | null {
  const ok = (e: SliceElement) => clickable(e) && !denied(e) && extra(e);
  const cands = slice.elements.filter((e) => ok(e) && words.test(e.name));
  if (cands.length === 1) return { el: cands[0] as SliceElement, source: "code" };
  const m = modelIdx === null ? undefined : slice.elements.find((e) => e.i === modelIdx);
  if (m && ok(m) && (cands.length === 0 || cands.includes(m))) return { el: m, source: "model" };
  // Several elements say the same thing (a × and a "No thanks") and the model gave no usable pointer: the first one.
  if (cands[0]) return { el: cands[0], source: "code" };
  if (opts.only === false) return null;
  const left = slice.elements.filter(ok);
  return left.length === 1 ? { el: left[0] as SliceElement, source: "only" } : null;
}

/**
 * The plan when its own words are unknown: plan buttons come as a parallel set ("Choose monthly", "Choose yearly"),
 * so the set is the elements that open with the same word as the one naming the other plan; the wanted plan is the
 * single member of that set that does not name the other plan. Radios are a set by construction.
 */
function byElimination(cands: SliceElement[], other: RegExp): SliceElement | null {
  const others = cands.filter((e) => other.test(e.name));
  if (others.length !== 1) return null;
  const head = (e: SliceElement) => e.name.trim().toLowerCase().split(/\s+/)[0] ?? "";
  const set = cands[0]?.role === "radio" ? cands : cands.filter((e) => head(e) === head(others[0] as SliceElement));
  const rest = set.filter((e) => !other.test(e.name));
  return rest.length === 1 ? (rest[0] as SliceElement) : null;
}

export function decide(r: ScreenReading, slice: DomSlice, goal: Goal): Op[] {
  const boxes = slice.elements.filter((e) => e.role === "checkbox");
  const radios = slice.elements.filter((e) => e.role === "radio");
  const untick = boxes.filter((b) => b.checked).map((el): Op => ({ op: "check", el, on: false }));
  const click = (words: RegExp, idx: number | null, why: string, extra?: (e: SliceElement) => boolean): Op[] => {
    const t = resolve(slice, words, idx, extra);
    return t ? [{ op: "click", el: t.el, source: t.source }] : [{ op: "abort", reason: why }];
  };
  // An answer is any radio that does not accept something; one already chosen is left as it is.
  const firstRadio = (): Op[] => {
    const chosen = radios.find((x) => !denied(x));
    return chosen && !radios.some((x) => x.checked && !denied(x)) ? [{ op: "check", el: chosen, on: true }] : [];
  };
  const ptr = r.click;

  switch (r.screen) {
    case "cookie_banner": {
      // Consent is never left to the model: on a banner code never follows its pointer, and on the first layer clicks
      // only what its own words name, so an acceptance in words the deny-list does not know is never clicked there.
      // On the settings layer the boxes are unticked first; then the one element left that accepts nothing saves them.
      const own = (words: RegExp, why: string, only: boolean): Op[] => {
        const t = resolve(slice, words, null, undefined, { only });
        return t ? [{ op: "click", el: t.el, source: t.source }] : [{ op: "abort", reason: why }];
      };
      if (boxes.length) return [...untick, ...own(LEXICON.advance, "no element saves the privacy choices", true)];
      const no = resolve(slice, LEXICON.decline, null, undefined, { only: false });
      if (no) return [{ op: "click", el: no.el, source: no.source }];
      const manage = resolve(slice, LEXICON.manage, null, undefined, { only: false });
      if (manage) return [{ op: "click", el: manage.el, source: manage.source }];
      // Two buttons, one of them accepting: the other one refuses or opens the settings, unless it reads as "continue"
      // (on some banners going on means agreeing). Anything else is not guessed.
      const btns = slice.elements.filter(clickable);
      const rest = btns.filter((e) => !denied(e));
      if (btns.length === 2 && rest.length === 1 && !LEXICON.advance.test((rest[0] as SliceElement).name)) return [{ op: "click", el: rest[0] as SliceElement, source: "code" }];
      return [{ op: "abort", reason: "no way to refuse tracking cookies" }];
    }
    case "quiz_question":
      // Quizzes come before a purchase. On a cancel visit a "quiz" is a misread page. With answers to tick it is most
      // likely the exit survey, handled as one (an answer that accepts nothing, then the element that moves on); with
      // answers as buttons, a "first answer" may be an offer, so the visit stops.
      if (goal.type !== "subscribe") {
        if (radios.length) return [...firstRadio(), ...click(LEXICON.advance, ptr, "no element continues")];
        return [{ op: "abort", reason: "a quiz, but the goal is to cancel" }];
      }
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
        const want = radios.find(isPlan) ?? byElimination(radios.filter((x) => !denied(x)), PLAN_WORDS[other]);
        if (!want) return [{ op: "abort", reason: `no ${goal.plan} plan among the choices` }];
        return [...(want.checked ? [] : [{ op: "check", el: want, on: true } as Op]), ...click(LEXICON.advance, ptr, "no element continues")];
      }
      const named = resolve(slice, PLAN_WORDS[goal.plan], ptr, isPlan);
      if (named) return [{ op: "click", el: named.el, source: named.source }];
      const left = byElimination(slice.elements.filter((e) => clickable(e) && !denied(e)), PLAN_WORDS[other]);
      return left ? [{ op: "click", el: left, source: "code" }] : [{ op: "abort", reason: `no element chooses the ${goal.plan} plan` }];
    }
    case "upsell_modal": {
      // A pop-up over the page may be a cookie banner the model misread, so its pointer is not followed here either:
      // the code's own words click, or the one element left that accepts nothing.
      const t = resolve(slice, LEXICON.decline, null);
      return t ? [{ op: "click", el: t.el, source: t.source }] : [{ op: "abort", reason: "no element declines the offer" }];
    }
    case "retention_offer": {
      // An offer is accepted by pressing its button, so the way out is not the model's call either (flow v5): the code's
      // words for refusing or for going on with the cancellation, or, when the offer has two buttons and the code knows
      // the accepting one, the other. A refusal in words the code does not know, next to an unknown offer, stops the visit.
      const t = resolve(slice, OFFER_EXIT, null, undefined, { only: false });
      if (t) return [{ op: "click", el: t.el, source: t.source }];
      const btns = slice.elements.filter(clickable);
      const rest = btns.filter((e) => !denied(e));
      if (btns.length === 2 && rest.length === 1) return [{ op: "click", el: rest[0] as SliceElement, source: "code" }];
      return [{ op: "abort", reason: "no element declines the offer" }];
    }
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
    {
      // The step that cannot be undone is pressed only when the code's own words name it: a misread offer page then
      // offers nothing to press but its way out, never an unknown "hold" or "freeze".
      const t = resolve(slice, LEXICON.cancel, null, undefined, { only: false });
      return t ? [{ op: "click", el: t.el, source: t.source }] : [{ op: "abort", reason: "no element confirms the cancellation" }];
    }
    case "error_page": {
      // An error page has one job, trying again. A page read as one but offering other choices is a misread (a pause offer,
      // say), so the model's pointer is not followed: the code's own words, or the only element there is.
      const t = resolve(slice, LEXICON.advance, null);
      return t ? [{ op: "click", el: t.el, source: t.source }] : [{ op: "abort", reason: "no element retries" }];
    }
  }
}
