#!/usr/bin/env bash
set -euo pipefail
if [ "$#" -lt 1 ]; then
  echo "Usage: $0 /path/to/vcpkg [triplet]" >&2
  exit 2
fi
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VCPKG_ROOT="$1"
TRIPLET="${2:-x64-linux}"
cd "$ROOT/third_party/APSI"

# APSI recommends vcpkg; HEXL is beneficial on many x86 servers for SEAL arithmetic.
"$VCPKG_ROOT/vcpkg" install --recurse "seal[no-throw-tran,hexl]:$TRIPLET" "kuku:$TRIPLET" "log4cplus:$TRIPLET" "cppzmq:$TRIPLET" "flatbuffers:$TRIPLET" "jsoncpp:$TRIPLET" "tclap:$TRIPLET"
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_TOOLCHAIN_FILE="$VCPKG_ROOT/scripts/buildsystems/vcpkg.cmake" \
  -DVCPKG_TARGET_TRIPLET="$TRIPLET" \
  -DAPSI_BUILD_CLI=ON -DAPSI_BUILD_TESTS=OFF
cmake --build build -j"$(nproc 2>/dev/null || sysctl -n hw.ncpu || echo 4)"
cat <<MSG
APSI build complete. Find sender/receiver CLI binaries under third_party/APSI/build, then export:
  export APSI_SENDER=/path/to/sender_cli_or_sender
  export APSI_RECEIVER=/path/to/receiver_cli_or_receiver
MSG
