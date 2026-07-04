#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VOLEPSI_DIR="$ROOT/third_party/volepsi"

if [ ! -d "$VOLEPSI_DIR" ]; then
    echo "Error: volepsi source directory not found at $VOLEPSI_DIR"
    exit 1
fi

mkdir -p "$VOLEPSI_DIR/out"

docker run --rm \
    --platform linux/amd64 \
    -v "$VOLEPSI_DIR:/build/volepsi" \
    ubuntu:22.04 \
    bash -c '
        set -euo pipefail
        apt-get update -qq
        apt-get install -y -qq cmake build-essential git libboost-all-dev python3
        cd /build/volepsi
        python3 build.py -DVOLE_PSI_ENABLE_BOOST=ON -DCMAKE_BUILD_TYPE=Release
    '

echo ""
echo "============================================"
echo "  VOLE-PSI build completed successfully!"
echo "  Binary: $VOLEPSI_DIR/out/"
echo "============================================"
