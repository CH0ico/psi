# Adaptive PSI 引擎构建指南

## 环境要求
- Docker Desktop (macOS/Windows/Linux)
- 磁盘空间: ≥ 20 GB
- 内存: ≥ 8 GB (推荐 16 GB)
- 网络: 可访问 GitHub

## 一键构建（推荐）
```bash
bash scripts/build_all_docker.sh
```

会依次编译 VOLE-PSI、APSI、SecretFlow PSI。

## 独立构建

### VOLE-PSI（平衡数据集 PSI）
```bash
bash scripts/build_volepsi_docker.sh
```
- 编译时间: ~3 分钟
- 产物: `third_party/volepsi/out/build/linux/frontend/frontend` (ELF x86-64, ~7 MB)

### APSI（微软非对称 PSI / HE-PSI）
```bash
bash scripts/build_apsi_docker.sh
```
- 编译时间: ~20 分钟（SEAL 同态加密库较大）
- 产物: `third_party/APSI/build/cli/sender` + `receiver` (ELF x86-64)
- 依赖 vcpkg，首次构建会自动 clone 到 `.cache/vcpkg/`

### SecretFlow PSI（ECDH / KKRT / RR22）
```bash
bash scripts/build_secretflow_psi_docker.sh
```
- 编译时间: ~30 分钟（Bazel 首次需下载工具链）
- 产物: `third_party/psi/bin/psi` (ELF x86-64)
- 内存: Bazel 构建需 ≥ 8 GB

## 构建产物总览

| 引擎 | 二进制路径 | 大小 |
|------|-----------|------|
| VOLE-PSI | third_party/volepsi/out/build/linux/frontend/frontend | ~7 MB |
| APSI | third_party/APSI/build/cli/sender | ~5 MB |
| APSI | third_party/APSI/build/cli/receiver | ~3 MB |
| SecretFlow | third_party/psi/bin/psi | ~20 MB |

## 环境变量配置

构建完成后，设置以下环境变量：

```bash
# VOLE-PSI
export VOLEPSI_FRONTEND="$PWD/third_party/volepsi/out/build/linux/frontend/frontend"

# APSI
export APSI_SENDER="$PWD/third_party/APSI/build/cli/sender"
export APSI_RECEIVER="$PWD/third_party/APSI/build/cli/receiver"

# SecretFlow (ECDH/KKRT/RR22)
export SECRETFLOW_PSI_BIN="$PWD/third_party/psi/bin/psi"
```

或在 `configs/default.yaml` 中配置路径。

## 常见问题

### Q: macOS ARM64 能直接编译吗？
不能。所有三个引擎依赖 x86 专属 SIMD 指令集（SSE/AES-NI），必须在 Docker 中模拟 x86_64 编译。

### Q: vcpkg clone 失败？
手动 clone vcpkg：
```bash
git clone https://github.com/microsoft/vcpkg.git .cache/vcpkg
```

### Q: Docker 内存不足？
- 减小 Bazel `--jobs=1`
- 关闭其他应用释放内存
- 或逐引擎构建而非一键构建

### Q: 只想验证 Web 平台功能？
使用 Local 引擎即可，无需编译任何二进制。见 [PROTOCOL_IMPLEMENTATION.md](PROTOCOL_IMPLEMENTATION.md)。
