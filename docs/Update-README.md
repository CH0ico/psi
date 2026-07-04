# Adaptive-PSI-Platform 部署与运行完整指南

## 一、前置准备
### 1.1 进入项目根目录
确保终端处于 `adaptive-psi-platform` 项目根目录，若路径不符请执行切换：
```bash
cd /path/to/adaptive-psi-platform
```

### 1.2 激活 Python 运行环境
需提前安装 Python 全局环境或 Conda 虚拟环境，运行前激活对应环境，示例：
```bash
# 示例：激活名为 psi 的 Conda 虚拟环境
conda activate psi
```

---

## 二、项目基础依赖安装
安装项目本体的开发模式依赖：
```bash
pip install -e .[dev]
```

---

## 三、第三方依赖拉取
### 3.1 拉取源码依赖
执行项目内置脚本，自动拉取所有第三方组件源码：
```bash
bash scripts/fetch_deps.sh
```

### 3.2 拉取 SecretFlow PSI Docker 镜像
SecretFlow PSI 基于容器运行，提前拉取官方镜像：
```bash
docker pull secretflow-registry.cn-hangzhou.cr.aliyuncs.com/secretflow/psi-anolis8:latest
```

### 3.3 验证镜像状态
执行以下命令，输出中包含 `secretflow-registry.cn-hangzhou.cr.aliyuncs.com/secretflow/psi-anolis8:latest` 即为拉取成功：
```bash
docker images | grep secretflow
```

---

## 四、各 PSI 引擎编译构建
### 4.1 编译 VolePSI
直接执行编译脚本即可完成构建：
```bash
bash scripts/build_volepsi.sh
```

### 4.2 编译 APSI
APSI 依赖 vcpkg 管理 C++ 依赖库，需先完成 vcpkg 安装，再执行编译。

#### 步骤 1：安装 vcpkg
在项目**同级目录**克隆 vcpkg 仓库并完成初始化：
```bash
# 切换到项目上级目录
cd ..

# 克隆 vcpkg 官方仓库
git clone https://github.com/microsoft/vcpkg.git

# 进入 vcpkg 目录
cd vcpkg

# 执行引导脚本，编译 vcpkg 本体
./bootstrap-vcpkg.sh

# 返回 adaptive-psi-platform 项目根目录
cd ../adaptive-psi-platform
```

#### 步骤 2：编译 APSI
指定 vcpkg 路径与目标架构，执行编译脚本：
```bash
bash scripts/build_apsi_with_vcpkg.sh ../vcpkg x64-linux
```

### 4.3 SecretFlow PSI
SecretFlow PSI 无需本地编译，直接使用前文拉取的 Docker 镜像运行。

---

## 五、环境变量配置与验证
### 5.1 导出环境变量
在当前终端执行以下命令，配置各引擎可执行文件的路径：
```bash
export VOLEPSI_FRONTEND="$HOME/adaptive-psi-platform/third_party/volepsi/out/build/linux/frontend/frontend"
export APSI_SENDER="$HOME/adaptive-psi-platform/third_party/APSI/build/bin/sender_cli"
export APSI_RECEIVER="$HOME/adaptive-psi-platform/third_party/APSI/build/bin/receiver_cli"
```

> 💡 提示：上述变量仅在当前终端会话生效。若需永久生效，可将命令写入 `~/.bashrc` 配置文件，后续执行 `source ~/.bashrc` 即可加载。

### 5.2 验证可执行文件
分别执行以下命令，正常输出帮助信息即为编译与配置成功：
```bash
# 验证 VolePSI 前端
"$VOLEPSI_FRONTEND" --help

# 验证 APSI 发送端
"$APSI_SENDER" --help

# 验证 APSI 接收端
"$APSI_RECEIVER" --help
```

---

## 六、Demo 数据准备
### 6.1 生成测试数据
若 `examples` 目录下无预置测试数据，执行脚本生成：
```bash
python make_demo_data.py
```

### 6.2 数据归一化处理
对原始 CSV 数据进行标准化处理，生成 PSI 计算所需的数据集：
```bash
# 处理左侧（发送方）数据集
adaptive-psi normalize examples/left.csv --key-col phone --out runs/left.set

# 处理右侧（接收方）数据集
adaptive-psi normalize examples/right.csv --key-col phone --out runs/right.set
```

### 6.3 数据集重命名与格式转换
将归一化后的数据集重命名为双方测试数据集，并复制 CSV 副本便于直接查看：
```bash
# 重命名为双方标准数据集
cp runs/left.set runs/party_a.set
cp runs/right.set runs/party_b.set

# 复制为 CSV 格式副本（可选，便于查看内容）
cp runs/party_a.set runs/party_a.csv
cp runs/party_b.set runs/party_b.csv
```

---

## 七、运行 PSI 求交示例
以 **APSI 引擎 + 非平衡集合** 场景为例，分别启动发送方（Party A）和接收方（Party B）执行隐私集合求交。

### 7.1 核心参数说明
| 参数 | 说明 | 可选值 |
|------|------|--------|
| `--engine` | PSI 协议引擎 | `volepsi` / `apsi` / `ecdh` / `kkrt` / `rr22` |
| `--mode` | 集合规模模式 | `balanced`（数据量平衡）/ `unbalanced`（数据量悬殊） |
| `--role` | 本方运行角色 | `sender`（发送方）/ `receiver`（接收方） |
| `--host` | 监听/连接的 IP 地址 | 本机 IP 或 `127.0.0.1` |
| `--port` | 通信端口号 | 自定义未占用端口 |
| `--peer-count` | 对方数据集的条目数 | 可通过 `wc -l` 动态获取 |
| `--threads` | 计算使用的线程数 | 根据机器配置调整 |
| `--out` | 结果/日志输出路径 | 接收方保存交集结果，发送方保存日志 |
| `--report` | Markdown 格式性能报告路径 | - |
| `--json-report` | JSON 格式性能报告路径 | - |

### 7.2 Party A（发送方 Sender）
新开一个终端，执行发送方启动命令：
```bash
adaptive-psi run runs/party_a.set \
  --engine apsi \
  --mode unbalanced \
  --role sender \
  --host 127.0.0.1 \
  --port 1212 \
  --peer-count "$(wc -l < runs/party_b.set)" \
  --threads 4 \
  --out runs/party_a_apsi_sender.log \
  --report runs/party_a_apsi_report.md \
  --json-report runs/party_a_apsi_report.json
```

### 7.3 Party B（接收方 Receiver）
再新开一个终端，执行接收方启动命令：
```bash
adaptive-psi run runs/party_b.set \
  --engine apsi \
  --mode unbalanced \
  --role receiver \
  --host 127.0.0.1 \
  --port 1212 \
  --peer-count "$(wc -l < runs/party_a.set)" \
  --threads 4 \
  --out runs/party_b_apsi_intersection.out \
  --report runs/party_b_apsi_report.md \
  --json-report runs/party_b_apsi_report.json
```

运行完成后，接收方 `--out` 参数指定的文件中即为最终的交集结果。

---

## 八、批量运行全部协议
如需一次性测试全部 5 种 PSI 协议，执行项目内置的批量脚本：
```bash
bash scripts/run_all_protocols.sh
```
执行后按照脚本终端提示完成后续操作即可。

## 补充：

我额外添加了许多以temp开头的目录与脚本**run_easy_secretflow_psi.sh**，这些仅仅是为了研究scretflow的三种算法的运行方式，他们不会影响本项目构建的`cli`工具。