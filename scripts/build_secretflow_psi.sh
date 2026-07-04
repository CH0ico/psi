#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PSI_ROOT="${SECRETFLOW_PSI_SOURCE:-$ROOT/third_party/psi}"
DEFAULT_BAZELISK="$ROOT/.tools/bin/bazelisk"
if [[ -n "${BAZELISK:-}" ]]; then
  BAZELISK="$BAZELISK"
elif [[ -x "$DEFAULT_BAZELISK" ]]; then
  BAZELISK="$DEFAULT_BAZELISK"
else
  BAZELISK="$(command -v bazelisk || true)"
fi
BUILD_TARGET="${SECRETFLOW_PSI_TARGET:-//psi/apps/psi_launcher:main}"
JOBS="${SECRETFLOW_PSI_BUILD_JOBS:-2}"
CPU_SET="${SECRETFLOW_PSI_BUILD_CPUS:-0-3}"
BAZEL_MEMORY_MB="${SECRETFLOW_PSI_BUILD_MEMORY_MB:-4096}"
JVM_XMX_MB="${SECRETFLOW_PSI_BUILD_JVM_XMX_MB:-2048}"
MIN_AVAILABLE_KB="${SECRETFLOW_PSI_MIN_AVAILABLE_KB:-3145728}"
LOG_DIR="$ROOT/runs/build_logs"
LOG_FILE="$LOG_DIR/secretflow_psi_build.log"
LOCAL_NASM_DIR="$ROOT/.tools/nasm/usr/bin"

if [[ ! -d "$PSI_ROOT/.git" ]]; then
  echo "SecretFlow PSI source not found: $PSI_ROOT" >&2
  echo "Clone it with: git clone https://github.com/secretflow/psi.git $PSI_ROOT" >&2
  exit 2
fi

if [[ ! -x "$BAZELISK" ]]; then
  echo "Bazelisk not found or not executable." >&2
  echo "Install it to $DEFAULT_BAZELISK or make bazelisk available in PATH." >&2
  exit 2
fi

mkdir -p "$LOG_DIR" "$PSI_ROOT/bin"
: > "$LOG_FILE"

if [[ -x "$LOCAL_NASM_DIR/nasm" ]]; then
  export PATH="$LOCAL_NASM_DIR:$PATH"
fi

echo "SecretFlow PSI constrained build"
echo "  source: $PSI_ROOT"
echo "  target: $BUILD_TARGET"
echo "  jobs: $JOBS"
echo "  CPU affinity: $CPU_SET"
echo "  Bazel scheduler memory: ${BAZEL_MEMORY_MB} MB"
echo "  Bazel JVM max heap: ${JVM_XMX_MB} MB"
echo "  watchdog minimum MemAvailable: $((MIN_AVAILABLE_KB / 1024)) MB"
echo "  assembler: $(command -v nasm || command -v yasm || echo '<missing>')"
echo "  log: $LOG_FILE"

build_command=(
  "$BAZELISK"
  "--batch"
  "--host_jvm_args=-Xmx${JVM_XMX_MB}m"
  "--host_jvm_args=-XX:MaxMetaspaceSize=512m"
  build
  "$BUILD_TARGET"
  -c
  opt
  "--jobs=$JOBS"
  "--local_resources=cpu=$JOBS"
  "--local_resources=memory=$BAZEL_MEMORY_MB"
  "--local_resources=io=1"
  "--loading_phase_threads=2"
  "--show_progress_rate_limit=10"
)

if [[ -d "$LOCAL_NASM_DIR" ]]; then
  build_command+=("--sandbox_add_mount_pair=$LOCAL_NASM_DIR")
fi

(
  cd "$PSI_ROOT"
  exec setsid taskset -c "$CPU_SET" ionice -c 2 -n 7 nice -n 10 \
    "${build_command[@]}"
) > "$LOG_FILE" 2>&1 &
build_pid=$!

tail -n +1 -f --pid="$build_pid" "$LOG_FILE" &
tail_pid=$!

cleanup() {
  kill "$tail_pid" 2>/dev/null || true
}
trap cleanup EXIT

low_memory_samples=0
while kill -0 "$build_pid" 2>/dev/null; do
  available_kb="$(
    awk '/^MemAvailable:/ { print $2; exit }' /proc/meminfo
  )"
  if (( available_kb < MIN_AVAILABLE_KB )); then
    low_memory_samples=$((low_memory_samples + 1))
  else
    low_memory_samples=0
  fi

  if (( low_memory_samples >= 3 )); then
    echo
    echo "Stopping build: MemAvailable stayed below $((MIN_AVAILABLE_KB / 1024)) MB." >&2
    kill -TERM -- "-$build_pid" 2>/dev/null || true
    sleep 3
    kill -KILL -- "-$build_pid" 2>/dev/null || true
    wait "$build_pid" 2>/dev/null || true
    exit 137
  fi
  sleep 2
done

set +e
wait "$build_pid"
build_rc=$?
set -e
wait "$tail_pid" 2>/dev/null || true

if (( build_rc != 0 )); then
  echo "SecretFlow PSI build failed with exit code $build_rc." >&2
  echo "See: $LOG_FILE" >&2
  exit "$build_rc"
fi

built_binary="$PSI_ROOT/bazel-bin/psi/apps/psi_launcher/main"
installed_binary="$PSI_ROOT/bin/psi"
if [[ ! -x "$built_binary" ]]; then
  echo "Build completed but binary was not found: $built_binary" >&2
  exit 1
fi

cp -f "$built_binary" "$installed_binary"
chmod +x "$installed_binary"

echo
echo "SecretFlow PSI build complete."
echo "Binary: $installed_binary"
echo "Export:"
echo "  export SECRETFLOW_PSI_BIN=\"$installed_binary\""
