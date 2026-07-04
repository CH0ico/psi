#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RED='\033[0;31m'
GREEN='\033[0;32m'
CYAN='\033[0;36m'
NC='\033[0m'

echo -e "${CYAN}========================================${NC}"
echo -e "${CYAN}  Adaptive PSI - Build All Engines${NC}"
echo -e "${CYAN}========================================${NC}"
echo ""

ENGINES=("VOLE-PSI" "APSI" "SecretFlow (ECDH/KKRT/RR22)")
SCRIPTS=("build_volepsi_docker.sh" "build_apsi_docker.sh" "build_secretflow_psi_docker.sh")
FAILED=()

for i in "${!ENGINES[@]}"; do
  engine="${ENGINES[$i]}"
  script="${SCRIPTS[$i]}"
  echo -e "${CYAN}>>> Building ${engine} (${script})${NC}"
  echo ""

  if bash "$ROOT/scripts/$script"; then
    echo -e "${GREEN}>>> ${engine} build SUCCESS${NC}"
  else
    echo -e "${RED}>>> ${engine} build FAILED${NC}"
    FAILED+=("$engine")
  fi
  echo ""
done

echo -e "${CYAN}========================================${NC}"
if [ ${#FAILED[@]} -eq 0 ]; then
  echo -e "${GREEN}  All engines built successfully!${NC}"
else
  echo -e "${RED}  Failed: ${FAILED[*]}${NC}"
fi
echo -e "${CYAN}========================================${NC}"
