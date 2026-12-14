#!/usr/bin/env bash
# Records the frozen flow's model runs, test v4 first (the release benchmark), then the development split.
# Test v1, v2 and v3 are not rerun: their first runs are frozen in evals/test*/first_run and they were studied since.
# Resumable: every model answer is a cassette, so a rerun after a crash replays what was already recorded.
set -euo pipefail
cd "$(dirname "$0")/.."
export FLOWPILOT_RECORD=1
MODELS=("ollama/qwen2.5:3b-instruct" "ollama/llama3.2:3b")
step() { echo "== $(date +%H:%M:%S) $*"; pnpm -s eval "$@"; }
for split in train heldout test4; do step flows --split "$split" --model rules; step screens --split "$split" --model rules; done
for split in test4 heldout; do
  for m in "${MODELS[@]}"; do step flows --split "$split" --model "$m"; done
  for m in "${MODELS[@]}"; do step screens --split "$split" --model "$m"; done
  step judge --split "$split" --model "${MODELS[0]}" --judge "${MODELS[1]}"
  step judge --split "$split" --model "${MODELS[1]}" --judge "${MODELS[0]}"
  step compare --split "$split"
done
echo "== $(date +%H:%M:%S) done"
