#!/usr/bin/env python3
"""
PSI 协议测试报告生成脚本
从 JSON 报告生成性能对比汇总
"""

import json
import sys
from pathlib import Path
from datetime import datetime

def load_json_report(file_path: Path, silent: bool = False) -> dict:
    """加载 JSON 报告"""
    try:
        with open(file_path, 'r') as f:
            return json.load(f)
    except Exception as e:
        if not silent:
            print(f"错误: 无法加载 {file_path}: {e}")
        return None

def generate_report(record_file: Path):
    """生成测试报告"""

    if not record_file.exists():
        print(f"错误: 记录文件不存在: {record_file}")
        return

    # 读取测试记录
    records = []
    with open(record_file, 'r') as f:
        for line in f:
            parts = line.strip().split('|')
            if len(parts) == 3:
                records.append({
                    'protocol': parts[0],
                    'report_a': Path(parts[1]),
                    'report_b': Path(parts[2])
                })

    if not records:
        print("错误: 没有找到测试记录")
        return

    print("="*80)
    print("PSI 协议性能对比汇总")
    print("="*80)
    print()

    # 读取所有报告数据
    results = []
    for record in records:
        protocol = record['protocol']

        # 读取 Sender 报告（APSI 的 Sender 报告不存在，使用 silent 模式）
        if protocol == 'apsi':
            sender_data = load_json_report(record['report_a'], silent=True)
        else:
            sender_data = load_json_report(record['report_a'])

        receiver_data = load_json_report(record['report_b'])

        if receiver_data:  # 至少需要 Receiver 报告
            receiver_time = receiver_data.get('result', {}).get('wall_time_sec', 0)

            # APSI Sender 不会生成报告（因为是服务器进程），使用 Receiver 时间作为近似
            if protocol == 'apsi':
                sender_time = receiver_time  # 近似值
            elif sender_data:
                sender_time = sender_data.get('result', {}).get('wall_time_sec', 0)
            else:
                sender_time = 0

            total_time = sender_time + receiver_time

            # 获取交集数量（从 Receiver 输出文件）
            receiver_output = receiver_data.get('result', {}).get('output_path', '')
            intersection_count = 0
            if receiver_output:
                try:
                    intersection_count = len(list(Path(receiver_output).read_text().splitlines()))
                except:
                    pass

            results.append({
                'protocol': protocol,
                'sender_time': sender_time,
                'receiver_time': receiver_time,
                'total_time': total_time,
                'intersection_count': intersection_count,
                'status': '✓ 成功'
            })
        else:
            results.append({
                'protocol': protocol,
                'sender_time': 'N/A',
                'receiver_time': 'N/A',
                'total_time': 'N/A',
                'intersection_count': 0,
                'status': '✗ 失败'
            })

    # 显示数据集规模（从第一个报告中获取）
    if results and results[0]['sender_time'] != 'N/A':
        first_report = load_json_report(records[0]['report_a'])
        if first_report:
            left_count = first_report.get('plan', {}).get('left_count', 0)
            right_count = first_report.get('plan', {}).get('right_count', 0)
            asymmetry_ratio = first_report.get('plan', {}).get('asymmetry_ratio', 0)

            print("数据集规模:")
            print(f"  Party A: {left_count:,} 条记录")
            print(f"  Party B: {right_count:,} 条记录")
            print(f"  不对称比例: {asymmetry_ratio:.2f}x")
            print()

    # 显示对比表格
    print(f"{'协议':<10} {'Sender时间(秒)':<18} {'Receiver时间(秒)':<18} {'总时间(秒)':<15} {'交集数量':<10} {'状态':<8}")
    print("-" * 80)

    best_protocol = None
    best_time = float('inf')

    for result in results:
        protocol = result['protocol'].upper()
        sender_time = result['sender_time']
        receiver_time = result['receiver_time']
        total_time = result['total_time']
        intersection = result['intersection_count']
        status = result['status']

        # 格式化时间显示
        if isinstance(sender_time, (int, float)):
            sender_str = f"{sender_time:.4f}"
            receiver_str = f"{receiver_time:.4f}"
            total_str = f"{total_time:.4f}"

            # 更新最佳性能
            if total_time < best_time:
                best_time = total_time
                best_protocol = protocol
        else:
            sender_str = "N/A"
            receiver_str = "N/A"
            total_str = "N/A"

        print(f"{protocol:<10} {sender_str:<18} {receiver_str:<18} {total_str:<15} {intersection:<10} {status:<8}")

    print()
    if best_protocol:
        print(f"最快协议: {best_protocol} ({best_time:.4f} 秒)")

    print()
    print("="*80)
    print("详细报告路径:")
    for record in records:
        print(f"  {record['protocol'].upper()}: {record['report_a']}")
        print(f"             {record['report_b']}")

def main():
    if len(sys.argv) < 2:
        # 自动查找最新的记录文件
        output_dir = Path("runs/benchmark_all")
        if output_dir.exists():
            record_files = sorted(output_dir.glob("test_records_*.txt"), reverse=True)
            if record_files:
                record_file = record_files[0]
                print(f"使用最新的测试记录: {record_file}")
                print()
                generate_report(record_file)
                return

        print("用法: python generate_report.py <记录文件>")
        print("或者将记录文件放在 runs/benchmark_all/ 目录下")
        return

    record_file = Path(sys.argv[1])
    generate_report(record_file)

if __name__ == "__main__":
    main()

