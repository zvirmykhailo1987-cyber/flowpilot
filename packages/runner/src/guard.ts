// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
/**
 * Checks on the model's answer that a schema cannot express. Every error goes back to the model in the repair loop.
 * A pointer that is not a clickable, allowed element is sent back too: code would never click it anyway (policy.ts).
 */
import { denied, type Goal } from "./policy.ts";
import type { ScreenReading } from "./schema.ts";
import type { DomSlice } from "./slice.ts";

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .split(/[^a-z0-9'$%.]+/)
    .filter(Boolean);
const OVERLAYS = new Set(["cookie_banner", "upsell_modal"]);

/** Evidence counts when its words stand in the page in order, or, failing that, when every word of it is on the page. */
export function grounded(evidence: string, slice: DomSlice): boolean {
  const ev = words(evidence);
  if (ev.length === 0) return false;
  const page = words(`${slice.title} ${slice.text} ${slice.elements.map((e) => e.name).join(" ")}`);
  if (` ${page.join(" ")} `.includes(` ${ev.join(" ")} `)) return true;
  const set = new Set(page);
  return ev.every((w) => set.has(w));
}

export function checkReading(r: ScreenReading, slice: DomSlice, _goal: Goal): string[] {
  const errors: string[] = [];
  if (!grounded(r.evidence, slice)) errors.push(`evidence "${r.evidence.slice(0, 80)}" is not on the page: copy a few words exactly`);
  if (r.click !== null) {
    const el = slice.elements.find((e) => e.i === r.click);
    if (!el) errors.push(`click = ${r.click} is not an index of the element list`);
    else if (el.role !== "button" && el.role !== "link") errors.push(`click = ${r.click} is a ${el.role}; point at a button or link (code ticks boxes and fills fields itself)`);
    else if (denied(el)) errors.push(`click = ${r.click} ("${el.name.slice(0, 40)}") accepts or keeps something; point at the element that refuses it or moves on`);
  }
  if (slice.dialog && !OVERLAYS.has(r.screen)) errors.push(`a dialog is open, so label the dialog (cookie_banner or upsell_modal), not ${r.screen}`);
  // Structure the label must agree with (field types only, no wording).
  const textboxes = slice.elements.filter((e) => e.role === "textbox");
  const emailField = textboxes.some((e) => e.type === "email");
  if (!slice.dialog && r.screen !== "email_capture" && emailField && textboxes.length === 1) errors.push("the page has one field and it is for an email address: question 4 says email_capture");
  if (r.screen === "email_capture" && !emailField) errors.push("there is no email field, so this is not email_capture");
  if (r.screen === "checkout_form" && textboxes.length < 2) errors.push("there are no card fields, so this is not checkout_form");
  if (OVERLAYS.has(r.screen) && !slice.dialog) errors.push(`no dialog is open, so this is not ${r.screen}`);
  const choices = slice.elements.some((e) => e.role === "radio" || e.role === "checkbox");
  if (r.screen === "cancel_survey" && !choices && textboxes.length === 0) errors.push("there are no answers to choose and no box to write in, so this is not cancel_survey");
  // A final page reports an outcome; it asks for nothing. Fields or choices still to fill mean the visit is not over.
  if ((r.screen === "purchase_confirmation" || r.screen === "cancellation_done") && (textboxes.length > 0 || choices))
    errors.push(`the page has fields or choices left to fill, so it is not ${r.screen}`);
  const prices = /[$€£]\s?\d/.test(`${slice.text} ${slice.elements.map((e) => e.name).join(" ")}`);
  if (r.screen === "quiz_question" && prices && !slice.dialog) errors.push("the page shows prices, so this is not quiz_question: look at questions 7 to 10 again");
  if (r.screen === "cancel_survey") {
    const t = r.free_text ?? "";
    if (t.trim().length < 10 || t.length > 280) errors.push("on cancel_survey free_text must be one short sentence (10 to 280 characters)");
    if (/@|https?:|www\.|\d{4,}/i.test(t)) errors.push("free_text must not contain an email, a link or long numbers");
  }
  return errors;
}
