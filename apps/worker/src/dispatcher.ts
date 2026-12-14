// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
/** Moves outbox messages written by the API into Hatchet. Several dispatchers may run: claims skip locked rows. */
import type { Repo } from "@flowpilot/db";

export async function dispatchOnce(repo: Repo, enqueue: (runId: string) => Promise<void>): Promise<number> {
  const msgs = await repo.claimOutbox(20);
  let n = 0;
  for (const m of msgs) {
    await enqueue(m.runId);
    await repo.markDispatched(m.id);
    n++;
  }
  return n;
}

if (process.argv[1]?.endsWith("dispatcher.ts")) {
  const { connect } = await import("@flowpilot/db");
  const { runTask } = await import("./hatchet-worker.ts");
  const { repo } = connect(process.env.DATABASE_URL ?? "postgres://flowpilot:flowpilot-local@127.0.0.1:5472/flowpilot");
  for (;;) {
    const n = await dispatchOnce(repo, async (runId) => {
      await runTask.runNoWait({ runId });
    });
    if (n) console.log(`dispatched ${n}`);
    await new Promise((r) => setTimeout(r, 1000));
  }
}
