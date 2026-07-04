# Adaptive PSI Platform

自适应隐私集合求交（Private Set Intersection）平台，支持多种 PSI 协议引擎，提供 Web 管理界面和命令行工具。

## 支持的协议引擎

| 引擎 | 协议 | 适用场景 | 运行方式 |
|------|------|----------|----------|
| **Local** | Python 纯实现 | 本地测试、开发调试 | 直接运行 |
| **VOLE-PSI** | 基于 VOLE 的高效 PSI | 平衡数据集 | Docker (x86 ELF) |
| **APSI** | 微软非对称 PSI | 不平衡数据集（一方大一方小） | Docker (x86 ELF) |
| **ECDH** | 椭圆曲线 Diffie-Hellman | 平衡数据集 | Docker (SecretFlow 镜像) |
| **KKRT** | 基于 OT 的高效 PSI | 平衡数据集 | Docker (SecretFlow 镜像) |
| **RR22** | 最新 RR22 协议 | 平衡数据集 | Docker (SecretFlow 镜像) |

> 所有引擎在 macOS (ARM64) / Linux (x86_64) / Windows (WSL2) 上均可使用。x86_64 引擎通过 Docker 模拟运行，对用户透明。

## 前置依赖

| 依赖 | 版本要求 | 用途 |
|------|----------|------|
| Node.js | ≥ 18 | 前端 + API 服务 |
| Python | ≥ 3.11 | PSI 核心运行时 |
| Docker | ≥ 20.10 | VOLE-PSI / APSI / SecretFlow 引擎容器 |

### 安装依赖

```bash
# macOS
brew install node python@3.11 docker

# Ubuntu / Debian
sudo apt install nodejs python3.11 python3.11-venv docker.io

# 安装 Python 依赖
pip3.11 install -r requirements.txt
```

## 快速开始

```bash
# 1. 克隆并进入项目
git clone <repo-url> adaptive-psi && cd adaptive-psi

# 2. 安装 Node 依赖
npm install

# 3. 安装 Python 依赖
pip3.11 install -r requirements.txt

# 4. 拉取 SecretFlow Docker 镜像（ECDH / KKRT / RR22）
bash scripts/build_secretflow_psi_docker.sh

# 5. 构建 VOLE-PSI 引擎（可选，需 Docker）
bash scripts/build_volepsi_docker.sh

# 6. 构建 APSI 引擎（可选，需 Docker）
bash scripts/build_apsi_docker.sh

# 7. 启动开发服务器
npm run dev
```

启动后访问 `http://localhost:5173` 即可使用 Web 界面。

## 引擎构建

### Local — 无需构建

纯 Python 实现，安装依赖后即可使用。

### SecretFlow (ECDH / KKRT / RR22) — Docker 镜像

```bash
bash scripts/build_secretflow_psi_docker.sh
```

从阿里云容器镜像仓库拉取预构建的 `secretflow/psi-anolis8` 镜像。网络环境要求能访问 `secretflow-registry.cn-hangzhou.cr.aliyuncs.com`。

### VOLE-PSI — Docker 内编译

```bash
bash scripts/build_volepsi_docker.sh
```

在 Docker x86_64 容器内编译 C++ 源码，产物输出到 `third_party/volepsi/out/build/linux/frontend/`。

### APSI — Docker 内编译

```bash
bash scripts/build_apsi_docker.sh
```

在 Docker x86_64 容器内通过 vcpkg + CMake 编译 Microsoft APSI，产物输出到 `third_party/APSI/build/bin/`。

### 一键全部构建

```bash
bash scripts/build_all_docker.sh
```

## Web 界面使用

1. 打开 `http://localhost:5173/tasks/new`
2. 填写左方/右方数据文件路径（如 `examples/left.csv`、`examples/right.csv`）
3. 设置关键列（如 `name`）
4. 选择引擎（Local / VOLE-PSI / APSI / ECDH / KKRT / RR22）
5. 开启「本地自动配对」或手动配置角色和端口
6. 提交任务，查看实时进度和交集结果

## 命令行使用

```bash
# Local 协议（单方模拟两方）
PYTHONPATH=src python3.11 -m adaptive_psi.cli run examples/left.csv \
  --engine local --key-col name \
  --out /tmp/result.txt

# ECDH 协议（需两方分别启动）
# 终端 1 — Sender
PYTHONPATH=src python3.11 -m adaptive_psi.cli run examples/left.csv \
  --engine ecdh --role sender --key-col name \
  --host 127.0.0.1 --port 20000 \
  --peer-input examples/right.csv \
  --out /tmp/sender_ecdh.txt

# 终端 2 — Receiver
PYTHONPATH=src python3.11 -m adaptive_psi.cli run examples/right.csv \
  --engine ecdh --role receiver --key-col name \
  --host 127.0.0.1 --port 20000 \
  --peer-input examples/left.csv \
  --out /tmp/receiver_ecdh.txt
```

## 项目结构

```
adaptive-psi-platform/
├── api/               # Express API 服务
│   ├── routes/        # REST API 路由
│   └── services/      # 任务执行器、PSI 引擎调度
├── configs/           # 运行时配置
│   ├── default.yaml   # 默认配置（引擎参数、二进制路径）
│   └── apsi_params/   # APSI 加密参数文件
├── examples/          # 示例数据
│   ├── left.csv       # 左方数据集 (68,884 行)
│   └── right.csv      # 右方数据集 (264 行)
├── scripts/           # 构建脚本 + Docker wrapper
│   ├── build_all_docker.sh
│   ├── build_volepsi_docker.sh
│   ├── build_apsi_docker.sh
│   ├── build_secretflow_psi_docker.sh
│   ├── volepsi-frontend      # VOLE-PSI Docker wrapper
│   ├── apsi-sender           # APSI sender Docker wrapper
│   ├── apsi-receiver         # APSI receiver Docker wrapper
│   └── secretflow-psi        # SecretFlow Docker wrapper
├── src/                # 前端 React 应用
│   ├── pages/          # 页面组件
│   ├── components/     # 通用组件
│   ├── stores/         # Zustand 状态管理
│   └── types/          # TypeScript 类型定义
├── src/adaptive_psi/   # Python PSI 核心库
│   ├── cli.py          # 命令行入口
│   ├── config.py       # 配置加载
│   └── engines/        # 各协议引擎实现
│       ├── local.py
│       ├── volepsi.py
│       ├── apsi.py
│       └── secretflow.py
├── third_party/        # 第三方二进制产物（git ignored）
│   ├── volepsi/
│   ├── APSI/
│   └── psi/
└── docs/               # 文档
    └── BUILD_GUIDE.md  # 构建详细指南
```

## 配置

编辑 `configs/default.yaml` 调整引擎参数：

```yaml
# SecretFlow 引擎
secretflow:
  backend: "auto"          # auto: 优先本地，回退 Docker；docker: 强制 Docker
  default_protocol: "ecdh" # ecdh / kkrt / rr22

# APSI 引擎
apsi:
  params_file: "configs/apsi_params/query_2048.json"
```

环境变量也可覆盖二进制路径：

```bash
export VOLEPSI_FRONTEND=./scripts/volepsi-frontend
export APSI_SENDER=./scripts/apsi-sender
export APSI_RECEIVER=./scripts/apsi-receiver
```

## 平台兼容性

| 平台 | Local | VOLE-PSI | APSI | ECDH/KKRT/RR22 |
|------|:-----:|:--------:|:----:|:--------------:|
| macOS ARM64 | 原生 | Docker x86 | Docker x86 | Docker |
| macOS x86_64 | 原生 | Docker | Docker | Docker |
| Linux x86_64 | 原生 | 原生 ELF 可用 | 原生 ELF 可用 | Docker |
| Linux ARM64 | 原生 | Docker x86 | Docker x86 | Docker |
| Windows (WSL2) | 原生 | Docker x86 | Docker x86 | Docker |

> 在 Linux x86_64 上，可将 `configs/default.yaml` 中的二进制路径指向 `third_party/` 下的原生 ELF，跳过 Docker 直接运行以获得最佳性能。
