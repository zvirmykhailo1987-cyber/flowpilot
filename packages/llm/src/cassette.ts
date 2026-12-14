// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { sha256, stableJson } from "./hash.ts";
import type { ChatRequest, ChatResult } from "./types.ts";

export interface CassetteEntry {
  key: string;
  model: string;
  schemaName: string;
  messages: ChatRequest["messages"];
  text: string;
  usage: ChatResult["usage"];
}

/** The key covers everything that can change the answer: model, messages, schema, mode and sampling. */
export function cassetteKey(req: ChatRequest): string {
  return sha256(
    stableJson({ model: req.model, messages: req.messages, schema: req.schema, mode: req.mode ?? "json_schema", maxTokens: req.maxTokens, temperature: req.temperature ?? 0, seed: req.seed ?? null }),
  );
}

/** Recorded answers on disk, one JSON file per request: `<dir>/<schemaName>/<key>.json`. */
export class Cassette {
  constructor(readonly dir: string) {}

  private path(req: ChatRequest, key: string): string {
    return join(this.dir, req.schemaName, `${key}.json`);
  }

  get(req: ChatRequest): ChatResult | undefined {
    const key = cassetteKey(req);
    const p = this.path(req, key);
    if (!existsSync(p)) return undefined;
    const e = JSON.parse(readFileSync(p, "utf8")) as CassetteEntry;
    return { text: e.text, usage: { ...e.usage, replayed: true } };
  }

  put(req: ChatRequest, res: ChatResult): void {
    const key = cassetteKey(req);
    mkdirSync(join(this.dir, req.schemaName), { recursive: true });
    const entry: CassetteEntry = { key, model: req.model, schemaName: req.schemaName, messages: req.messages, text: res.text, usage: { ...res.usage, replayed: false } };
    writeFileSync(this.path(req, key), `${JSON.stringify(entry, null, 1)}\n`);
  }
}
