// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { ModelUnavailable } from "./errors.ts";
import { costUsd } from "./prices.ts";
import type { ChatRequest, ChatResult, Provider } from "./types.ts";

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{
  status: number;
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
}>;

export interface OpenAICompatibleOptions {
  /** Shown in traces and results. */
  name: string;
  /** e.g. https://openrouter.ai/api/v1, http://127.0.0.1:11434/v1, or a Cloudflare AI Gateway URL ending in /openrouter. */
  baseUrl: string;
  apiKey?: string;
  /** Prefix of the model ids this provider serves (`ollama/`, `openrouter/`); stripped before the request. */
  prefix: string;
  fetch?: FetchLike;
  timeoutMs?: number;
  maxRetries?: number;
  backoffMs?: number;
  sleep?: (ms: number) => Promise<void>;
  extraHeaders?: Record<string, string>;
}

const RETRY = new Set([408, 429, 500, 502, 503, 504]);

/**
 * One provider for every server that speaks the OpenAI Chat Completions dialect: OpenRouter, a local Ollama, and the
 * same OpenRouter behind Cloudflare AI Gateway (only the base URL changes). Structure is asked for either as
 * `response_format: json_schema` (strict) or as one forced function call (`tools` + `tool_choice`).
 *
 * Retries 408/429/5xx with exponential backoff (honouring `retry-after`), aborts after `timeoutMs`.
 */
export class OpenAICompatibleProvider implements Provider {
  readonly name: string;
  retries = 0;
  private readonly o: Required<Omit<OpenAICompatibleOptions, "apiKey" | "extraHeaders">> & Pick<OpenAICompatibleOptions, "apiKey" | "extraHeaders">;

  constructor(options: OpenAICompatibleOptions) {
    this.name = options.name;
    this.o = {
      fetch: (globalThis.fetch as unknown as FetchLike) ?? missingFetch,
      timeoutMs: 120_000,
      maxRetries: 3,
      backoffMs: 1_000,
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      ...options,
    };
  }

  serves(model: string): boolean {
    return model.startsWith(this.o.prefix);
  }

  body(req: ChatRequest): Record<string, unknown> {
    const model = req.model.slice(this.o.prefix.length);
    const base: Record<string, unknown> = {
      model,
      messages: req.messages,
      max_tokens: req.maxTokens,
      temperature: req.temperature ?? 0,
      stream: false,
    };
    if (req.seed !== undefined) base.seed = req.seed;
    if ((req.mode ?? "json_schema") === "tools") {
      base.tools = [{ type: "function", function: { name: req.schemaName, description: "Report the answer.", parameters: req.schema } }];
      base.tool_choice = { type: "function", function: { name: req.schemaName } };
    } else {
      base.response_format = { type: "json_schema", json_schema: { name: req.schemaName, strict: true, schema: req.schema } };
    }
    return base;
  }

  async chat(req: ChatRequest): Promise<ChatResult> {
    const headers: Record<string, string> = { "content-type": "application/json", ...this.o.extraHeaders };
    if (this.o.apiKey) headers.authorization = `Bearer ${this.o.apiKey}`;
    const payload = JSON.stringify(this.body(req));
    const t0 = performance.now();
    let res: Awaited<ReturnType<FetchLike>> | undefined;
    for (let attempt = 0; attempt <= this.o.maxRetries; attempt++) {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), this.o.timeoutMs);
      try {
        res = await this.o.fetch(`${this.o.baseUrl}/chat/completions`, { method: "POST", headers, body: payload, signal: ctl.signal });
      } catch (err) {
        const aborted = (err as Error)?.name === "AbortError";
        throw new ModelUnavailable(`${this.name}: ${aborted ? "timeout" : "not reachable"} (${(err as Error)?.message ?? err})`, aborted);
      } finally {
        clearTimeout(timer);
      }
      if (RETRY.has(res.status) && attempt < this.o.maxRetries) {
        const after = Number(res.headers.get("retry-after") ?? "0") * 1000;
        this.retries++;
        await this.o.sleep(Math.min(Math.max(this.o.backoffMs * 2 ** attempt, after || 0), 60_000));
        continue;
      }
      break;
    }
    if (!res || res.status !== 200) throw new ModelUnavailable(`${this.name}: HTTP ${res?.status}`);
    const body = (await res.json()) as {
      choices?: { message?: { content?: string | null; refusal?: string | null; tool_calls?: { function?: { arguments?: string } }[] }; finish_reason?: string }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const latencyMs = Math.round(performance.now() - t0);
    const choice = body.choices?.[0];
    const inputTokens = body.usage?.prompt_tokens ?? 0;
    const outputTokens = body.usage?.completion_tokens ?? 0;
    if (choice?.message?.refusal) throw new ModelUnavailable(`${this.name}: refusal`, true);
    if (choice?.finish_reason === "length") throw new ModelUnavailable(`${this.name}: answer cut by max_tokens`, true);
    const text = (req.mode ?? "json_schema") === "tools" ? (choice?.message?.tool_calls?.[0]?.function?.arguments ?? "") : (choice?.message?.content ?? "");
    if (!text.trim()) throw new ModelUnavailable(`${this.name}: empty answer`, true);
    return {
      text,
      usage: { provider: this.name, model: req.model, inputTokens, outputTokens, latencyMs, costUsd: costUsd(req.model, inputTokens, outputTokens), replayed: false },
    };
  }
}

const missingFetch: FetchLike = () => Promise.reject(new Error("no fetch in this runtime"));

/** OpenRouter (free models end in `:free`). Model ids are written `openrouter/<vendor>/<model>`. */
export function openRouter(apiKey: string | undefined, fetchImpl?: FetchLike): OpenAICompatibleProvider {
  return new OpenAICompatibleProvider({
    name: "openrouter",
    baseUrl: "https://openrouter.ai/api/v1",
    prefix: "openrouter/",
    ...(apiKey ? { apiKey } : {}),
    ...(fetchImpl ? { fetch: fetchImpl } : {}),
    extraHeaders: { "x-title": "flowpilot" },
  });
}

/** The same OpenRouter models through Cloudflare AI Gateway (caching, logs, rate limits at the edge). */
export function cloudflareGateway(accountId: string, gateway: string, apiKey: string | undefined, fetchImpl?: FetchLike): OpenAICompatibleProvider {
  return new OpenAICompatibleProvider({
    name: "cf-ai-gateway",
    baseUrl: `https://gateway.ai.cloudflare.com/v1/${accountId}/${gateway}/openrouter`,
    prefix: "cfgw/",
    ...(apiKey ? { apiKey } : {}),
    ...(fetchImpl ? { fetch: fetchImpl } : {}),
  });
}

/** A local model served by Ollama's OpenAI-compatible endpoint. Model ids are written `ollama/<model>`. */
export function ollama(baseUrl = "http://127.0.0.1:11434/v1", fetchImpl?: FetchLike): OpenAICompatibleProvider {
  return new OpenAICompatibleProvider({ name: "ollama", baseUrl, prefix: "ollama/", timeoutMs: 600_000, ...(fetchImpl ? { fetch: fetchImpl } : {}) });
}
