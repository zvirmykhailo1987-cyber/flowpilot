// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
/**
 * Load check of the runs API on a real HTTP socket, with no tool beyond Node. Fires a mix of writes (with and without
 * the token, some malformed, some oversized) and reads from many concurrent clients, then checks what must hold under
 * load: no 5xx, every accepted write is one run and one outbox message, every refused write left nothing behind, the
 * same unit always got the same A/B arm. Latency is printed for the record; it depends on the machine, so nothing
 * asserts on it and the README quotes none of it.
 *
 *   pnpm load-check                       (in-process Postgres, PGlite)
 *   DATABASE_URL=postgres://… pnpm load-check
 */
import { serve } from "@hono/node-server";
import type { AddressInfo } from "node:net";
import { createApi, parseArms } from "../apps/api/src/app.ts";

const N = Number(process.env.LOAD_REQUESTS ?? 2000);
const C = Number(process.env.LOAD_CONCURRENCY ?? 32);
const TOKEN = "load-check-token";  // secret-scan: ignore (local test token, not a secret)

const { repo, close } = process.env.DATABASE_URL
  ? (await import("@flowpilot/db")).connect(process.env.DATABASE_URL)
  : await (await import("@flowpilot/db/pglite")).memoryRepo();
const before = (await repo.list(200)).length;
const app = createApi({ repo, arms: parseArms('[{"name":"A","model":"m-a","weight":1},{"name":"B","model":"m-b","weight":1}]'), flowVersion: "load", token: TOKEN });
const server = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" });
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

type Kind = "write" | "anon" | "bad" | "big" | "read" | "one";
const KINDS: Kind[] = ["write", "write", "write", "anon", "bad", "big", "read", "read", "one"];
const lat: Record<Kind, number[]> = { write: [], anon: [], bad: [], big: [], read: [], one: [] };
const status: Record<string, number> = {};
const arms = new Map<string, Set<string>>();
let accepted = 0;
let lastId = "";

async function one(i: number): Promise<void> {
  const kind = KINDS[i % KINDS.length] as Kind;
  const seed = 1 + (i % 40); // repeats on purpose: the same unit must always get the same arm
  const body = JSON.stringify({ flow: "cancel-maze", split: "train", seed });
  const json = { "content-type": "application/json" };
  const t = performance.now();
  let r: Response;
  if (kind === "write") r = await fetch(`${base}/runs`, { method: "POST", body, headers: { ...json, authorization: `Bearer ${TOKEN}` } });
  else if (kind === "anon") r = await fetch(`${base}/runs`, { method: "POST", body, headers: json });
  else if (kind === "bad") r = await fetch(`${base}/runs`, { method: "POST", body: '{"flow":', headers: { ...json, authorization: `Bearer ${TOKEN}` } });
  else if (kind === "big") r = await fetch(`${base}/runs`, { method: "POST", body: JSON.stringify({ pad: "x".repeat(64 * 1024) }), headers: { ...json, authorization: `Bearer ${TOKEN}` } });
  else if (kind === "read") r = await fetch(`${base}/runs?limit=50`);
  else r = await fetch(`${base}/runs/${lastId || "00000000-0000-0000-0000-000000000000"}`);
  const text = await r.text();
  lat[kind].push(performance.now() - t);
  status[`${kind} ${r.status}`] = (status[`${kind} ${r.status}`] ?? 0) + 1;
  if (kind === "write" && r.status === 202) {
    accepted++;
    const j = JSON.parse(text) as { id: string; arm: string };
    lastId = j.id;
    arms.set(String(seed), (arms.get(String(seed)) ?? new Set()).add(j.arm));
  }
}

const t0 = performance.now();
let next = 0;
await Promise.all(Array.from({ length: C }, async () => {
  while (next < N) await one(next++);
}));
const wall = performance.now() - t0;

const pct = (xs: number[], p: number) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor((p / 100) * xs.length))]!.toFixed(1) : "-");
console.log(`${N} requests, ${C} concurrent clients, ${(N / (wall / 1000)).toFixed(0)} req/s on this machine`);
for (const k of Object.keys(lat) as Kind[]) console.log(`  ${k.padEnd(5)} n=${String(lat[k].length).padStart(4)}  p50 ${pct(lat[k], 50)} ms  p95 ${pct(lat[k], 95)} ms  p99 ${pct(lat[k], 99)} ms`);
console.log("  statuses:", status);

const problems: string[] = [];
const fivexx = Object.entries(status).filter(([k]) => / 5\d\d$/.test(k));
if (fivexx.length) problems.push(`server errors: ${JSON.stringify(fivexx)}`);
const expect = (k: string, code: number) => {
  const wrong = Object.entries(status).filter(([s]) => s.startsWith(`${k} `) && s !== `${k} ${code}`);
  if (wrong.length) problems.push(`${k} answered ${JSON.stringify(wrong)}, expected ${code} only`);
};
expect("write", 202);
expect("anon", 401);
expect("bad", 400);
expect("big", 413);
expect("read", 200);
const runs = (await repo.list(200)).length; // list is capped at 200; count through the outbox instead
let outbox = 0;
for (;;) {
  const got = await repo.claimOutbox(500);
  if (!got.length) break;
  outbox += got.length;
  for (const m of got) await repo.markDispatched(m.id);
}
if (outbox !== accepted) problems.push(`${accepted} writes accepted but ${outbox} outbox messages`);
if (before === 0 && accepted <= 200 && runs !== accepted) problems.push(`${accepted} writes accepted but ${runs} runs listed`);
for (const [seed, a] of arms) if (a.size !== 1) problems.push(`seed ${seed} got arms ${[...a].join(", ")}`);

server.close();
await close();
if (problems.length) {
  console.error("LOAD CHECK FAILED\n  " + problems.join("\n  "));
  process.exit(1);
}
console.log(`load check ok: ${accepted} runs, ${outbox} outbox messages, one arm per unit, no 5xx`);
