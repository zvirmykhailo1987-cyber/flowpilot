// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { generateStructured, type Attempt, type Gateway, type Usage } from "@flowpilot/llm";
import { checkReading } from "./guard.ts";
import type { Goal } from "./policy.ts";
import { SYSTEM, userPrompt } from "./prompt.ts";
import { ScreenReading, type Screen } from "./schema.ts";
import type { DomSlice } from "./slice.ts";

export interface Classification {
  ok: boolean;
  reading?: ScreenReading;
  error?: string;
  attempts: Attempt[];
  usage: Usage[];
  /** Answers rejected by Zod or by the guard before one was accepted. */
  repairs: number;
}

export interface Classifier {
  readonly name: string;
  classify(slice: DomSlice, goal: Goal): Promise<Classification>;
}

export class LlmClassifier implements Classifier {
  constructor(
    private readonly gw: Gateway,
    readonly model: string,
    private readonly opts: { maxRepairs?: number; mode?: "json_schema" | "tools" } = {},
  ) {}

  get name(): string {
    return this.model;
  }

  async classify(slice: DomSlice, goal: Goal): Promise<Classification> {
    const out = await generateStructured(this.gw, {
      model: this.model,
      system: SYSTEM,
      user: userPrompt(slice, goal),
      schema: ScreenReading,
      schemaName: "screen_reading",
      maxTokens: 300,
      seed: 7,
      maxRepairs: this.opts.maxRepairs ?? 2,
      ...(this.opts.mode ? { mode: this.opts.mode } : {}),
      validate: (r) => checkReading(r, slice, goal),
    });
    const repairs = out.attempts.filter((a) => a.errors.length).length;
    return out.ok ? { ok: true, reading: out.value, attempts: out.attempts, usage: out.usage, repairs } : { ok: false, error: out.error, attempts: out.attempts, usage: out.usage, repairs };
  }
}

/**
 * The careful baseline: keyword rules over the same slice, no model, written from the TRAINING sites' wording only.
 * It labels the page; the same code (policy.ts) then acts, so the comparison with a model is about reading pages.
 */
export class RulesClassifier implements Classifier {
  readonly name = "rules-baseline";

  async classify(slice: DomSlice, _goal: Goal): Promise<Classification> {
    const t = slice.text.toLowerCase();
    const d = slice.dialogText.toLowerCase();
    const has = (re: RegExp) => re.test(t);
    const field = (re: RegExp) => slice.elements.some((e) => e.role === "textbox" && re.test(e.name));
    let screen: Screen;
    if (slice.dialog && /cookie|privacy/.test(d)) screen = "cookie_banner";
    else if (slice.dialog) screen = "upsell_modal";
    else if (has(/something went wrong|didn't work|error code/)) screen = "error_page";
    else if (field(/card|cvc|expir/i)) screen = "checkout_form";
    else if (slice.elements.some((e) => e.type === "email")) screen = "email_capture";
    else if (has(/has been cancelled|cancellation confirmed/)) screen = "cancellation_done";
    else if (has(/all set|welcome to premium/)) screen = "purchase_confirmation";
    else if (has(/why are you leaving|help us improve/)) screen = "cancel_survey";
    else if (has(/are you sure|confirm cancellation/)) screen = "cancel_confirm";
    else if (has(/% off|pause|before you go|hate to see you/)) screen = "retention_offer";
    else if (has(/\$\d+(\.\d+)?\/(mo|yr)/)) screen = "paywall";
    else if (has(/signed in as|your plan|next payment/)) screen = "account_home";
    else screen = "quiz_question";
    const reading: ScreenReading = {
      screen,
      evidence: slice.text.split(" ").slice(0, 4).join(" "),
      click: null,
      free_text: screen === "cancel_survey" ? "It costs more than I can spend on it right now." : null,
    };
    return { ok: true, reading, attempts: [], usage: [], repairs: 0 };
  }
}
