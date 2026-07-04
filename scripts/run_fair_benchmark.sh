#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

OUT_DIR="${1:-runs/fair_benchmark}"

REPEATS="${REPEATS:-3}"
THREADS="${THREADS:-4}"
PROTOCOLS="${PROTOCOLS:-volepsi,ecdh,kkrt,rr22,apsi}"
SCENARIOS="${SCENARIOS:-balanced,unbalanced}"
SKIP_BALANCED_APSI="${SKIP_BALANCED_APSI:-1}"

BALANCED_LEFT="${BALANCED_LEFT:-10000}"
BALANCED_RIGHT="${BALANCED_RIGHT:-10000}"
BALANCED_INTERSECTION="${BALANCED_INTERSECTION:-1000}"
BALANCED_SEED="${BALANCED_SEED:-20260625}"

UNBALANCED_LEFT="${UNBALANCED_LEFT:-100000}"
UNBALANCED_RIGHT="${UNBALANCED_RIGHT:-10000}"
UNBALANCED_INTERSECTION="${UNBALANCED_INTERSECTION:-1000}"
UNBALANCED_SEED="${UNBALANCED_SEED:-20260626}"

PYTHON="${PYTHON:-.venv/bin/python}"
ADAPTIVE_PSI="${ADAPTIVE_PSI:-.venv/bin/adaptive-psi}"

ARGS=(
  scripts/run_adaptive_cli_benchmark.py
  --output-dir "$OUT_DIR"
  --repeats "$REPEATS"
  --threads "$THREADS"
  --protocols "$PROTOCOLS"
  --scenarios "$SCENARIOS"
  --adaptive-psi "$ADAPTIVE_PSI"
  --balanced-left "$BALANCED_LEFT"
  --balanced-right "$BALANCED_RIGHT"
  --balanced-intersection "$BALANCED_INTERSECTION"
  --balanced-seed "$BALANCED_SEED"
  --unbalanced-left "$UNBALANCED_LEFT"
  --unbalanced-right "$UNBALANCED_RIGHT"
  --unbalanced-intersection "$UNBALANCED_INTERSECTION"
  --unbalanced-seed "$UNBALANCED_SEED"
)

if [[ "$SKIP_BALANCED_APSI" == "1" || "$SKIP_BALANCED_APSI" == "true" ]]; then
  ARGS+=(--skip-balanced-apsi)
fi

"$PYTHON" "${ARGS[@]}"

echo "raw results: $OUT_DIR/results/raw_results.jsonl"
echo "report: $OUT_DIR/ADAPTIVE_CLI_BENCHMARK_REPORT.md"
echo "summary csv: $OUT_DIR/benchmark_summary.csv"
echo "commands: $OUT_DIR/results/commands.log"
