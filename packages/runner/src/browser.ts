// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { chromium, type Browser, type Page } from "playwright";

/** Where pages come from. Local Playwright is the default and the only one exercised here. */
export interface BrowserProvider {
  readonly name: string;
  open(): Promise<{ page: Page; close: () => Promise<void> }>;
  shutdown(): Promise<void>;
}

export class LocalPlaywright implements BrowserProvider {
  readonly name = "local-playwright";
  private browser: Browser | undefined;

  async open() {
    this.browser ??= await chromium.launch({ headless: true });
    const ctx = await this.browser.newContext({ viewport: { width: 1280, height: 860 }, locale: "en-US", timezoneId: "UTC", reducedMotion: "reduce" });
    const page = await ctx.newPage();
    page.setDefaultTimeout(8_000);
    return { page, close: () => ctx.close() };
  }

  async shutdown() {
    await this.browser?.close();
    this.browser = undefined;
  }
}

/**
 * 🔒 Browserbase (paid): remote browsers over CDP. Only the adapter exists; it has never been run from this repository.
 * Free alternative: LocalPlaywright above, or a self-hosted browser reachable over CDP with the same `connectOverCDP`.
 */
export class BrowserbaseProvider implements BrowserProvider {
  readonly name = "browserbase";
  constructor(
    private readonly apiKey = process.env.BROWSERBASE_API_KEY,
    private readonly connectUrl = (key: string) => `wss://connect.browserbase.com?apiKey=${encodeURIComponent(key)}`,
  ) {}

  async open(): Promise<{ page: Page; close: () => Promise<void> }> {
    if (!this.apiKey) throw new Error("Browserbase is not configured (BROWSERBASE_API_KEY); use LocalPlaywright");
    const browser = await chromium.connectOverCDP(this.connectUrl(this.apiKey));
    const ctx = browser.contexts()[0] ?? (await browser.newContext());
    const page = ctx.pages()[0] ?? (await ctx.newPage());
    return { page, close: () => browser.close() };
  }

  async shutdown() {}
}
