// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir

/** No usable answer: replay-only miss, unreachable provider, HTTP error, refusal, truncation, malformed body. */
export class ModelUnavailable extends Error {
  constructor(
    message: string,
    /** True when the provider may have billed the call (a timeout after sending, a truncated answer). */
    readonly billed = false,
  ) {
    super(message);
    this.name = "ModelUnavailable";
  }
}

/** The call was refused before it was sent: its worst case would pass the spend cap. */
export class SpendCapExceeded extends Error {
  constructor(
    readonly spentUsd: number,
    readonly worstCaseUsd: number,
    readonly capUsd: number,
  ) {
    super(`spend cap: spent ${spentUsd.toFixed(6)} + worst case ${worstCaseUsd.toFixed(6)} > cap ${capUsd.toFixed(6)} USD`);
    this.name = "SpendCapExceeded";
  }
}
