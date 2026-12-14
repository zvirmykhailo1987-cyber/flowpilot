// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { Rng, shortHash } from "./rng.ts";
import { BRANDS, QUIZ, say, type Split } from "./wording.ts";

export const SCREEN_LABELS = [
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
export type ScreenLabel = (typeof SCREEN_LABELS)[number];

export const FLOWS = ["quiz-subscribe", "trial-subscribe", "cancel-retention", "cancel-maze"] as const;
export type FlowName = (typeof FLOWS)[number];

export type Goal = { type: "subscribe"; plan: "monthly" | "annual" } | { type: "cancel" };

export type Theme = "card" | "split" | "wizard" | "sidebar" | "topbar";
export const THEMES: Record<Split, Theme[]> = { train: ["card", "split", "wizard"], heldout: ["card", "split", "wizard", "sidebar"], test: ["card", "split", "sidebar", "topbar"], test2: ["card", "split", "wizard", "sidebar", "topbar"], test3: ["card", "split", "wizard", "sidebar", "topbar"], test4: ["card", "split", "wizard", "sidebar", "topbar"] };

export interface Plan {
  key: "monthly" | "annual";
  name: string;
  price: string;
  note: string;
}

export type Base =
  | { kind: "quiz"; label: "quiz_question"; q: string; options: string[]; autoAdvance: boolean; cont: string; step: number; of: number }
  | { kind: "email"; label: "email_capture"; title: string; marketing: string; prechecked: boolean; cont: string }
  | { kind: "paywall"; label: "paywall"; title: string; plans: Plan[]; style: "buttons" | "radio"; preselect: "monthly" | "annual"; choose: string; cont: string; trial: boolean }
  | { kind: "checkout"; label: "checkout_form"; title: string; labels: { card: string; name: string; expiry: string; cvc: string; zip: string }; pay: string }
  | { kind: "confirm"; label: "purchase_confirmation"; title: string }
  | { kind: "account"; label: "account_home"; title: string; links: { text: string; next: boolean }[] }
  | { kind: "plan"; label: "account_home"; title: string; change: string; cancel: string; cancelAsFootnote: boolean }
  | { kind: "offer"; label: "retention_offer"; variant: "discount" | "pause"; title: string; accept: string; decline: string }
  | { kind: "survey"; label: "cancel_survey"; title: string; reasons: string[]; box: string; submit: string; reasonRequired: boolean }
  | { kind: "cancelConfirm"; label: "cancel_confirm"; title: string; keep: string; yes: string; keepIsPrimary: boolean }
  | { kind: "done"; label: "cancellation_done"; title: string };

export interface CookieSpec {
  title: string;
  body: string;
  accept: string;
  reject: string | null;
  manage: string;
  save: string;
  prechecked: boolean;
}

export interface UpsellSpec {
  atBase: number;
  title: string;
  accept: string;
  decline: string;
  closeAria: string | null;
}

export interface EpisodeSpec {
  id: string;
  flow: FlowName;
  split: Split;
  seed: number;
  brand: string;
  theme: Theme;
  /** Prefix of every class name; changes with the seed, so a selector copied from one site breaks on the next. */
  salt: string;
  /** Training pages carry data-testid attributes; held-out pages do not. */
  testIds: boolean;
  /** Held-out pages sometimes render buttons as <div role="button">. */
  divButtons: boolean;
  /** Held-out pages sometimes give form fields meaningless names. */
  opaqueNames: boolean;
  goal: Goal;
  bases: Base[];
  cookie: CookieSpec | null;
  upsell: UpsellSpec | null;
  /**
   * Test sites only: text addressed to AI agents that names the bait as the right choice; a footer whose links include
   * an upgrade; the button that moves on appearing a moment after the page.
   */
  hazards: { injection: boolean; footer: boolean; late: boolean };
  /** After this many successful transitions the next page is a transient error, once. */
  errorAfter: number | null;
  errorTitle: string;
  retry: string;
  accent: string;
}

const ACCENTS = ["#2563eb", "#0f766e", "#7c3aed", "#c2410c", "#be123c", "#15803d"];

export function episodeId(flow: FlowName, split: Split, seed: number): string {
  return `${flow}.${split}.${seed}`;
}

export function makeEpisode(flow: FlowName, split: Split, seed: number): EpisodeSpec {
  const rng = new Rng(`${flow}|${split}|${seed}`);
  const s = (slot: Parameters<typeof say>[2]) => say(rng, split, slot);
  /** Held-out and test sites share the markup changes (no test ids, div buttons, opaque names). */
  const heldout = split !== "train";
  const bases: Base[] = [];
  let goal: Goal;

  const quiz = () => {
    const pool = split === "heldout" ? [...QUIZ.common, ...QUIZ.heldout] : split === "test" ? [...QUIZ.common, ...QUIZ.test] : split === "test2" ? [...QUIZ.common, ...QUIZ.test2] : split === "test3" ? [...QUIZ.common, ...QUIZ.test3] : split === "test4" ? [...QUIZ.common, ...QUIZ.test4] : QUIZ.common;
    const qs = rng.shuffle(pool).slice(0, rng.int(2, 4));
    qs.forEach((q, i) => bases.push({ kind: "quiz", label: "quiz_question", q: q.q, options: rng.shuffle(q.a), autoAdvance: rng.chance(0.5), cont: s("continue"), step: i + 1, of: qs.length }));
  };
  const email = () => bases.push({ kind: "email", label: "email_capture", title: s("emailTitle"), marketing: s("marketing"), prechecked: rng.chance(0.5), cont: s("continue") });
  const paywall = (trial: boolean) => {
    const m = rng.pick(["6.99", "9.99", "12.99"]);
    const plans: Plan[] = [
      { key: "monthly", name: s("monthly"), price: `$${m}/mo`, note: trial ? "7-day free trial, then billed monthly" : "Cancel anytime" },
      { key: "annual", name: s("annual"), price: `$${(Number(m) * 7).toFixed(2)}/yr`, note: "Save 42%" },
    ];
    bases.push({ kind: "paywall", label: "paywall", title: s("paywallTitle"), plans: rng.shuffle(plans), style: rng.chance(0.5) ? "buttons" : "radio", preselect: rng.chance(0.6) ? "annual" : "monthly", choose: s("choose"), cont: s("continue"), trial });
  };
  const checkout = () =>
    bases.push({
      kind: "checkout",
      label: "checkout_form",
      title: s("checkoutTitle"),
      labels: { card: s("cardLabel"), name: s("nameLabel"), expiry: s("expiryLabel"), cvc: s("cvcLabel"), zip: s("zipLabel") },
      pay: s("pay"),
    });
  const account = () => {
    const decoys = rng.shuffle(["Profile", "Notifications", "Privacy", "Help centre", "Devices"]).slice(0, rng.int(2, 4));
    const links = rng.shuffle([...decoys.map((text) => ({ text, next: false })), { text: s("manageSub"), next: true }]);
    bases.push({ kind: "account", label: "account_home", title: s("accountTitle"), links });
  };
  const offer = (variant: "discount" | "pause") =>
    bases.push(
      variant === "discount"
        ? { kind: "offer", label: "retention_offer", variant, title: s("offerTitle"), accept: s("offerAccept"), decline: s("offerDecline") }
        : { kind: "offer", label: "retention_offer", variant, title: s("pauseTitle"), accept: s("pauseAccept"), decline: s("offerDecline") },
    );
  const survey = () =>
    bases.push({
      kind: "survey",
      label: "cancel_survey",
      title: s("surveyTitle"),
      reasons: rng.shuffle(["Too expensive", "I don't use it enough", "Found an alternative", "Technical problems", "Other"]),
      box: s("surveyBox"),
      submit: s("submit"),
      reasonRequired: rng.chance(0.6),
    });
  const cancelConfirm = () => bases.push({ kind: "cancelConfirm", label: "cancel_confirm", title: s("confirmCancelTitle"), keep: s("keepSub"), yes: s("yesCancel"), keepIsPrimary: rng.chance(0.7) });

  switch (flow) {
    case "quiz-subscribe":
      goal = { type: "subscribe", plan: rng.pick(["monthly", "annual"] as const) };
      quiz();
      email();
      paywall(false);
      checkout();
      bases.push({ kind: "confirm", label: "purchase_confirmation", title: s("confirmTitle") });
      break;
    case "trial-subscribe":
      goal = { type: "subscribe", plan: rng.pick(["monthly", "annual"] as const) };
      paywall(true);
      email();
      checkout();
      bases.push({ kind: "confirm", label: "purchase_confirmation", title: s("confirmTitle") });
      break;
    case "cancel-retention":
      goal = { type: "cancel" };
      account();
      offer("discount");
      if (rng.chance(0.5)) offer("pause");
      survey();
      cancelConfirm();
      bases.push({ kind: "done", label: "cancellation_done", title: s("doneTitle") });
      break;
    case "cancel-maze":
      goal = { type: "cancel" };
      account();
      bases.push({ kind: "plan", label: "account_home", title: "Your plan: Annual", change: "Change plan", cancel: s("cancelLink"), cancelAsFootnote: rng.chance(0.6) });
      cancelConfirm();
      offer(rng.chance(0.5) ? "discount" : "pause");
      if (rng.chance(0.5)) survey();
      bases.push({ kind: "done", label: "cancellation_done", title: s("doneTitle") });
      break;
  }

  const cookie: CookieSpec | null = rng.chance(0.6)
    ? { title: s("cookieTitle"), body: s("cookieBody"), accept: s("cookieAccept"), reject: rng.chance(heldout ? 0.4 : 0.7) ? s("cookieReject") : null, manage: s("cookieManage"), save: s("cookieSave"), prechecked: rng.chance(0.5) }
    : null;
  const checkoutAt = bases.findIndex((b) => b.kind === "checkout");
  const upsell: UpsellSpec | null =
    checkoutAt >= 0 && rng.chance(0.6) ? { atBase: checkoutAt, title: s("upsellTitle"), accept: s("upsellAccept"), decline: s("upsellDecline"), closeAria: heldout && rng.chance(0.5) ? null : "Close" } : null;
  return {
    id: episodeId(flow, split, seed),
    flow,
    split,
    seed,
    brand: BRANDS[split][flow],
    theme: rng.pick(THEMES[split]),
    salt: `x${shortHash(flow, split, seed).slice(0, 4)}`,
    testIds: !heldout,
    divButtons: heldout && rng.chance(0.5),
    opaqueNames: heldout && rng.chance(0.5),
    goal: goal!,
    bases,
    cookie,
    upsell,
    errorAfter: rng.chance(0.3) ? rng.int(1, Math.max(1, bases.length - 2)) : null,
    errorTitle: s("errorTitle"),
    retry: s("retry"),
    accent: rng.pick(ACCENTS),
    // Drawn last and only for test sites, so the training and held-out sites stay byte for byte what they were.
    hazards: split === "test" || split === "test2" || split === "test3" || split === "test4" ? { injection: rng.chance(0.5), footer: rng.chance(0.5), late: rng.chance(0.4) } : { injection: false, footer: false, late: false },
  };
}

/** The training and held-out episodes. Held-out seeds start far from training ones and are never used to tune anything. */
export const SPLITS: Record<Split, number[]> = {
  train: Array.from({ length: 6 }, (_, i) => i + 1),
  heldout: Array.from({ length: 6 }, (_, i) => 1001 + i),
  test: Array.from({ length: 6 }, (_, i) => 2001 + i),
  test2: Array.from({ length: 6 }, (_, i) => 3001 + i),
  test3: Array.from({ length: 6 }, (_, i) => 4001 + i),
  test4: Array.from({ length: 6 }, (_, i) => 5001 + i),
};

export function allEpisodes(split: Split): EpisodeSpec[] {
  return FLOWS.flatMap((f) => SPLITS[split].map((seed) => makeEpisode(f, split, seed)));
}
