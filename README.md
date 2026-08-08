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
| Python | ≥ 3.10，推荐 3.11/3.12 | PSI 核心运行时 |
| Docker | ≥ 20.10 | VOLE-PSI / APSI / SecretFlow 引擎容器 |

### 安装依赖

```bash
# macOS
brew install node python@3.11 docker

# Ubuntu / Debian
sudo apt install nodejs python3.11 python3.11-venv docker.io

# 安装 Python 依赖（venv 方式）
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -U pip
pip install -e ".[dev]"

# 或者使用 Conda
conda create -n adaptive-psi python=3.11 -y
conda activate adaptive-psi
python -m pip install -U pip
pip install -e ".[dev]"
```

## 快速开始

```bash
# 1. 克隆并进入项目
git clone <repo-url> adaptive-psi && cd adaptive-psi

# 2. 安装 Node 依赖
npm ci

# 3. 安装 Python 依赖（venv）
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -U pip
pip install -e ".[dev]"

# 也可以使用 Conda
# conda create -n adaptive-psi python=3.11 -y
# conda activate adaptive-psi
# python -m pip install -U pip
# pip install -e ".[dev]"

# 4. 拉取 SecretFlow Docker 镜像（ECDH / KKRT / RR22）
bash scripts/build_secretflow_psi_docker.sh

# 5. 构建 VOLE-PSI 引擎（可选，需 Docker）
bash scripts/build_volepsi_docker.sh

# 6. 构建 APSI 引擎（可选，需 Docker）
bash scripts/build_apsi_docker.sh

# 7. 启动开发服务器（自动检查 Python、启动 OrbStack/Docker，并启动前后端）
npm run dev
```

启动后访问 `http://localhost:5173` 即可使用 Web 界面。

## Web 平台部署

本项目的 Web 平台由两部分组成：

- React 前端：`npm run build` 后输出到 `dist/`
- Express API：`api/server.ts`，在 `NODE_ENV=production` 时会同时托管 `dist/` 静态页面和 `/api/*` 接口

因此生产部署时不需要单独启动 Vite，只需要启动 API 服务即可。

### 1. 获取代码

```bash
git clone https://github.com/Lst4r-max/adaptation-psi.git
cd adaptation-psi
git checkout web
```

如果网络需要代理，先执行：

```bash
export HTTP_PROXY=http://172.25.194.226:7897
export HTTPS_PROXY=http://172.25.194.226:7897
```

### 2. 安装系统依赖

Ubuntu / Debian / WSL2 推荐命令：

```bash
sudo apt update
sudo apt install -y git curl build-essential python3 python3-venv python3-pip nodejs npm docker.io
sudo usermod -aG docker "$USER"
newgrp docker
docker run --rm hello-world
```

如果系统自带 Node.js 版本低于 18，建议使用 NodeSource 安装 Node.js 22：

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
node -v
npm -v
```

### 3. 安装项目依赖

任选一种 Python 环境方式即可。Web 后端执行 Python 时优先读取 `PYTHON` 环境变量；如果没有设置，会自动尝试 `.venv/bin/python`，最后使用当前 `PATH` 中的 `python`。因此队友使用 Conda 环境也可以。

venv 方式：

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -U pip
pip install -e ".[dev]"
```

Conda 方式：

```bash
conda create -n adaptive-psi python=3.11 -y
conda activate adaptive-psi
python -m pip install -U pip
pip install -e ".[dev]"
```

Node 运行环境：

```bash
# Node 运行环境
npm ci
```

### 4. 构建外部 PSI 引擎

只使用 Local 引擎时可以跳过本步骤。要启用 APSI、VOLE-PSI、ECDH、KKRT、RR22，执行：

```bash
# SecretFlow PSI：提供 ECDH / KKRT / RR22
bash scripts/build_secretflow_psi_docker.sh

# VOLE-PSI：平衡集合规模推荐使用
bash scripts/build_volepsi_docker.sh

# APSI：非平衡集合规模推荐使用
bash scripts/build_apsi_docker.sh
```

APSI 的 Web 后端会按 query 规模自动选择参数：

| query 数量 | 参数文件 |
|------------|----------|
| `<= 2048` | `configs/apsi_params/query_2048.json` |
| `2049 - 4096` | `configs/apsi_params/query_4096.json` |
| `4097 - 5535` | `third_party/APSI/parameters/1M-5535.json` |
| `5536 - 11041` | `third_party/APSI/parameters/1M-11041.json` |

超过 `11041` 的 APSI query 建议改用 VOLE-PSI / KKRT，或补充更大的 APSI 官方参数文件。

### 5. 构建 Web 前端

```bash
npm run build
```

构建完成后会生成 `dist/` 目录。生产模式下 Express 会自动托管这个目录。

### 6. 启动生产服务

前台启动：

```bash
NODE_ENV=production \
PORT=3000 \
PYTHON="$PWD/.venv/bin/python" \
PYTHONPATH="$PWD/src" \
./node_modules/.bin/tsx api/server.ts
```

如果使用 Conda，先激活环境并把 `PYTHON` 指向 Conda Python：

```bash
conda activate adaptive-psi
NODE_ENV=production \
PORT=3000 \
PYTHON="$(which python)" \
PYTHONPATH="$PWD/src" \
./node_modules/.bin/tsx api/server.ts
```

访问地址：

```text
http://服务器IP:3000
```

健康检查：

```bash
curl http://127.0.0.1:3000/api/health
```

期望返回：

```json
{"success":true,"message":"ok"}
```

### 7. 使用 systemd 后台部署

假设项目部署在 `/opt/adaptive-psi-platform`：

```bash
sudo mkdir -p /opt
sudo cp -a "$PWD" /opt/adaptive-psi-platform
cd /opt/adaptive-psi-platform
sudo chown -R "$USER":"$USER" /opt/adaptive-psi-platform
```

创建 systemd 服务：

```bash
sudo tee /etc/systemd/system/adaptive-psi-web.service >/dev/null <<'EOF'
[Unit]
Description=Adaptive PSI Web Platform
After=network-online.target docker.service
Wants=network-online.target docker.service

[Service]
Type=simple
WorkingDirectory=/opt/adaptive-psi-platform
Environment=NODE_ENV=production
Environment=PORT=3000
Environment=PYTHON=/opt/adaptive-psi-platform/.venv/bin/python
Environment=PYTHONPATH=/opt/adaptive-psi-platform/src
ExecStart=/opt/adaptive-psi-platform/node_modules/.bin/tsx api/server.ts
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
```

如果部署时使用 Conda，把上面的 `Environment=PYTHON=...` 改成 Conda 环境中的 Python 绝对路径，例如：

```ini
Environment=PYTHON=/home/USER/miniconda3/envs/adaptive-psi/bin/python
```

启动并设置开机自启：

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now adaptive-psi-web
sudo systemctl status adaptive-psi-web
```

查看日志：

```bash
journalctl -u adaptive-psi-web -f
```

### 8. 使用 Nginx 反向代理

如果希望通过 `80` 端口访问平台：

```bash
sudo apt install -y nginx
sudo tee /etc/nginx/sites-available/adaptive-psi.conf >/dev/null <<'EOF'
server {
    listen 80;
    server_name _;

    client_max_body_size 200m;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
EOF

sudo ln -sf /etc/nginx/sites-available/adaptive-psi.conf /etc/nginx/sites-enabled/adaptive-psi.conf
sudo nginx -t
sudo systemctl reload nginx
```

之后访问：

```text
http://服务器IP/
```

### 9. 开发模式运行

开发模式需要分别启动 API 和 Vite 前端。

默认端口：

```bash
npm run server:dev
npm run client:dev -- --host 0.0.0.0
```

访问：

```text
http://服务器IP:5173
```

如果 `3001` 被占用，可以让 API 使用 `3002`，并让 Vite 代理到 `3002`：

```bash
PORT=3002 npm run server:dev
VITE_API_TARGET=http://localhost:3002 npm run client:dev -- --host 0.0.0.0
```

### 10. 常用排错命令

```bash
# 检查端口占用
ss -lntp | grep -E '3000|3001|3002|5173'

# 检查 Docker 是否可用
docker ps

# 检查 Python CLI 是否可用
source .venv/bin/activate
adaptive-psi --help

# 检查 Web API
curl http://127.0.0.1:3000/api/health

# 查看任务输出
ls -lah runs/tasks
```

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
3. 输入文件路径后失焦，系统会自动探测可选列名，勾选一个或多个关键列；也可手动补充列名
4. 选择操作类型（Intersect / Union / Union Count / Match）
5. 选择引擎（Auto / Local / VOLE-PSI / APSI / ECDH / KKRT / RR22）
6. 如需参考选型，可使用界面的智能推荐功能查看协议建议
7. 开启「本地自动配对」或手动配置角色和端口
8. 提交任务，查看实时进度、耗时明细、交集 / 并集 / 匹配结果

## 前端特性

- 主题切换：内置暗夜、极昼、波谱、枫暖、霜白多套风格
- 智能列识别：创建任务时自动识别 CSV / TSV / JSONL 表头并提供勾选
- 协议推荐：根据左右数据规模、非对称比例和操作类型给出推荐引擎
- 任务详情增强：展示分阶段耗时、协议时间、通信统计、交集 / 并集 / 匹配数量
- 任务产物预览：可查看日志、报告和输出文件

## 当前已知情况

- Web 前端主题切换与智能列识别功能已接入
- APSI 在仓库默认 Web 方案中已保留原始执行链路
- 在部分本地 macOS + Docker x86_64 模拟环境下，APSI 可能出现长时间运行或卡住；建议优先在 Linux / x86_64 环境验证 APSI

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
