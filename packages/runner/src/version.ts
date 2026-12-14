// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
/**
 * Frozen flows. The version of the agent is the hash of the files that decide its behaviour: prompt, schema, policy
 * and guard. `freeze` copies them under flows/versions/<hash>/ and makes that version active; the runner refuses to
 * start when the files on disk are not the active version; `rollback` copies an older version back, in one command.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { sha256 } from "@flowpilot/llm";
import { PROMPT_VERSION } from "./prompt.ts";

export const VERSIONED_FILES = ["packages/runner/src/prompt.ts", "packages/runner/src/schema.ts", "packages/runner/src/policy.ts", "packages/runner/src/guard.ts"];

export interface FlowVersion {
  hash: string;
  promptVersion: string;
  frozenAt: string;
  note: string;
  files: Record<string, string>;
}

export interface FlowLock {
  active: string;
  versions: FlowVersion[];
}

export function repoRoot(from = dirname(fileURLToPath(import.meta.url))): string {
  let d = resolve(from);
  while (!existsSync(join(d, "pnpm-workspace.yaml"))) {
    const up = dirname(d);
    if (up === d) throw new Error("not inside the flowpilot repository");
    d = up;
  }
  return d;
}

const read = (root: string, p: string) => readFileSync(join(root, p), "utf8").replace(/\r\n/g, "\n");

export function fileHashes(root = repoRoot()): Record<string, string> {
  return Object.fromEntries(VERSIONED_FILES.map((p) => [p, sha256(read(root, p))]));
}

export function flowHash(root = repoRoot()): string {
  return sha256(VERSIONED_FILES.map((p) => `${p}\n${read(root, p)}`).join("\n\0\n")).slice(0, 12);
}

const lockPath = (root: string) => join(root, "flows", "lock.json");

export function readLock(root = repoRoot()): FlowLock {
  return existsSync(lockPath(root)) ? (JSON.parse(readFileSync(lockPath(root), "utf8")) as FlowLock) : { active: "", versions: [] };
}

function writeLock(root: string, lock: FlowLock): void {
  mkdirSync(dirname(lockPath(root)), { recursive: true });
  writeFileSync(lockPath(root), `${JSON.stringify(lock, null, 2)}\n`);
}

export class FlowVersionMismatch extends Error {}

/** The runner calls this before every run. FLOWPILOT_UNFROZEN=1 allows development on an unfrozen version. */
export function assertFrozen(root = repoRoot()): string {
  const h = flowHash(root);
  const lock = readLock(root);
  if (h !== lock.active && process.env.FLOWPILOT_UNFROZEN !== "1")
    throw new FlowVersionMismatch(`flow files are version ${h}, the active frozen version is ${lock.active || "(none)"}: run \`pnpm flow:freeze\` or \`pnpm flow:rollback\``);
  return h;
}

export function freeze(note: string, root = repoRoot(), now = new Date()): FlowVersion {
  const hash = flowHash(root);
  const lock = readLock(root);
  const dir = join(root, "flows", "versions", hash);
  mkdirSync(dir, { recursive: true });
  for (const p of VERSIONED_FILES) copyFileSync(join(root, p), join(dir, p.split("/").at(-1) as string));
  let v = lock.versions.find((x) => x.hash === hash);
  if (!v) {
    v = { hash, promptVersion: PROMPT_VERSION, frozenAt: now.toISOString(), note, files: fileHashes(root) };
    lock.versions.push(v);
  }
  lock.active = hash;
  writeLock(root, lock);
  return v;
}

/** Restore the version before the active one (or `to`), file by file, and make it active. */
export function rollback(root = repoRoot(), to?: string): FlowVersion {
  const lock = readLock(root);
  const idx = lock.versions.findIndex((v) => v.hash === lock.active);
  const target = to ? lock.versions.find((v) => v.hash === to) : lock.versions[idx - 1];
  if (!target) throw new Error(to ? `no frozen version ${to}` : "no earlier frozen version");
  const dir = join(root, "flows", "versions", target.hash);
  for (const p of VERSIONED_FILES) copyFileSync(join(dir, p.split("/").at(-1) as string), join(root, p));
  const h = flowHash(root);
  if (h !== target.hash) throw new Error(`restored files hash to ${h}, expected ${target.hash}`);
  lock.active = target.hash;
  writeLock(root, lock);
  return target;
}
