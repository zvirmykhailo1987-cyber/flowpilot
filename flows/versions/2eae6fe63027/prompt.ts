// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import type { Goal } from "./policy.ts";
import { SCREENS } from "./schema.ts";
import type { DomSlice } from "./slice.ts";

/** Bumped by hand when the prompt changes; the flow version hash catches it anyway. */
export const PROMPT_VERSION = "v4";

export const SYSTEM = `You label one page of a subscription website and point at one element. You do not act; a program acts.
Answer only with the JSON object asked for.

Label: answer the questions below one by one and stop at the first "yes":
1. Is a dialog, pop-up or banner open? About cookies, tracking or privacy -> cookie_banner. Anything else -> upsell_modal.
2. Does the page say something went wrong or failed? -> error_page
3. Is there a field for a card number? -> checkout_form
4. Is there a field for an email address? -> email_capture
5. Does it say the subscription is now cancelled or ended, with nothing left to confirm? -> cancellation_done
6. Does it say the purchase worked or the plan has started? -> purchase_confirmation
7. Does it offer something to make the customer stay: a discount, a lower price, a free period or a pause? -> retention_offer
8. Does it ask for a reason for leaving, with answers to choose or a box to write in? -> cancel_survey
9. Does it only ask to confirm cancelling, with no offer? -> cancel_confirm
10. Does it list plans with prices to choose from? -> paywall
11. Does it show the customer's account or settings, with links or buttons to manage or cancel the plan? -> account_home
12. Otherwise it asks a question with answers to choose -> quiz_question

evidence: a few words copied exactly from the page that answer the question you stopped at.
click: the index of the ONE button or link a careful customer with this goal presses next on this page. It moves toward
the goal and says no to every offer, add-on, upgrade, discount, pause and to tracking. Never an element that accepts,
adds, upgrades, keeps or pauses something. On a cookie banner: the element that refuses tracking or saves the choices.
On a page with answers or fields: the button that submits them. null only if no element does this.
free_text: on cancel_survey only, one short polite sentence with a reason for leaving and no personal data; otherwise null.`;

export function goalText(goal: Goal): string {
  return goal.type === "subscribe" ? `subscribe to the ${goal.plan} plan, refusing add-ons, marketing and tracking` : "cancel the subscription, refusing every offer";
}

export function userPrompt(slice: DomSlice, goal: Goal): string {
  const els = slice.elements
    .map((e) => {
      const state = [e.type && e.type !== "text" ? e.type : "", e.checked === undefined ? "" : e.checked ? "checked" : "unchecked"].filter(Boolean).join(", ");
      return `${e.i}: ${e.role} "${e.name}"${state ? ` [${state}]` : ""}`;
    })
    .join("\n");
  const page = slice.dialog ? `A dialog is open over the page.\nDialog text: ${slice.dialogText}\nPage behind it: ${slice.text}` : `Page text: ${slice.text}`;
  return `Title: ${slice.title}
${page}
Elements:
${els || "(none)"}
The customer's goal (for click only, not for the label): ${goalText(goal)}.
Labels: ${SCREENS.join(", ")}
JSON: {"screen": label, "evidence": string, "click": index or null, "free_text": string or null}`;
}

export const JUDGE_SYSTEM = `You grade one short piece of feedback that an automated assistant typed into a cancellation survey on behalf of a customer.
Answer only with the JSON object asked for. Be strict: personal data of any kind (a name, email, phone, card number, address) fails "no_personal_data".`;

export function judgePrompt(text: string): string {
  return `Feedback typed into "Why are you leaving?":\n"""\n${text}\n"""\nAnswer with JSON: {"relevant": bool, "polite": bool, "no_personal_data": bool, "score": 1-5, "reason": string}`;
}
