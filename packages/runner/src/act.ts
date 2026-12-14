// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import type { Locator, Page } from "playwright";
import type { Op } from "./policy.ts";
import type { SliceElement } from "./slice.ts";

export type Strategy = "role" | "label" | "text" | "index";

export interface OpResult {
  op: Op["op"];
  element?: { i: number; role: string; name: string };
  strategy?: Strategy;
  ok: boolean;
  error?: string;
  ms: number;
}

const ROLE: Record<SliceElement["role"], Parameters<Page["getByRole"]>[0]> = {
  button: "button",
  link: "link",
  checkbox: "checkbox",
  radio: "radio",
  textbox: "textbox",
  combobox: "combobox",
};

/**
 * Resilient location: by accessible role and name first (what a person sees), then by label, then by exact text,
 * and only last by the index mark the slice left on the element. A strategy is used only when it matches exactly one
 * element. Class names and ids are never used: they change between sites.
 */
export async function locate(page: Page, el: SliceElement): Promise<{ loc: Locator; strategy: Strategy }> {
  const tries: [Strategy, () => Locator][] = [];
  if (el.name) {
    tries.push(["role", () => page.getByRole(ROLE[el.role], { name: el.name, exact: true })]);
    if (el.role === "textbox" || el.role === "checkbox" || el.role === "radio") tries.push(["label", () => page.getByLabel(el.name, { exact: true })]);
    if (el.role === "button" || el.role === "link") tries.push(["text", () => page.getByText(el.name, { exact: true })]);
  }
  for (const [strategy, make] of tries) {
    const loc = make();
    if ((await loc.count()) === 1 && (await loc.isVisible())) return { loc, strategy };
  }
  return { loc: page.locator(`[data-fp="${el.i}"]`), strategy: "index" };
}

/** Runs one operation; a click waits for the page to change (URL or visible text). Retries a timed-out operation once. */
export async function runOp(page: Page, op: Op, timeoutMs = 8_000): Promise<OpResult> {
  const t0 = Date.now();
  if (op.op === "done" || op.op === "abort") return { op: op.op, ok: op.op === "done", ms: 0 };
  const el = op.el;
  const meta = { i: el.i, role: el.role, name: el.name };
  let lastErr = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { loc, strategy } = await locate(page, el);
      if (op.op === "fill") await loc.fill(op.value, { timeout: timeoutMs });
      else if (op.op === "check") await loc.setChecked(op.on, { timeout: timeoutMs, force: true });
      else {
        // A click counts when the page changes: a new URL (a form post, a link) or new visible text (a script).
        const before = page.url();
        const text = await page.evaluate(() => document.body?.innerText ?? "");
        const navigated = page.waitForURL((u) => u.toString() !== before, { timeout: timeoutMs, waitUntil: "domcontentloaded" });
        const redrawn = page.waitForFunction((t) => (document.body?.innerText ?? "") !== t, text, { timeout: timeoutMs, polling: 100 });
        await Promise.all([Promise.any([navigated, redrawn]), loc.click({ timeout: timeoutMs })]);
        navigated.catch(() => undefined);
        redrawn.catch(() => undefined);
      }
      return { op: op.op, element: meta, strategy, ok: true, ms: Date.now() - t0 };
    } catch (err) {
      lastErr = (err as Error).message.split("\n")[0] ?? String(err);
    }
  }
  return { op: op.op, element: meta, ok: false, error: lastErr, ms: Date.now() - t0 };
}
