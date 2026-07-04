# Adaptive PSI 协议实现说明

> 本文档面向团队技术审计，详细描述 Adaptive PSI Platform 中每一种 PSI 协议的实现方式、数据流、组件构成和安全模型。

## 架构概览

```
┌─────────────────────────────────────────────────┐
│                  Web Console (React)              │
│  localhost:5173                                    │
├─────────────────────────────────────────────────┤
│               Express API Server (Node)           │
│  localhost:3001                                    │
│  └─ child_process → python3 -m adaptive_psi.cli   │
├─────────────────────────────────────────────────┤
│        Adaptive PSI Orchestrator (Python)         │
│  src/adaptive_psi/                                 │
│  ├── cli.py         ← Typer CLI 入口              │
│  ├── routing.py     ← 自动协议路由                 │
│  ├── config.py      ← YAML 配置驱动                │
│  ├── normalize.py   ← 数据规范化 (SHA-256)         │
│  ├── engines/                                       │
│  │   ├── base.py        ← 抽象基类                 │
│  │   ├── local.py       ← Local (非加密测试)       │
│  │   ├── volepsi.py     ← VOLE-PSI (VOLE+OKVS)     │
│  │   ├── apsi.py        ← APSI (微软 HE-PSI)       │
│  │   ├── secretflow.py  ← ECDH/KKRT/RR22           │
│  │   └── openmined.py   ← OpenMined (占位)         │
│  ├── models.py      ← 数据模型                     │
│  ├── util.py        ← 子进程/网络监控工具           │
│  └── report.py      ← JSON/Markdown 报告           │
└─────────────────────────────────────────────────┘
```

---

## 公共预处理：数据规范化 (Normalize)

无论使用哪种协议，数据都需要先经过统一的规范化流水线：

1. **输入格式检测**：支持 TXT（每行一条）、CSV/TSV（指定 key-col）、JSONL（指定 json-path）
2. **键值提取**：根据 `--key-col` 或 `--json-path` 提取唯一标识符，支持复合键
3. **SHA-256 哈希**：每条 key 经 `SHA-256(domain_tag || key)` 处理，原始数据不出本地
4. **去重输出**：每行一个哈希值，写入 `.set` 文件

```
原始 CSV/JSONL/TXT
    │
    ▼
normalize_file()  ─── 提取键值 → 规范化 → SHA-256 → 去重
    │
    ▼
.set 文件 (每行一个哈希)
```

---

## 引擎 1：Local（本地非加密引擎）

### 安全模型
**非隐私保护**。仅用于验证数据流水线（规范化、路由、报告）是否正确，不得用于生产数据。

### 实现方式
- **组件**：纯 Python，无外部依赖
- **文件**：`engines/local.py` → `LocalInsecureEngine`
- **启用条件**：`--allow-insecure-local` 或 `config.allow_insecure_local: true`

### 数据流
```
Party A .set 文件           Party B .set 文件
     │                            │
     ▼                            ▼
  read_set()                  read_set()
     │                            │
     └──────── set ∩ set ─────────┘
                  │
                  ▼
          排序 + write_lines()
                  │
                  ▼
          intersection.txt
```

### 关键代码路径
```python
# engines/local.py
a = read_set(input_path)        # 读入 Party A 的哈希集合
b = read_set(peer_input_path)   # 读入 Party B 的哈希集合
inter = sorted(a & b)            # 取交集
write_lines(output_path, inter)  # 写出结果
```

---

## 引擎 2：VOLE-PSI（向量不经意线性评估 PSI）

### 安全模型
- **密码学基础**：VOLE (Vector Oblivious Linear Evaluation) + OKVS (Oblivious Key-Value Store)
- **安全假设**：半诚实 (semi-honest) 或恶意 (malicious)，取决于编译时选择的 profile
- **通信模式**：Sender ↔ Receiver 直连 TCP

### 组件构成
| 层级 | 组件 | 说明 |
|------|------|------|
| C++ 二进制 | `third_party/volepsi/out/build/linux/frontend` | ladnir/volepsi 编译产物 |
| 环境变量 | `VOLEPSI_FRONTEND` | 指向 frontend 二进制的路径 |
| Python 适配器 | `engines/volepsi.py` → `VolePsiEngine` | 命令行模板渲染 + 子进程管理 |
| 配置 | `configs/default.yaml` → `volepsi:` 节 | sender/receiver 命令行模板 |

### 数据流
```
┌──────────────────────┐         ┌──────────────────────┐
│    Party A (Sender)   │         │   Party B (Receiver)  │
│                       │         │                       │
│  adaptive-psi run     │         │  adaptive-psi run     │
│  --role sender        │         │  --role receiver      │
│       │               │         │       │               │
│       ▼               │         │       ▼               │
│  VolePsiEngine.run()  │         │  VolePsiEngine.run()  │
│       │               │         │       │               │
│       ▼               │         │       ▼               │
│  render_template(     │         │  render_template(     │
│    sender_template)   │         │    receiver_template) │
│       │               │         │       │               │
│       ▼               │  TCP    │       ▼               │
│  frontend -r 0        │◄───────►│  frontend -r 1        │
│  -in left.set         │ :port   │  -in right.set        │
│  -out sender.out      │         │  -out receiver.out    │
│       │               │         │       │               │
│       ▼               │         │       ▼               │
│  Sender 不学得交集     │         │  Receiver 获得交集    │
│  (隐私保证)            │         │  receiver.out         │
└──────────────────────┘         └──────────────────────┘
```

### 通信数据提取
VOLE-PSI 前端在 stdout 输出 `communication_sent_bytes` 和 `communication_received_bytes`，Python 适配器通过正则提取并写入 `RunResult`。

---

## 引擎 3：APSI（非对称 PSI / 微软 HE-PSI）

### 安全模型
- **密码学基础**：同态加密 (HE, Homomorphic Encryption) + 布谷鸟哈希 (Cuckoo Hashing)
- **安全假设**：半诚实，Sender 数据库不泄露给 Receiver，Receiver 查询不泄露给 Sender
- **通信模式**：Sender 作为 TCP 服务端先启动，Receiver 作为客户端后连接
- **非对称特征**：Sender 持有大数据集（百万级），Receiver 持有小查询集（千级）

### 组件构成
| 层级 | 组件 | 说明 |
|------|------|------|
| C++ 二进制 | `third_party/APSI/build/cli/sender_cli` (或 `sender`) | 微软 APSI sender |
| C++ 二进制 | `third_party/APSI/build/cli/receiver_cli` (或 `receiver`) | 微软 APSI receiver |
| 参数文件 | `configs/apsi_params/query_2048.json` | APSI 协议参数（PSI 参数） |
| 环境变量 | `APSI_SENDER` / `APSI_RECEIVER` | 指向二进制的路径 |
| Python 适配器 | `engines/apsi.py` → `APSIEngine` | 命令行模板渲染 + 子进程管理 |

### 数据流
```
┌──────────────────────┐         ┌──────────────────────┐
│   Party A (Sender)    │         │  Party B (Receiver)   │
│   持有大数据集         │         │   持有小查询集         │
│                       │         │                       │
│  adaptive-psi run     │         │  adaptive-psi run     │
│  --role sender        │         │  --role receiver      │
│       │               │         │       │               │
│       ▼               │         │       ▼               │
│  sender_cli           │  TCP    │  receiver_cli         │
│  -d large_db.csv      │◄───────►│  -q query_set.csv     │
│  -p params.json       │ :1212   │  -o intersection.csv  │
│  --port 1212          │         │  -a 127.0.0.1         │
│       │               │         │  --port 1212           │
│       ▼               │         │       │               │
│  Sender 不学得交集     │         │       ▼               │
│  (服务端常驻)          │         │  Receiver 获得交集     │
└──────────────────────┘         └──────────────────────┘
```

### 关键注意事项
- APSI 参数文件必须与查询集大小匹配（`query_2048.json` 适合 2048 条查询）
- Sender 必须先于 Receiver 启动
- APSI 支持 Labeled Mode：CSV 格式 `item,label`

---

## 引擎 4：SecretFlow PSI（ECDH / KKRT / RR22）

### 安全模型
SecretFlow PSI 是三个独立协议的集合，共享同一个本地二进制（`third_party/psi/bin/psi`）或 Docker 镜像：

| 协议 | 密码学基础 | 适用场景 |
|------|-----------|---------|
| **ECDH** | 椭圆曲线 Diffie-Hellman | 中小规模，低通信开销 |
| **KKRT** | 不经意传输扩展 (OT Extension) + Cuckoo Hashing | 大规模平衡数据集 |
| **RR22** | 不经意可编程 PRF (OPPRF) | 非平衡场景，通信效率高 |

- **安全模型**：半诚实 (semi-honest)
- **结果广播**：`broadcast_result: true` 确保双方均获得交集结果

### 组件构成
| 层级 | 组件 | 说明 |
|------|------|------|
| 本地二进制 | `third_party/psi/bin/psi` | Bazel 编译的 SecretFlow PSI 二进制 |
| Docker 镜像 | `secretflow-registry.cn-hangzhou.cr.aliyuncs.com/secretflow/psi-anolis8:latest` | 备选运行模式 |
| 环境变量 | `SECRETFLOW_PSI_BIN` | 指向本地二进制的路径 |
| Python 适配器 | `engines/secretflow.py` → `SecretFlowEngine` | JSON 配置生成 + 子进程管理 |
| 配置 | `configs/default.yaml` → `secretflow:` 节 | 后端选择 (auto/local/docker)、端口偏移 |

### 数据流（统一流水线，三个协议共用）

```
Party 输入 .set 文件
    │
    ▼
_convert_set_to_csv()  ─── 转为含 header "id_0" 的 CSV
    │
    ▼
_generate_config()  ─── 生成 JSON 配置
    │                    ├── protocol_config (ECDH/KKRT/RR22)
    │                    ├── input_config  (CSV 路径)
    │                    ├── output_config (CSV 路径)
    │                    └── link_config (host:port 对)
    │
    ▼
_select_backend()
    ├── local: psi --config config.json
    └── docker: docker run --network host -v ... psi-anolis8 --config config.json
    │
    ▼
_convert_csv_to_set()  ─── 从 intersection.csv 转回 .set
    │
    ▼
输出 .set 文件 (交集哈希列表)
```

### 端口分配规则
```
receiver: --port (如 26300)
sender:   --port + sender_port_offset (默认 +100，如 26400)
```

### 关键设计决策
1. **JSON 配置驱动**：不依赖模板字符串，通过生成完整 JSON 配置保证参数正确性
2. **结果一致性校验**：适配器解析 SecretFlow 的 `Report:` 输出，与本地 CSV 行数对比，不匹配时标记为失败
3. **自动后端回退**：本地二进制不存在时自动切换到 Docker 模式

---

## 引擎 5：OpenMined PSI（占位实现）

### 安全模型
待团队指定具体的 `openmined-psi` Python 包版本后启用。

### 当前状态
- **文件**：`engines/openmined.py` → `OpenMinedEngine`
- **默认禁用**：`config.openmined.enabled = false`
- **行为**：若启用且提供了 `peer_input_path`，使用本地 `set intersection` 作为开发占位（非加密）

### 数据流（计划中）
```
Party A                   Party B
  │                         │
  ▼                         ▼
openmined_psi 包 API  ←→  openmined_psi 包 API
  │                         │
  ▼                         ▼
交集结果                  交集结果
```

---

## 协议路由策略 (Routing)

自适应路由根据数据集大小自动选择最优协议。

### 路由规则
```
输入: left_count, right_count, engine, mode

1. 如果 engine != "auto"
   → 使用用户指定的 engine（尊重显式选择）

2. 如果 right_count == None (单方场景)
   → left_count >= 10000 → volepsi
   → left_count < 10000  → apsi

3. ratio = max(left, right) / min(left, right)

4. 如果 ratio <= balanced_ratio (默认 8.0)
   → engine = volepsi, mode = balanced

5. 如果 ratio >= unbalanced_ratio (默认 16.0) AND smaller <= apsi_small_side_max (默认 200,000)
   → engine = apsi, mode = unbalanced

6. 否则 (中等非对称)
   → engine = volepsi, mode = balanced (回退)
```

### 可配置阈值
通过 `configs/default.yaml` 的 `router:` 节配置：

| 参数 | 默认值 | 说明 |
|------|--------|------|
| `balanced_ratio` | 8.0 | 低于此比率视为平衡 |
| `unbalanced_ratio` | 16.0 | 高于此比率且小端足够小则用 APSI |
| `apsi_small_side_max` | 200,000 | APSI 适用的小端数据集上限 |
| `prefer_volepsi_above` | 10,000 | 单方场景下的偏好阈值 |

### 对 SecretFlow 协议的处理
路由表中 `ecdh`/`kkrt`/`rr22` 被当作 `secretflow` 引擎处理。当用户显式指定特定协议名（如 `--engine ecdh`）时，路由直接传递该名称给 `SecretFlowEngine`，由 `SecretFlowEngine` 根据 `--engine` 参数选择具体协议。

---

## 安全模型与通信模式对比

| 特性 | Local | VOLE-PSI | APSI | SecretFlow | OpenMined |
|------|-------|----------|------|------------|-----------|
| **隐私保护** | 无 | 有 | 有 | 有 | 有 (待实现) |
| **密码学基础** | None | VOLE+OKVS | HE+哈希 | ECDH/OT/OPPRF | 版本相关 |
| **安全模型** | 无 | semi/malicious | semi-honest | semi-honest | 待定 |
| **非对称支持** | N/A | 否 | 是 | RR22 是 | 待定 |
| **通信模式** | 进程内 | TCP 双端 | TCP (Sender先启) | TCP 双端 | 待定 |
| **外部依赖** | 无 | C++ frontend | C++ sender+receiver | C++ 或 Docker | Python 包 |
| **环境变量** | 无 | VOLEPSI_FRONTEND | APSI_SENDER/RECEIVER | SECRETFLOW_PSI_BIN | 无 |
| **启动顺序** | 无要求 | Receiver 先启 | Sender 先启 | Receiver 先启 | 待定 |
| **结果可见方** | 双方 | 仅 Receiver | 仅 Receiver | 双方 (broadcast) | 待定 |
| **大规模数据** | 受内存限制 | 支持 | 支持 (百万级) | 支持 | 待测试 |

---

## 验收接口：统一 CLI

所有协议通过统一接口调用：

```bash
# 规范化
adaptive-psi normalize input.csv --key-col phone --out party_a.set

# 查询路由计划
adaptive-psi plan 100000 10000

# 执行 (以 VOLE-PSI 为例)
adaptive-psi run party_a.set \
  --engine volepsi \
  --role sender \
  --host 127.0.0.1 --port 9000 \
  --threads 4 \
  --out result.set \
  --json-report report.json
```

所有引擎的 `run` 方法签名完全一致（`BaseEngine.run()`），仅在内部实现中调用不同的外部二进制或执行不同的本地逻辑。
