// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import type { Page } from "playwright";

export interface SliceElement {
  i: number;
  role: "button" | "link" | "checkbox" | "radio" | "textbox" | "combobox";
  name: string;
  /** For inputs: the input type (email, text, …); for textareas "textarea". */
  type?: string;
  checked?: boolean;
  disabled?: boolean;
  /**
   * For text boxes, read by code only (the prompt does not show them): the HTML autocomplete token, a standard
   * vocabulary (cc-number, postal-code…) that names the field without any site's wording, and the placeholder.
   */
  autocomplete?: string;
  placeholder?: string;
}

/** What the model sees of a page: no URL, no attributes, only visible text and the elements a person could use. */
export interface DomSlice {
  title: string;
  dialog: boolean;
  /** Text of the open dialog, banner or pop-up, if any (it is also inside `text`). */
  dialogText: string;
  text: string;
  elements: SliceElement[];
}

const MAX_TEXT = 1600;

/**
 * Runs in the page. Lists the interactive elements that are visible and not covered by an overlay (checked with
 * elementFromPoint at their centre), gives each an index and marks it with `data-fp` for the last-resort locator.
 * Kept as plain JavaScript text: a function compiled by tsx/esbuild would carry helper calls the page does not have.
 */
const IN_PAGE = `(maxText) => {
  const norm = (s) => (s || "").replace(/[ \\t\\n\\r\\f\\v\\u00a0]+/g, " ").trim();
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && st.visibility !== "hidden" && st.display !== "none" && Number(st.opacity) > 0;
  };
  const overlays = () => [...document.querySelectorAll('[role="dialog"], .backdrop, .shield')].filter(visible);
  const covered = (el) => {
    const r = el.getBoundingClientRect();
    const cy = r.top + r.height / 2;
    if (cy > innerHeight || cy < 0) {
      const o = overlays();
      return o.length > 0 && !o.some((x) => x.contains(el));
    }
    const x = Math.min(Math.max(r.left + r.width / 2, 0), innerWidth - 1);
    const top = document.elementFromPoint(x, cy);
    if (!top || top === el || el.contains(top)) return false;
    const lab = top.closest && top.closest("label");
    return !(lab && lab.contains(el));
  };
  const labelOf = (el) => {
    const aria = el.getAttribute("aria-label");
    if (aria) return norm(aria);
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
      const lab = el.id ? document.querySelector('label[for="' + CSS.escape(el.id) + '"]') : null;
      const wrap = el.closest("label");
      const text = norm((lab || wrap || {}).textContent);
      return text || norm(el.getAttribute("placeholder"));
    }
    return norm(el.innerText || el.textContent);
  };
  document.querySelectorAll("[data-fp]").forEach((e) => e.removeAttribute("data-fp"));
  const els = [];
  for (const el of document.querySelectorAll('button, a[href], [role="button"], input:not([type="hidden"]), textarea, select')) {
    const isBox = el instanceof HTMLInputElement && (el.type === "radio" || el.type === "checkbox");
    const target = isBox ? el.closest("label") || el : el;
    if (!visible(target) || covered(target)) continue;
    let role = "button";
    let type;
    let checked;
    if (el instanceof HTMLAnchorElement) role = "link";
    else if (el instanceof HTMLInputElement) {
      if (isBox) { role = el.type; checked = el.checked; }
      else if (el.type === "submit" || el.type === "button") role = "button";
      else { role = "textbox"; type = el.type; }
    } else if (el instanceof HTMLTextAreaElement) { role = "textbox"; type = "textarea"; }
    else if (el instanceof HTMLSelectElement) role = "combobox";
    const i = els.length;
    el.setAttribute("data-fp", String(i));
    const item = { i, role, name: labelOf(el).slice(0, 120) };
    if (type) item.type = type;
    if (role === "textbox") {
      const ac = norm(el.getAttribute("autocomplete")).toLowerCase();
      if (ac) item.autocomplete = ac.slice(0, 60);
      const ph = norm(el.getAttribute("placeholder"));
      if (ph) item.placeholder = ph.slice(0, 60);
    }
    if (checked !== undefined) item.checked = checked;
    if (el.disabled) item.disabled = true;
    els.push(item);
  }
  const dialogs = [...document.querySelectorAll('[role="dialog"]')].filter(visible);
  const dialogText = dialogs.map((d) => norm(d.innerText)).join(" ").slice(0, 600);
  return { title: norm(document.title), dialog: dialogs.length > 0, dialogText, text: norm(document.body.innerText).slice(0, maxText), elements: els };
}`;

export async function extractSlice(page: Page): Promise<DomSlice> {
  return (await page.evaluate(`(${IN_PAGE})(${MAX_TEXT})`)) as DomSlice;
}

/**
 * Reads the page once it has settled: readings `intervalMs` apart must stay the same for `stableMs` (elements that
 * appear late, a banner that slides in). Gives up after `maxMs` and returns the last reading.
 */
export async function settledSlice(page: Page, intervalMs = 300, stableMs = 900, maxMs = 4_000): Promise<DomSlice> {
  const key = (s: DomSlice) => JSON.stringify([s.dialog, s.text, s.elements]);
  let last = await extractSlice(page);
  let stable = 0;
  for (let waited = 0; waited < maxMs && stable < stableMs; waited += intervalMs) {
    await page.waitForTimeout(intervalMs);
    const next = await extractSlice(page);
    stable = key(next) === key(last) ? stable + intervalMs : 0;
    last = next;
  }
  return last;
}

/** The same extraction for a page given as HTML (screen corpora, held-out sets written by hand). */
export async function sliceOfHtml(page: Page, html: string): Promise<DomSlice> {
  await page.setContent(html, { waitUntil: "domcontentloaded" });
  return extractSlice(page);
}
