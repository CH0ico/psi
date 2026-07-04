#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
mkdir -p "$ROOT/third_party"
cd "$ROOT/third_party"

if [ ! -d volepsi ]; then
  # The original Visa-Research repository is archived and points to ladnir/volepsi.
  git clone --depth 1 https://github.com/ladnir/volepsi.git
fi

if [ ! -d APSI ]; then
  git clone --depth 1 https://github.com/microsoft/APSI.git
fi

cat <<MSG
Fetched dependencies under third_party/:
  - third_party/volepsi
  - third_party/APSI
Next:
  scripts/build_volepsi.sh
  scripts/build_apsi_with_vcpkg.sh /path/to/vcpkg
MSG
