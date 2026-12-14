// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  assignArm,
  Cassette,
  costUsd,
  FakeProvider,
  Gateway,
  generateStructured,
  ModelUnavailable,
  OpenAICompatibleProvider,
  SpendCapExceeded,
  strictJsonSchema,
  type ChatRequest,
  type FetchLike,
} from "../src/index.ts";

const req = (model: string): ChatRequest => ({ model, messages: [{ role: "user", content: "hi" }], schema: { type: "object" }, schemaName: "t", maxTokens: 50 });

describe("prices", () => {
  it("free and local models cost nothing, an unknown model is charged at the worst row", () => {
    expect(costUsd("ollama/qwen2.5:3b-instruct", 1e6, 1e6)).toBe(0);
    expect(costUsd("openrouter/meta-llama/llama-3.3-70b-instruct:free", 1e6, 1e6)).toBe(0);
    expect(costUsd("someone/new-model", 1e6, 0)).toBe(15);
  });
});

describe("gateway", () => {
  it("replay-only never calls a provider and fails on a miss", async () => {
    const fake = new FakeProvider(() => "{}");
    const gw = new Gateway({ providers: [fake], cassette: new Cassette(mkdtempSync(join(tmpdir(), "fp-"))), replayOnly: true });
    await expect(gw.chat(req("fake-a"))).rejects.toBeInstanceOf(ModelUnavailable);
    expect(fake.calls).toBe(0);
  });

  it("records, then replays the same request byte for byte without the provider", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fp-"));
    const fake = new FakeProvider(() => '{"a":1}');
    await new Gateway({ providers: [fake], cassette: new Cassette(dir), record: true }).chat(req("fake-a"));
    const replay = new Gateway({ providers: [], cassette: new Cassette(dir), replayOnly: true });
    const res = await replay.chat(req("fake-a"));
    expect(res.text).toBe('{"a":1}');
    expect(res.usage.replayed).toBe(true);
    expect(fake.calls).toBe(1);
  });

  it("falls back along the chain and marks the answer", async () => {
    const broken = new FakeProvider(() => {
      throw new ModelUnavailable("down");
    }, "fake-a");
    const ok = new FakeProvider(() => "{}", "fake-b");
    const gw = new Gateway({ providers: [broken, ok], fallbacks: { "fake-a": ["fake-b"] } });
    const res = await gw.chat(req("fake-a"));
    expect(res.usage.model).toBe("fake-b");
    expect(gw.ledger.map((c) => [c.model, c.ok, c.fallbackFrom ?? null])).toEqual([
      ["fake-a", false, null],
      ["fake-b", true, "fake-a"],
    ]);
  });

  it("refuses a call whose worst case passes the cap, before sending it", async () => {
    const paid = new FakeProvider(() => "{}", "someone/");
    const gw = new Gateway({ providers: [paid], capUsd: 0.0001 });
    await expect(gw.chat(req("someone/expensive"))).rejects.toBeInstanceOf(SpendCapExceeded);
    expect(paid.calls).toBe(0);
  });
});

describe("structured output with a repair loop", () => {
  const Schema = z.object({ screen: z.enum(["paywall", "checkout_form"]), evidence: z.string() });

  it("the JSON schema is strict: closed objects, every property required", () => {
    const s = strictJsonSchema(Schema) as { additionalProperties: boolean; required: string[] };
    expect(s.additionalProperties).toBe(false);
    expect(s.required).toEqual(["screen", "evidence"]);
  });

  it("sends a rejected answer back with its errors and accepts the repaired one", async () => {
    const answers = ['{"screen":"landing","evidence":"x"}', '{"screen":"paywall","evidence":"not on page"}', '{"screen":"paywall","evidence":"$9.99 / month"}'];
    const seen: ChatRequest[] = [];
    const fake = new FakeProvider((r) => {
      seen.push(r);
      return answers[seen.length - 1] as string;
    });
    const out = await generateStructured(new Gateway({ providers: [fake] }), {
      model: "fake",
      system: "s",
      user: "u",
      schema: Schema,
      schemaName: "screen",
      maxTokens: 100,
      validate: (v) => ("Plans from $9.99 / month".includes(v.evidence) ? [] : [`evidence not in page: ${v.evidence}`]),
    });
    expect(out.ok).toBe(true);
    expect(out.attempts.map((a) => a.errors.length > 0)).toEqual([true, true, false]);
    expect(seen[2]?.messages.at(-1)?.content).toContain("evidence not in page");
  });

  it("gives up after maxRepairs and says why", async () => {
    const out = await generateStructured(new Gateway({ providers: [new FakeProvider(() => "no json here")] }), {
      model: "fake",
      system: "s",
      user: "u",
      schema: Schema,
      schemaName: "screen",
      maxTokens: 100,
      maxRepairs: 1,
    });
    expect(out.ok).toBe(false);
    expect(out.attempts).toHaveLength(2);
  });

  it("accepts a fenced JSON block", async () => {
    const out = await generateStructured(new Gateway({ providers: [new FakeProvider(() => '```json\n{"screen":"paywall","evidence":"e"}\n```')] }), {
      model: "fake",
      system: "s",
      user: "u",
      schema: Schema,
      schemaName: "screen",
      maxTokens: 100,
    });
    expect(out.ok && out.value.screen).toBe("paywall");
  });
});

describe("OpenAI-compatible provider", () => {
  const ok = (body: unknown, status = 200) => ({ status, headers: { get: () => null }, json: async () => body });

  it("asks for a strict json_schema, strips the prefix, reads usage", async () => {
    let sent: Record<string, unknown> = {};
    const fetch: FetchLike = async (_u, init) => {
      sent = JSON.parse(init.body);
      return ok({ choices: [{ message: { content: '{"a":1}' }, finish_reason: "stop" }], usage: { prompt_tokens: 12, completion_tokens: 3 } });
    };
    const p = new OpenAICompatibleProvider({ name: "or", baseUrl: "http://x", prefix: "openrouter/", fetch });
    const res = await p.chat({ ...req("openrouter/meta-llama/llama-3.3-70b-instruct:free") });
    expect(sent.model).toBe("meta-llama/llama-3.3-70b-instruct:free");
    expect((sent.response_format as { json_schema: { strict: boolean } }).json_schema.strict).toBe(true);
    expect(res.usage).toMatchObject({ inputTokens: 12, outputTokens: 3, costUsd: 0 });
  });

  it("in tools mode forces one function call and reads its arguments", async () => {
    let sent: Record<string, unknown> = {};
    const fetch: FetchLike = async (_u, init) => {
      sent = JSON.parse(init.body);
      return ok({ choices: [{ message: { content: null, tool_calls: [{ function: { arguments: '{"b":2}' } }] } }] });
    };
    const p = new OpenAICompatibleProvider({ name: "or", baseUrl: "http://x", prefix: "x/", fetch });
    const res = await p.chat({ ...req("x/m"), mode: "tools" });
    expect(res.text).toBe('{"b":2}');
    expect(sent.tool_choice).toEqual({ type: "function", function: { name: "t" } });
  });

  it("retries 429 with backoff, then gives up on a refusal or a truncated answer", async () => {
    const statuses = [429, 200];
    const fetch: FetchLike = async () => (statuses.shift() === 429 ? ok({}, 429) : ok({ choices: [{ message: { content: "x" }, finish_reason: "length" }] }));
    const p = new OpenAICompatibleProvider({ name: "or", baseUrl: "http://x", prefix: "x/", fetch, sleep: async () => {} });
    await expect(p.chat(req("x/m"))).rejects.toThrow(/max_tokens/);
    expect(p.retries).toBe(1);
  });
});

describe("A/B assignment", () => {
  it("is stable per unit and follows the weights", () => {
    const arms = [
      { name: "A", model: "m1", weight: 1 },
      { name: "B", model: "m2", weight: 3 },
    ];
    expect(assignArm("run-1", arms)).toEqual(assignArm("run-1", arms));
    const counts = { A: 0, B: 0 };
    for (let i = 0; i < 2000; i++) counts[assignArm(`run-${i}`, arms).name as "A" | "B"]++;
    expect(counts.B / 2000).toBeGreaterThan(0.7);
    expect(counts.B / 2000).toBeLessThan(0.8);
  });
});
