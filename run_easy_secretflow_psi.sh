#!/bin/bash

# PSI 协议测试脚本
# 用于测试所有支持的 PSI 协议

set -e

PROJECT_ROOT="$(pwd)"
DOCKER_IMAGE="secretflow-registry.cn-hangzhou.cr.aliyuncs.com/secretflow/psi-anolis8:latest"

# 颜色定义
GREEN='\033[0;32m'
BLUE='\033[0;34m'
RED='\033[0;31m'
NC='\033[0m' # No Color

echo -e "${BLUE}========================================${NC}"
echo -e "${BLUE}    PSI 协议自动化测试脚本${NC}"
echo -e "${BLUE}========================================${NC}"
echo ""

# 检查是否在项目根目录
if [ ! -d "third_party/psi" ]; then
    echo -e "${RED}错误: 请在项目根目录下运行此脚本${NC}"
    exit 1
fi

# 生成测试数据函数
generate_test_data() {
    local protocol=$1
    echo -e "${GREEN}[1/3] 生成测试数据 ($protocol)...${NC}"

    local temp_dir="$PROJECT_ROOT/temp_${protocol}"

    # 创建临时目录
    mkdir -p "$temp_dir"

    # 生成平衡数据
    python third_party/psi/examples/psi/generate_psi_data.py \
        --receiver_item_cnt 1000 \
        --sender_item_cnt 1000 \
        --intersection_cnt 100 \
        --id_cnt 1 \
        --receiver_path "$temp_dir/receiver_input.csv" \
        --sender_path "$temp_dir/sender_input.csv" \
        --intersection_path "$temp_dir/intersection.csv"


    echo -e "${GREEN}✓ 测试数据生成完成${NC}"
    echo ""
}

# 运行 PSI 函数
run_psi() {
    local protocol=$1
    echo -e "${BLUE}========================================${NC}"
    echo -e "${BLUE}[2/3] 运行 $protocol 协议${NC}"
    echo -e "${BLUE}========================================${NC}"

    local temp_dir="$PROJECT_ROOT/temp_${protocol}"
    local config_dir=""
    local role_a=""
    local role_b=""

    # 根据协议类型确定配置
    case $protocol in
        ub_psi)
            config_dir="$temp_dir"
            role_a="server"
            role_b="client"
            ;;
        *)
            config_dir="$temp_dir"
            role_a="receiver"
            role_b="sender"
            ;;
    esac

    # 启动第一个角色 (后台运行)
    echo -e "${GREEN}启动 $role_a ...${NC}"
    docker run -d --rm --network host \
        --mount type=bind,source="$temp_dir",target=/root/data \
        --cap-add=SYS_PTRACE --security-opt seccomp=unconfined \
        --cap-add=NET_ADMIN --privileged=true \
        --name "psi_${protocol}_${role_a}" \
        "$DOCKER_IMAGE" \
        --config "/root/data/${role_a}/${protocol}_${role_a}.json" > /dev/null

    sleep 2

    # 启动第二个角色
    echo -e "${GREEN}启动 $role_b ...${NC}"
    docker run --rm --network host \
        --mount type=bind,source="$temp_dir",target=/root/data \
        --cap-add=SYS_PTRACE --security-opt seccomp=unconfined \
        --cap-add=NET_ADMIN --privileged=true \
        "$DOCKER_IMAGE" \
        --config "/root/data/${role_b}/${protocol}_${role_b}.json"

    echo ""
    echo -e "${GREEN}✓ $protocol 协议测试完成${NC}"
    echo ""
}

# 显示结果函数
show_results() {
    local protocol=$1
    echo -e "${BLUE}========================================${NC}"
    echo -e "${BLUE}[3/3] $protocol 结果${NC}"
    echo -e "${BLUE}========================================${NC}"

    local temp_dir="$PROJECT_ROOT/temp_${protocol}"

    echo "输出文件:"
    ls -lh "$temp_dir"/*_output.csv 2>/dev/null || echo "无输出文件"
    echo ""

    echo "交集结果 (前10行):"
    if [ -f "$temp_dir/receiver_output.csv" ]; then
        head -n 11 "$temp_dir/receiver_output.csv"
    elif [ -f "$temp_dir/client_output.csv" ]; then
        head -n 11 "$temp_dir/client_output.csv"
    fi
    echo ""
}

# 主测试流程
test_protocol() {
    local protocol=$1

    echo -e "${BLUE}════════════════════════════════════════${NC}"
    echo -e "${BLUE}   测试协议: $protocol${NC}"
    echo -e "${BLUE}════════════════════════════════════════${NC}"
    echo ""

    generate_test_data "$protocol"
    run_psi "$protocol"
    show_results "$protocol"
}

# 支持的协议列表
PROTOCOLS=("ecdh" "kkrt" "rr22")

# 如果指定了协议，只测试该协议
if [ -n "$1" ]; then
    test_protocol "$1"
else
    # 测试所有协议
    for protocol in "${PROTOCOLS[@]}"; do
        test_protocol "$protocol"
    done
fi

echo -e "${GREEN}========================================${NC}"
echo -e "${GREEN}   所有测试完成!${NC}"
echo -e "${GREEN}========================================${NC}"
echo ""

echo "结果目录:"
for protocol in "${PROTOCOLS[@]}"; do
    echo "  - temp_${protocol}/"
done

