// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { Hono } from "hono";
import { allEpisodes, episodeId, FLOWS, makeEpisode, type FlowName } from "./episode.ts";
import { esc } from "./render.ts";
import { Session } from "./session.ts";
import type { Split } from "./wording.ts";

/**
 * The synthetic sites. `/start/:flow/:split/:seed` opens a fresh visit; pages live at `/e/:episode/:token`.
 * `/__truth/:episode` returns the labels and the outcome: it is read by the evaluation harness, never by the agent.
 */
export function createSitesApp(): { app: Hono; sessions: Map<string, Session> } {
  const sessions = new Map<string, Session>();
  const app = new Hono();

  app.get("/", (c) => {
    const rows = (["train", "heldout", "test", "test2", "test3", "test4"] as Split[])
      .map((split) => `<h2>${split}</h2><ul>${allEpisodes(split).map((e) => `<li><a href="/start/${e.flow}/${split}/${e.seed}">${esc(e.id)}</a> — ${esc(e.brand)}, ${e.theme}, goal ${e.goal.type}${e.goal.type === "subscribe" ? ` (${e.goal.plan})` : ""}</li>`).join("")}</ul>`)
      .join("");
    return c.html(`<!doctype html><meta charset="utf-8"><title>flowpilot synthetic sites</title><body style="font:15px system-ui;margin:40px;max-width:820px"><h1>flowpilot — synthetic subscription sites</h1><p>Every site here is invented and generated from a seed. Nothing is real; no payment is taken.</p>${rows}</body>`);
  });

  app.get("/start/:flow/:split/:seed", (c) => {
    const flow = c.req.param("flow") as FlowName;
    const split = c.req.param("split") as Split;
    const seed = Number(c.req.param("seed"));
    if (!FLOWS.includes(flow) || (split !== "train" && split !== "heldout" && split !== "test" && split !== "test2" && split !== "test3" && split !== "test4") || !Number.isInteger(seed)) return c.text("unknown episode", 404);
    const s = new Session(makeEpisode(flow, split, seed));
    sessions.set(episodeId(flow, split, seed), s);
    return c.redirect(`/e/${s.spec.id}/${s.current.token}`, 303);
  });

  app.get("/e/:ep/:token", (c) => {
    const s = sessions.get(c.req.param("ep"));
    const v = s?.views.get(c.req.param("token"));
    if (!s || !v) return c.text("This page has expired.", 410);
    return c.html(v.html);
  });

  const transition = (ep: string, token: string, id: string, form: Record<string, string>) => {
    const s = sessions.get(ep);
    if (!s) return null;
    s.act(token, id, form);
    return `/e/${ep}/${s.current.token}`;
  };

  app.post("/e/:ep/:token/act", async (c) => {
    const body = await c.req.parseBody({ all: true });
    const form: Record<string, string> = {};
    let a = "";
    for (const [k, v] of Object.entries(body)) {
      const vals = (Array.isArray(v) ? v : [v]).map(String);
      if (k === "a") a = vals.filter(Boolean).at(-1) ?? "";
      else form[k] = vals.at(-1) ?? "";
    }
    const to = transition(c.req.param("ep"), c.req.param("token"), a, form);
    return to ? c.redirect(to, 303) : c.text("unknown visit", 404);
  });

  app.get("/e/:ep/:token/go/:id", (c) => {
    const to = transition(c.req.param("ep"), c.req.param("token"), c.req.param("id"), {});
    return to ? c.redirect(to, 303) : c.text("unknown visit", 404);
  });

  app.get("/__truth/:ep", (c) => {
    const s = sessions.get(c.req.param("ep"));
    if (!s) return c.json({ error: "unknown visit" }, 404);
    return c.json({ id: s.spec.id, flow: s.spec.flow, split: s.spec.split, goal: s.spec.goal, log: s.log, outcome: s.outcome, success: s.success, finished: s.finished });
  });

  return { app, sessions };
}
