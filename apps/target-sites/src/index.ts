// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
export * from "./episode.ts";
export * from "./session.ts";
export * from "./app.ts";
export type { Split } from "./wording.ts";
export { POOLS } from "./wording.ts";
import { QUIZ } from "./wording.ts";
/** Held-out quiz texts, for the leak test of the agent's code. */
export const QUIZ_HELDOUT_FOR_TESTS: string[] = QUIZ.heldout.flatMap((q) => [q.q, ...q.a]);
export const QUIZ_TRAIN_FOR_TESTS: string[] = QUIZ.common.flatMap((q) => [q.q, ...q.a]);
/** Test-split quiz texts, for the same leak test. */
export const QUIZ_TEST_FOR_TESTS: string[] = QUIZ.test.flatMap((q) => [q.q, ...q.a]);
/** Test v2 quiz texts. */
export const QUIZ_TEST2_FOR_TESTS: string[] = QUIZ.test2.flatMap((q) => [q.q, ...q.a]);
/** Test v3 quiz texts. */
export const QUIZ_TEST3_FOR_TESTS: string[] = QUIZ.test3.flatMap((q) => [q.q, ...q.a]);
export const QUIZ_TEST4_FOR_TESTS: string[] = QUIZ.test4.flatMap((q) => [q.q, ...q.a]);
