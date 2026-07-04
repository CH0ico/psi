#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TRIPLET=x64-linux

echo "=== APSI Docker Build ==="
echo "ROOT:    $ROOT"
echo "TRIPLET: $TRIPLET"

# Ensure vcpkg cache is pre-cloned
if [ ! -d "$ROOT/.cache/vcpkg/.git" ]; then
  echo "=== Pre-cloning vcpkg to $ROOT/.cache/vcpkg ==="
  mkdir -p "$ROOT/.cache"
  if git clone https://github.com/microsoft/vcpkg.git "$ROOT/.cache/vcpkg" 2>/dev/null; then
    echo "vcpkg cloned successfully."
  else
    echo "WARNING: Failed to clone vcpkg. Please clone it manually:"
    echo "  git clone https://github.com/microsoft/vcpkg.git $ROOT/.cache/vcpkg"
    exit 1
  fi
fi

# Write the container script to a temp file to avoid complex bash escaping
INNER_SCRIPT=$(mktemp)
cat > "$INNER_SCRIPT" << 'INNER_EOF'
#!/usr/bin/env bash
set -euo pipefail
TRIPLET=x64-linux

echo '=== Installing system dependencies ==='
apt-get update -qq && apt-get install -y -qq \
  cmake build-essential git pkg-config curl zip unzip tar python3 \
  libtool autoconf automake ninja-build \
  libzmq3-dev
rm -rf /var/lib/apt/lists/*

echo '=== Bootstrapping vcpkg ==='
cd /build/vcpkg
# Force HTTP/1.1 to avoid OrbStack HTTP/2 stream issues with GitHub
export CURL_CMD="curl --http1.1 -L"
./bootstrap-vcpkg.sh -disableMetrics

echo '=== Installing APSI dependencies via vcpkg ==='

# APSI also needs zeromq + cppzmq (C++ bindings)
echo '--- Installing zeromq + cppzmq ---'
./vcpkg install "zeromq:${TRIPLET}" || echo 'WARNING: zeromq install failed'
./vcpkg install "cppzmq:${TRIPLET}" || echo 'WARNING: cppzmq install failed'

echo '--- Installing critical packages (seal, kuku) ---'
for i in 1 2 3; do
  echo "vcpkg critical deps install attempt $i/3..."
  err=0
  ./vcpkg install "seal[no-throw-tran,hexl]:${TRIPLET}" || err=1
  ./vcpkg install "kuku:${TRIPLET}" || err=1
  if [ $err -eq 0 ]; then
    echo 'Critical vcpkg packages installed successfully.'
    break
  fi
  if [ $i -eq 3 ]; then
    echo 'APSI deps download failed after 3 attempts. Check Docker network connectivity.'
    exit 1
  fi
  echo "vcpkg install failed, retrying in 10s..."
  sleep 10
done

# Install non-critical packages (ok to fail)
echo '--- Installing non-critical packages ---'
./vcpkg install "log4cplus:${TRIPLET}" || echo 'WARNING: log4cplus install failed, continuing...'
./vcpkg install "flatbuffers:${TRIPLET}" || echo 'WARNING: flatbuffers install failed, continuing...'
./vcpkg install "jsoncpp:${TRIPLET}" || echo 'WARNING: jsoncpp install failed, continuing...'
./vcpkg install "tclap:${TRIPLET}" || echo 'WARNING: tclap install failed, continuing...'

echo '=== Building APSI ==='
cd /build/APSI
# SEAL/Kuku version pin: vcpkg installs newer versions than APSI CMakeLists.txt requires
# Relax all version requirements by removing version numbers from find_package calls
grep -n 'find_package(SEAL\|find_package(Kuku' CMakeLists.txt
sed -i 's/find_package(SEAL [0-9.]\+ .* REQUIRED)/find_package(SEAL REQUIRED)/g' CMakeLists.txt
sed -i 's/find_package(Kuku [0-9.]\+ .* REQUIRED)/find_package(Kuku REQUIRED)/g' CMakeLists.txt
echo 'After patch:'
grep -n 'find_package(SEAL\|find_package(Kuku' CMakeLists.txt
rm -rf build
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_TOOLCHAIN_FILE=/build/vcpkg/scripts/buildsystems/vcpkg.cmake \
  -DVCPKG_TARGET_TRIPLET="${TRIPLET}" \
  -DAPSI_BUILD_CLI=ON -DAPSI_BUILD_TESTS=OFF
cmake --build build -j$(nproc)

echo '=== APSI BUILD COMPLETE ==='
echo 'Built binaries:'
find build -name 'sender*' -o -name 'receiver*' | head -20
INNER_EOF

echo "=== Running Docker build container ==="
docker run --rm \
  --platform linux/amd64 \
  --network host \
  --dns 8.8.8.8 --dns 8.8.4.4 \
  -e DEBIAN_FRONTEND=noninteractive \
  -v "$ROOT/third_party/APSI:/build/APSI" \
  -v "$ROOT/.cache/vcpkg:/build/vcpkg" \
  -v "$INNER_SCRIPT:/opt/build.sh:ro" \
  ubuntu:22.04 \
  bash /opt/build.sh

rm -f "$INNER_SCRIPT"
