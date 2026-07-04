#!/usr/bin/env bash
set -euo pipefail
# SecretFlow PSI launcher setup (Docker-based)
# Pulls the prebuilt Docker image from Alibaba Cloud registry.
# No compilation needed — the engine's backend: auto handles everything.

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
IMAGE="secretflow-registry.cn-hangzhou.cr.aliyuncs.com/secretflow/psi-anolis8:latest"

echo "============================================"
echo " Setting up SecretFlow PSI (Docker)"
echo "============================================"

if ! command -v docker &>/dev/null; then
  echo "ERROR: Docker is not installed." >&2
  exit 1
fi

echo "Pulling Docker image..."
docker pull "$IMAGE"

echo ""
echo "============================================"
echo " SecretFlow PSI (ECDH/KKRT/RR22) ready via Docker"
echo " Image: $IMAGE"
echo "============================================"
echo ""
echo "Usage:"
echo "  python3.11 -m adaptive_psi.cli run input.txt \\"
echo "    --engine ecdh --role sender --host 127.0.0.1 --port 20000 \\"
echo "    --peer-input peer.txt"
