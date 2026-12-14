// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { Repo, type Db } from "./repo.ts";
import * as schema from "./schema.ts";

export const MIGRATIONS = fileURLToPath(new URL("../drizzle", import.meta.url));

/** Postgres compiled to WebAssembly, in memory: the same schema and migrations as production, for tests. */
export async function memoryRepo(): Promise<{ repo: Repo; close: () => Promise<void> }> {
  const client = new PGlite();
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: MIGRATIONS });
  return { repo: new Repo(db as unknown as Db), close: () => client.close() };
}
