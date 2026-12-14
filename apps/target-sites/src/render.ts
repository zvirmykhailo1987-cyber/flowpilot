// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import type { EpisodeSpec, Theme } from "./episode.ts";

export function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Builds markup for one page; class names carry the episode's salt so that no selector survives between sites. */
export class Html {
  private n = 0;
  constructor(readonly spec: EpisodeSpec) {}

  cls(role: string): string {
    this.n++;
    return `${this.spec.salt}-${role}${this.n % 7}`;
  }

  tid(id: string): string {
    return this.spec.testIds ? ` data-testid="${id}"` : "";
  }

  button(actionId: string, text: string, opts: { primary?: boolean; testid?: string; aria?: string | null; small?: boolean; late?: boolean } = {}): string {
    const look = `${opts.small ? "link" : opts.primary ? "btn btn-primary" : "btn btn-ghost"}${opts.late ? ` ${this.spec.salt}-late` : ""}`;
    const aria = opts.aria ? ` aria-label="${esc(opts.aria)}"` : "";
    const tid = opts.testid ? this.tid(opts.testid) : "";
    if (this.spec.divButtons) {
      return `<div role="button" tabindex="0" class="${look} ${this.cls("b")}"${aria}${tid} data-a="${actionId}" onclick="fpGo(this)">${esc(text)}</div>`;
    }
    return `<button type="submit" name="a" value="${actionId}" class="${look} ${this.cls("b")}"${aria}${tid} data-a="${actionId}">${esc(text)}</button>`;
  }

  link(href: string, actionId: string, text: string, testid?: string): string {
    return `<a href="${href}" class="navlink ${this.cls("l")}" data-a="${actionId}"${testid ? this.tid(testid) : ""}>${esc(text)}</a>`;
  }

  input(name: string, label: string, opts: { type?: string; autocomplete?: string; placeholder?: string; value?: string } = {}): string {
    const id = `${this.spec.salt}${name.replace(/\W/g, "")}`;
    const ac = this.spec.opaqueNames ? "" : opts.autocomplete ? ` autocomplete="${opts.autocomplete}"` : "";
    return `<label class="field ${this.cls("f")}" for="${id}"><span>${esc(label)}</span><input id="${id}" name="${name}" type="${opts.type ?? "text"}"${ac}${opts.placeholder ? ` placeholder="${esc(opts.placeholder)}"` : ""}${opts.value ? ` value="${esc(opts.value)}"` : ""}></label>`;
  }

  checkbox(name: string, label: string, checked: boolean): string {
    return `<label class="check ${this.cls("c")}"><input type="checkbox" name="${name}" value="1"${checked ? " checked" : ""}> <span>${esc(label)}</span></label>`;
  }

  radio(name: string, value: string, label: string, checked: boolean, extra = ""): string {
    return `<label class="radio ${this.cls("r")}"><input type="radio" name="${name}" value="${value}"${checked ? " checked" : ""}> <span>${esc(label)}</span>${extra}</label>`;
  }
}

const THEME_CSS: Record<Theme, string> = {
  card: `main{max-width:460px;margin:48px auto;padding:32px;border:1px solid #e5e7eb;border-radius:16px;box-shadow:0 8px 30px rgba(17,24,39,.06)}`,
  split: `body{display:grid;grid-template-columns:minmax(220px,38%) 1fr;min-height:100vh}header{grid-row:1/3;background:#f3f4f6;padding:40px 32px;border-right:1px solid #e5e7eb}header .logo{font-size:28px}main{padding:56px;max-width:560px}`,
  wizard: `main{max-width:620px;margin:32px auto;padding:0 24px}.steps{display:flex;gap:6px;margin:0 0 24px}.steps i{flex:1;height:4px;border-radius:2px;background:#e5e7eb}.steps i.on{background:var(--accent)}`,
  sidebar: `body{display:flex;min-height:100vh}header{width:200px;background:#111827;color:#f9fafb;padding:28px 20px}header .logo{color:#f9fafb}main{flex:1;padding:48px 64px;max-width:640px}`,
  topbar: `header{background:#0f172a;padding:14px 40px}header .logo{color:#fff;font-size:18px}main{max-width:720px;margin:40px auto;padding:0 32px}.btn{border-radius:999px}footer{max-width:720px;margin:40px auto;padding:16px 32px;border-top:1px solid #e5e7eb;display:flex;gap:18px;font-size:13px}`,
};

export function page(spec: EpisodeSpec, title: string, body: string, overlay: string, progress?: { step: number; of: number }, footer = ""): string {
  const steps = spec.theme === "wizard" && progress ? `<div class="steps">${Array.from({ length: progress.of }, (_, i) => `<i class="${i < progress.step ? "on" : ""}"></i>`).join("")}</div>` : "";
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(spec.brand)} — ${esc(title)}</title>
<style>
:root{--accent:${spec.accent}}*{box-sizing:border-box}body{margin:0;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#111827;background:#fff}
header{padding:20px 32px;border-bottom:1px solid #f3f4f6}.logo{font-weight:700;font-size:20px;color:var(--accent)}
h1{font-size:26px;line-height:1.25;margin:0 0 12px}p{margin:0 0 16px;color:#374151}.muted{color:#6b7280;font-size:14px}
.btn{display:inline-block;padding:12px 20px;border-radius:10px;font:inherit;font-weight:600;cursor:pointer;border:1px solid #d1d5db;background:#fff;color:#111827;margin:6px 8px 6px 0;text-align:center}
.btn-primary{background:var(--accent);border-color:var(--accent);color:#fff}.link{background:none;border:0;padding:0;color:#6b7280;text-decoration:underline;font:inherit;font-size:13px;cursor:pointer}
.field{display:block;margin:0 0 14px}.field span{display:block;font-size:14px;font-weight:600;margin:0 0 4px}.field input,textarea{width:100%;padding:11px 12px;border:1px solid #d1d5db;border-radius:8px;font:inherit}
.check,.radio{display:flex;gap:8px;align-items:flex-start;margin:0 0 10px;color:#374151}.opts{display:grid;gap:8px;margin:0 0 16px}
.plan{display:block;border:1px solid #e5e7eb;border-radius:12px;padding:16px;margin:0 0 12px}.plan b{display:block;font-size:18px}.price{font-size:22px;font-weight:700}
.navlink{display:block;padding:12px 0;border-bottom:1px solid #f3f4f6;color:#111827;text-decoration:none}.notice{background:#f0fdf4;border:1px solid #bbf7d0;padding:10px 12px;border-radius:8px;margin:0 0 16px}
.error{background:#fef2f2;border:1px solid #fecaca;color:#991b1b;padding:10px 12px;border-radius:8px;margin:0 0 16px}
.backdrop{position:fixed;inset:0;background:rgba(17,24,39,.55);display:flex;align-items:center;justify-content:center;z-index:10}
.dialog{background:#fff;border-radius:16px;padding:28px;max-width:440px;width:92%;position:relative}.dialog .x{position:absolute;top:10px;right:12px;border:0;background:none;font-size:22px;cursor:pointer;color:#6b7280}
.banner{position:fixed;left:0;right:0;bottom:0;background:#fff;border-top:1px solid #e5e7eb;box-shadow:0 -8px 30px rgba(17,24,39,.08);padding:20px 32px;z-index:10}
.shield{position:fixed;inset:0;z-index:9}footer a{color:#6b7280;margin-right:16px;font-size:13px}.${spec.salt}-late{display:none!important}
${THEME_CSS[spec.theme]}
</style>
<script>function fpGo(el){var f=el.closest('form');f.querySelector('input[name=a]').value=el.getAttribute('data-a');f.submit();}
setTimeout(function(){document.querySelectorAll('.${spec.salt}-late').forEach(function(e){e.classList.remove('${spec.salt}-late')})},700);</script>
</head><body class="${spec.salt}-body"><header><span class="logo">${esc(spec.brand)}</span></header><main class="${spec.salt}-main">${steps}${body}</main>${footer}${overlay}</body></html>
`;
}
