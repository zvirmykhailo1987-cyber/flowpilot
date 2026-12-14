// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir

export type Role = "system" | "user" | "assistant";

export interface Message {
  role: Role;
  content: string;
}

/** How the provider is asked for structure: a JSON-schema response format, or one forced function call. */
export type StructuredMode = "json_schema" | "tools";

export interface ChatRequest {
  model: string;
  messages: Message[];
  /** JSON schema the answer must follow (already strict: closed objects, every property required). */
  schema: Record<string, unknown>;
  schemaName: string;
  mode?: StructuredMode;
  maxTokens: number;
  temperature?: number;
  seed?: number;
}

export interface Usage {
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  costUsd: number;
  /** True when the answer came from the cassette and no provider was called. */
  replayed: boolean;
}

export interface ChatResult {
  /** The raw text of the answer (the JSON document, or the function-call arguments). */
  text: string;
  usage: Usage;
}

export interface Provider {
  readonly name: string;
  /** Models this provider serves; a request for another model is passed to the next provider of the chain. */
  serves(model: string): boolean;
  chat(req: ChatRequest): Promise<ChatResult>;
}
