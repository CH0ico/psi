#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT/third_party/volepsi"
# Networking support is needed for real two-party PSI over sockets.
python3 build.py -DVOLE_PSI_ENABLE_BOOST=ON -DCMAKE_BUILD_TYPE=Release
cat <<MSG
volepsi build complete. Locate the frontend binary, then export e.g.:
  export VOLEPSI_FRONTEND=$ROOT/third_party/volepsi/out/build/linux/frontend
Run your binary with --help and, if needed, edit configs/default.yaml templates.
MSG
