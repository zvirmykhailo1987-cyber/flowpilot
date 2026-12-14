// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { Repo, type Db } from "./repo.ts";
import * as schema from "./schema.ts";

/** Postgres over TCP: Supabase, the Docker container of compose.yaml, or Hyperdrive's connection string on Workers. */
export function connect(url: string, opts: { max?: number } = {}): { repo: Repo; close: () => Promise<void> } {
  const sql = postgres(url, { max: opts.max ?? 5, prepare: false });
  const db = drizzle(sql, { schema }) as unknown as Db;
  return { repo: new Repo(db), close: () => sql.end() };
}

export async function migrateUrl(url: string, migrationsFolder: string): Promise<void> {
  const sql = postgres(url, { max: 1 });
  await migrate(drizzle(sql), { migrationsFolder });
  await sql.end();
}
