// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema.ts";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;
export type Run = typeof schema.runs.$inferSelect;
export type Step = typeof schema.steps.$inferSelect;

export interface NewRun {
  flow: string;
  split: string;
  seed: number;
  model: string;
  arm: string | null;
  flowVersion: string;
}

export interface FinishedRun {
  agentStatus: string;
  success: boolean;
  reason: string;
  costUsd: number;
  inputTokens: number;
  outputTokens: number;
  modelLatencyMs: number;
  steps: { n: number; truthLabel: string | null; readLabel: string | null; repairs: number; ops: string[]; error: string | null }[];
}

export const TOPIC_RUN = "flowpilot.run";

export class Repo {
  constructor(readonly db: Db) {}

  /** The run and its outbox message, atomically. */
  async enqueue(r: NewRun): Promise<Run> {
    return this.db.transaction(async (tx) => {
      const [run] = await tx.insert(schema.runs).values(r).returning();
      await tx.insert(schema.outbox).values({ runId: (run as Run).id, topic: TOPIC_RUN });
      return run as Run;
    });
  }

  /** Undispatched messages, oldest first; FOR UPDATE SKIP LOCKED lets several dispatchers run side by side. */
  async claimOutbox(limit = 20): Promise<{ id: number; runId: string }[]> {
    return this.db.transaction(async (tx) => {
      const rows = await tx
        .select({ id: schema.outbox.id, runId: schema.outbox.runId })
        .from(schema.outbox)
        .where(isNull(schema.outbox.dispatchedAt))
        .orderBy(asc(schema.outbox.id))
        .limit(limit)
        .for("update", { skipLocked: true });
      return rows;
    });
  }

  async markDispatched(id: number): Promise<void> {
    await this.db.update(schema.outbox).set({ dispatchedAt: sql`now()` }).where(eq(schema.outbox.id, id));
  }

  /**
   * Called at the start of every attempt (Hatchet retries call it again). A finished run is not started again: the
   * outbox delivers at least once, so the same run id can arrive twice; the second delivery finds nothing to do.
   */
  async start(id: string): Promise<Run | undefined> {
    const [r] = await this.db
      .update(schema.runs)
      .set({ state: "running", startedAt: sql`now()`, attempts: sql`${schema.runs.attempts} + 1` })
      .where(and(eq(schema.runs.id, id), inArray(schema.runs.state, ["queued", "running"])))
      .returning();
    return r;
  }

  async finish(id: string, f: FinishedRun): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.delete(schema.steps).where(eq(schema.steps.runId, id));
      if (f.steps.length) await tx.insert(schema.steps).values(f.steps.map((s) => ({ ...s, runId: id })));
      await tx
        .update(schema.runs)
        .set({
          state: "succeeded",
          finishedAt: sql`now()`,
          agentStatus: f.agentStatus,
          success: f.success,
          reason: f.reason,
          costUsd: f.costUsd,
          inputTokens: f.inputTokens,
          outputTokens: f.outputTokens,
          modelLatencyMs: f.modelLatencyMs,
        })
        .where(eq(schema.runs.id, id));
    });
  }

  /** The task itself failed (browser crash, site down) after its retries; the agent's own failures are `finish`. */
  async fail(id: string, reason: string): Promise<void> {
    await this.db.update(schema.runs).set({ state: "failed", finishedAt: sql`now()`, reason }).where(eq(schema.runs.id, id));
  }

  async list(limit = 50): Promise<Run[]> {
    return this.db.select().from(schema.runs).orderBy(desc(schema.runs.createdAt), desc(schema.runs.id)).limit(limit);
  }

  async get(id: string): Promise<{ run: Run; steps: Step[] } | undefined> {
    const [run] = await this.db.select().from(schema.runs).where(eq(schema.runs.id, id));
    if (!run) return undefined;
    const st = await this.db.select().from(schema.steps).where(eq(schema.steps.runId, id)).orderBy(asc(schema.steps.n));
    return { run, steps: st };
  }

  /** Per model: runs, successes, cost, mean model latency. */
  async modelStats() {
    return this.db
      .select({
        model: schema.runs.model,
        runs: sql<number>`count(*)::int`,
        succeeded: sql<number>`count(*) filter (where ${schema.runs.success})::int`,
        costUsd: sql<number>`coalesce(sum(${schema.runs.costUsd}), 0)::float`,
        meanLatencyMs: sql<number>`coalesce(avg(${schema.runs.modelLatencyMs}), 0)::float`,
      })
      .from(schema.runs)
      .where(eq(schema.runs.state, "succeeded"))
      .groupBy(schema.runs.model);
  }
}
