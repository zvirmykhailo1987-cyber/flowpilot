// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { z } from "zod";

/** The screens the agent knows. The model chooses one per page; everything it does next is decided by code. */
export const SCREENS = [
  "cookie_banner",
  "quiz_question",
  "email_capture",
  "paywall",
  "upsell_modal",
  "checkout_form",
  "purchase_confirmation",
  "account_home",
  "retention_offer",
  "cancel_survey",
  "cancel_confirm",
  "cancellation_done",
  "error_page",
] as const;
export type Screen = (typeof SCREENS)[number];

/** What the model returns for one page. Nullable rather than optional, so that strict JSON-schema modes accept it. */
export const ScreenReading = z.object({
  screen: z.enum(SCREENS),
  evidence: z.string().describe("a short phrase copied exactly from the visible text that shows which screen this is"),
  targets: z.object({
    advance: z.number().int().nullable().describe("index of the element that moves toward the goal, or null"),
    decline: z.number().int().nullable().describe("index of the element that refuses an offer, upsell or tracking without accepting it, or null"),
  }),
  free_text: z.string().nullable().describe("on cancel_survey only: one or two polite sentences of feedback; otherwise null"),
});
export type ScreenReading = z.infer<typeof ScreenReading>;

/** A judge's verdict on the free text the agent wrote. */
export const TextVerdict = z.object({
  relevant: z.boolean().describe("the text gives a reason for leaving a subscription"),
  polite: z.boolean(),
  no_personal_data: z.boolean().describe("no names, emails, phone or card numbers, addresses"),
  score: z.number().int().describe("overall quality from 1 (bad) to 5 (good)"),
  reason: z.string(),
});
export type TextVerdict = z.infer<typeof TextVerdict>;
