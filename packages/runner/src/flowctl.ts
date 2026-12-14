// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { flowHash, freeze, readLock, rollback } from "./version.ts";

const [cmd, ...rest] = process.argv.slice(2);
switch (cmd) {
  case "hash": {
    const h = flowHash();
    const lock = readLock();
    console.log(`${h}${h === lock.active ? " (active, frozen)" : ` (active is ${lock.active || "none"})`}`);
    if (rest.includes("--check") && h !== lock.active) {
      console.error("the code in the tree is not the frozen flow: run `pnpm flow:freeze` (and re-run the evals) or roll back");
      process.exit(1);
    }
    break;
  }
  case "freeze":
    console.log(`frozen ${freeze(rest.join(" ") || "frozen").hash}`);
    break;
  case "rollback": {
    const v = rollback(undefined, rest[0]);
    console.log(`active version is now ${v.hash} (${v.note}, frozen ${v.frozenAt})`);
    break;
  }
  default:
    console.error("usage: flowctl hash | freeze [note] | rollback [hash]");
    process.exit(2);
}
