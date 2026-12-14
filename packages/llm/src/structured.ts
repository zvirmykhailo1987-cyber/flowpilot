// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { z } from "zod";
import type { Gateway } from "./gateway.ts";
import type { Message, StructuredMode, Usage } from "./types.ts";

const DROP = new Set(["$schema", "default", "title", "examples", "format", "pattern", "minLength", "maxLength", "minimum", "maximum", "minItems", "maxItems"]);

/** JSON schema of a Zod type in the form strict modes accept: every object closed, every property required. */
export function strictJsonSchema(schema: z.ZodType): Record<string, unknown> {
  return strict(z.toJSONSchema(schema, { io: "output" })) as Record<string, unknown>;
}

function strict(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(strict);
  if (!node || typeof node !== "object") return node;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) if (!DROP.has(k)) out[k] = strict(v);
  if (out.type === "object" && out.properties && typeof out.properties === "object") {
    out.additionalProperties = false;
    out.required = Object.keys(out.properties as object);
  }
  return out;
}

export interface Attempt {
  text: string;
  errors: string[];
  usage?: Usage;
}

export type StructuredResult<T> =
  | { ok: true; value: T; attempts: Attempt[]; usage: Usage[] }
  | { ok: false; error: string; attempts: Attempt[]; usage: Usage[] };

export interface StructuredRequest<T> {
  model: string;
  system: string;
  user: string;
  schema: z.ZodType<T>;
  schemaName: string;
  mode?: StructuredMode;
  maxTokens: number;
  /** Checks the schema cannot express (a quoted phrase must stand in the page, an index must exist). */
  validate?: (value: T) => string[];
  /** How many times a rejected answer is sent back with its errors. */
  maxRepairs?: number;
  seed?: number;
}

/** Leniency that is safe: a fenced block or prose around one JSON object. Anything else is a schema error. */
export function extractJson(text: string): unknown {
  const t = text.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/.exec(t);
  const body = fenced?.[1] ?? t;
  try {
    return JSON.parse(body);
  } catch {
    const a = body.indexOf("{");
    const b = body.lastIndexOf("}");
    if (a >= 0 && b > a) return JSON.parse(body.slice(a, b + 1));
    throw new Error("the answer is not JSON");
  }
}

function zodErrors(err: z.ZodError): string[] {
  return err.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`);
}

/**
 * Ask for JSON that follows `schema`, check it with Zod and with `validate`, and when it fails send the answer back with
 * the list of errors, at most `maxRepairs` times. Model errors (no answer at all) are not repaired: they surface.
 */
export async function generateStructured<T>(gw: Gateway, r: StructuredRequest<T>): Promise<StructuredResult<T>> {
  const jsonSchema = strictJsonSchema(r.schema);
  const messages: Message[] = [
    { role: "system", content: r.system },
    { role: "user", content: r.user },
  ];
  const attempts: Attempt[] = [];
  const usage: Usage[] = [];
  const maxRepairs = r.maxRepairs ?? 2;
  for (let i = 0; i <= maxRepairs; i++) {
    let text: string;
    try {
      const res = await gw.chat({ model: r.model, messages: [...messages], schema: jsonSchema, schemaName: r.schemaName, mode: r.mode ?? "json_schema", maxTokens: r.maxTokens, ...(r.seed !== undefined ? { seed: r.seed } : {}) });
      text = res.text;
      usage.push(res.usage);
    } catch (err) {
      return { ok: false, error: `model: ${(err as Error).message}`, attempts, usage };
    }
    let errors: string[];
    let value: T | undefined;
    try {
      const parsed = r.schema.safeParse(extractJson(text));
      if (parsed.success) {
        value = parsed.data;
        errors = r.validate ? r.validate(parsed.data) : [];
      } else errors = zodErrors(parsed.error);
    } catch (err) {
      errors = [(err as Error).message];
    }
    attempts.push({ text, errors, ...(usage.at(-1) ? { usage: usage.at(-1) as Usage } : {}) });
    if (errors.length === 0 && value !== undefined) return { ok: true, value, attempts, usage };
    messages.push({ role: "assistant", content: text });
    messages.push({ role: "user", content: `Your answer was rejected:\n${errors.map((e) => `- ${e}`).join("\n")}\nAnswer again with the corrected JSON object only.` });
  }
  return { ok: false, error: `rejected after ${maxRepairs} repairs: ${attempts.at(-1)?.errors.join("; ")}`, attempts, usage };
}
