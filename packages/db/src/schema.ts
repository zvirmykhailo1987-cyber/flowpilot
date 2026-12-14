// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgEnum, pgTable, real, serial, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const runState = pgEnum("run_state", ["queued", "running", "succeeded", "failed"]);

/** One requested visit of one synthetic site by one model. */
export const runs = pgTable(
  "runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    flow: text("flow").notNull(),
    split: text("split").notNull(),
    seed: integer("seed").notNull(),
    model: text("model").notNull(),
    /** A/B arm that chose the model, or null when the caller named it. */
    arm: text("arm"),
    flowVersion: text("flow_version").notNull(),
    state: runState("state").notNull().default("queued"),
    attempts: integer("attempts").notNull().default(0),
    agentStatus: text("agent_status"),
    success: boolean("success"),
    reason: text("reason"),
    costUsd: real("cost_usd").notNull().default(0),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    modelLatencyMs: integer("model_latency_ms").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [index("runs_created_idx").on(t.createdAt), index("runs_model_idx").on(t.model)],
);

/** One page of a run: what the site says it was, what the model read, what code did. */
export const steps = pgTable(
  "steps",
  {
    id: serial("id").primaryKey(),
    runId: uuid("run_id")
      .notNull()
      .references(() => runs.id, { onDelete: "cascade" }),
    n: integer("n").notNull(),
    truthLabel: text("truth_label"),
    readLabel: text("read_label"),
    repairs: integer("repairs").notNull().default(0),
    ops: jsonb("ops").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    error: text("error"),
  },
  (t) => [index("steps_run_idx").on(t.runId)],
);

/**
 * Transactional outbox: the API writes the run and its message in one transaction; a dispatcher hands messages to
 * Hatchet. The API needs no queue client, so it runs on Cloudflare Workers as well as on Node.
 */
export const outbox = pgTable("outbox", {
  id: serial("id").primaryKey(),
  runId: uuid("run_id")
    .notNull()
    .references(() => runs.id, { onDelete: "cascade" }),
  topic: text("topic").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  dispatchedAt: timestamp("dispatched_at", { withTimezone: true }),
});
