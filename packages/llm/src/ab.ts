// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { sha256 } from "./hash.ts";

export interface Arm {
  name: string;
  model: string;
  weight: number;
}

/** Deterministic assignment: the same unit (a run, a user) always lands in the same arm, with the weights given. */
export function assignArm(unitId: string, arms: Arm[]): Arm {
  const total = arms.reduce((n, a) => n + a.weight, 0);
  if (!arms.length || total <= 0) throw new Error("no arm with a positive weight");
  const bucket = Number.parseInt(sha256(unitId).slice(0, 8), 16) % total;
  let acc = 0;
  for (const a of arms) {
    acc += a.weight;
    if (bucket < acc) return a;
  }
  return arms[arms.length - 1] as Arm;
}
