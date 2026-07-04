#!/bin/bash
# PSI 协议测试脚本 - 负责运行所有协议

set -e

# 切换到项目根目录
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
cd "$PROJECT_ROOT"

echo "工作目录: $PROJECT_ROOT"

# 配置
PROTOCOLS=("ecdh" "kkrt" "rr22" "volepsi" "apsi")
HOST="127.0.0.1"
PORT=1212
THREADS=4

# 数据集
INPUT_A="runs/party_a.set"
INPUT_B="runs/party_b.set"

# 输出目录
OUTPUT_DIR="runs/benchmark_all"
mkdir -p "$OUTPUT_DIR"

# 颜色定义
GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

echo -e "${BLUE}========================================${NC}"
echo -e "${BLUE}    PSI 协议测试${NC}"
echo -e "${BLUE}========================================${NC}"
echo ""

# 检查输入文件
if [ ! -f "$INPUT_A" ]; then
    echo -e "${RED}错误: 输入文件不存在: $INPUT_A${NC}"
    exit 1
fi

if [ ! -f "$INPUT_B" ]; then
    echo -e "${RED}错误: 输入文件不存在: $INPUT_B${NC}"
    exit 1
fi

# 计算数据规模
COUNT_A=$(wc -l < "$INPUT_A")
COUNT_B=$(wc -l < "$INPUT_B")
RATIO=$(echo "scale=2; $COUNT_A / $COUNT_B" | bc)

echo -e "${YELLOW}数据集规模:${NC}"
echo -e "  Party A: $COUNT_A 条记录"
echo -e "  Party B: $COUNT_B 条记录"
echo -e "  不对称比例: ${RATIO}x"
echo ""

# 测试时间戳
TIMESTAMP=$(date +%Y%m%d_%H%M%S)

# 测试每个协议
for protocol in "${PROTOCOLS[@]}"; do
    echo -e "${BLUE}========================================${NC}"
    echo -e "${BLUE}测试协议: ${protocol^^}${NC}"
    echo -e "${BLUE}========================================${NC}"

    OUTPUT_A="$OUTPUT_DIR/${protocol}_party_a_${TIMESTAMP}.set"
    OUTPUT_B="$OUTPUT_DIR/${protocol}_party_b_${TIMESTAMP}.set"
    REPORT_A="$OUTPUT_DIR/${protocol}_party_a_${TIMESTAMP}.json"
    REPORT_B="$OUTPUT_DIR/${protocol}_party_b_${TIMESTAMP}.json"

    # 启动 Sender (后台运行)
    echo -e "${GREEN}[1/2] 启动 Sender...${NC}"
    adaptive-psi run "$INPUT_A" \
        --engine "$protocol" \
        --role sender \
        --host "$HOST" \
        --port "$PORT" \
        --peer-count "$COUNT_B" \
        --threads "$THREADS" \
        --out "$OUTPUT_A" \
        --json-report "$REPORT_A" > /dev/null 2>&1 &
    SENDER_PID=$!

    # 根据协议设置不同的等待时间
    if [ "$protocol" = "apsi" ]; then
        WAIT_TIME=15
        echo -e "${YELLOW}  (APSI 需要更长的启动时间，等待 ${WAIT_TIME} 秒...)${NC}"
    else
        WAIT_TIME=3
    fi

    # 等待 Sender 启动
    sleep $WAIT_TIME

    # 启动 Receiver (前台运行)
    echo -e "${GREEN}[2/2] 启动 Receiver...${NC}"

    if adaptive-psi run "$INPUT_B" \
        --engine "$protocol" \
        --role receiver \
        --host "$HOST" \
        --port "$PORT" \
        --peer-count "$COUNT_A" \
        --threads "$THREADS" \
        --out "$OUTPUT_B" \
        --json-report "$REPORT_B" > /dev/null 2>&1; then

        # 对于 APSI，需要手动终止 Sender
        if [ "$protocol" = "apsi" ]; then
            echo -e "${YELLOW}  终止 APSI Sender 服务器...${NC}"
            kill $SENDER_PID 2>/dev/null || true
            sleep 2
        else
            # 等待 Sender 完成
            wait $SENDER_PID
        fi

        echo -e "${GREEN}✓ ${protocol^^} 完成${NC}"

        # 保存记录到文件
        echo "$protocol|$REPORT_A|$REPORT_B" >> "$OUTPUT_DIR/test_records_$TIMESTAMP.txt"

    else
        # 清理后台进程
        kill $SENDER_PID 2>/dev/null || true
        echo -e "${RED}✗ ${protocol^^} 失败${NC}"
    fi

    echo ""
done

echo -e "${BLUE}========================================${NC}"
echo -e "${GREEN}所有测试完成!${NC}"
echo -e "${BLUE}========================================${NC}"
echo ""
echo "测试记录: $OUTPUT_DIR/test_records_$TIMESTAMP.txt"
echo ""
echo "现在运行报告生成脚本:"
echo "  python scripts/generate_report.py $OUTPUT_DIR/test_records_$TIMESTAMP.txt"

