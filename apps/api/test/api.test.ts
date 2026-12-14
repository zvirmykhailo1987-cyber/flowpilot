// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { memoryRepo } from "@flowpilot/db/pglite";
import { describe, expect, it } from "vitest";
import { createApi, parseArms, sameSecret } from "../src/app.ts";

const arms = parseArms('[{"name":"A","model":"m-a","weight":1},{"name":"B","model":"m-b","weight":1}]');

describe("runs API", () => {
  it("accepts a run, assigns an A/B arm deterministically, and lists it", async () => {
    const { repo, close } = await memoryRepo();
    const app = createApi({ repo, arms, flowVersion: "v-test" });
    const post = (body: unknown) => app.request("/runs", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
    const a = await post({ flow: "cancel-maze", split: "heldout", seed: 1001 });
    expect(a.status).toBe(202);
    const ja = (await a.json()) as { id: string; arm: string; model: string };
    const again = (await (await post({ flow: "cancel-maze", split: "heldout", seed: 1001 })).json()) as { arm: string };
    expect(again.arm).toBe(ja.arm);
    const named = (await (await post({ flow: "cancel-maze", split: "heldout", seed: 1001, model: "m-x" })).json()) as { arm: string | null; model: string };
    expect(named).toMatchObject({ arm: null, model: "m-x" });
    const list = (await (await app.request("/runs")).json()) as { runs: unknown[] };
    expect(list.runs).toHaveLength(3);
    const one = await app.request(`/runs/${ja.id}`);
    expect(((await one.json()) as { run: { flowVersion: string } }).run.flowVersion).toBe("v-test");
    expect(await repo.claimOutbox()).toHaveLength(3);
    await close();
  });

  it("rejects bad input and missing auth, hides unknown runs", async () => {
    const { repo, close } = await memoryRepo();
    const app = createApi({ repo, arms, flowVersion: "v", token: "s3cret" });
    const bad = await app.request("/runs", { method: "POST", body: JSON.stringify({ flow: "x" }), headers: { authorization: "Bearer s3cret" } });
    expect(bad.status).toBe(400);
    const anon = await app.request("/runs", { method: "POST", body: JSON.stringify({ flow: "cancel-maze", split: "train", seed: 1 }) });
    expect(anon.status).toBe(401);
    expect((await app.request("/runs/not-a-uuid")).status).toBe(404);
    expect((await app.request("/runs/00000000-0000-0000-0000-000000000000")).status).toBe(404);
    await close();
  });
});

describe("runs API: hostile input", () => {
  const setup = async () => {
    const { repo, close } = await memoryRepo();
    const app = createApi({ repo, arms, flowVersion: "v", token: "s3cret" });
    const post = (body: string, auth = "Bearer s3cret") => app.request("/runs", { method: "POST", body, headers: { authorization: auth, "content-type": "application/json" } });
    return { app, repo, close, post };
  };

  it("checks the token in full: a prefix, a longer string, another scheme or an empty header are refused", async () => {
    const { post, close } = await setup();
    const ok = JSON.stringify({ flow: "cancel-maze", split: "train", seed: 1 });
    for (const auth of ["Bearer s3cre", "Bearer s3cret2", "Basic s3cret", "", "bearer s3cret", "Bearer  s3cret"]) expect((await post(ok, auth)).status, auth).toBe(401);
    expect((await post(ok)).status).toBe(202);
    expect(sameSecret("abc", "abc")).toBe(true);
    expect(sameSecret("abc", "abd")).toBe(false);
    expect(sameSecret("abc", "abcd")).toBe(false);
    await close();
  });

  it("refuses a body over 4 KiB before parsing it, malformed JSON, extra keys and odd model ids", async () => {
    const { post, repo, close } = await setup();
    expect((await post(JSON.stringify({ flow: "cancel-maze", split: "train", seed: 1, pad: "x".repeat(10_000) }))).status).toBe(413);
    expect((await post("{not json")).status).toBe(400);
    expect((await post(JSON.stringify({ flow: "cancel-maze", split: "train", seed: 1, admin: true }))).status).toBe(400);
    for (const model of ["m'; DROP TABLE runs;--", "<script>", "m\nx", "a b", "../../etc/passwd\u0000"])
      expect((await post(JSON.stringify({ flow: "cancel-maze", split: "train", seed: 1, model }))).status, model).toBe(400);
    for (const seed of [0, -1, 1.5, 1e9, "1", null]) expect((await post(JSON.stringify({ flow: "cancel-maze", split: "train", seed }))).status, String(seed)).toBe(400);
    expect(await repo.list(10)).toHaveLength(0);
    await close();
  });

  it("odd query strings and paths do not reach the database as anything but bounded values", async () => {
    const { app, close } = await setup();
    for (const q of ["-5", "abc", "1e9", "10;DROP", "%00"]) expect((await app.request(`/runs?limit=${q}`)).status, q).toBe(200);
    for (const id of ["' OR 1=1 --", "00000000-0000-0000-0000-00000000000g", "../health"]) expect((await app.request(`/runs/${encodeURIComponent(id)}`)).status, id).toBe(404);
    expect((await app.request("/nope")).status).toBe(404);
    await close();
  });

  it("sends security headers and no error detail", async () => {
    const { repo, close } = await memoryRepo();
    // The repository is a class: keep its prototype (every other method) and break only list().
    const broken: typeof repo = Object.assign(Object.create(repo) as typeof repo, { list: async () => { throw new Error("connect ECONNREFUSED postgres://user:pw@db:5432"); } });
    const app = createApi({ repo: broken, arms, flowVersion: "v" });
    const r = await app.request("/runs");
    expect(r.status).toBe(500);
    expect(await r.text()).not.toMatch(/postgres|ECONNREFUSED|pw/);
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("content-security-policy")).toContain("default-src 'none'");
    await close();
  });
});
