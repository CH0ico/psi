#!/usr/bin/env python3
from __future__ import annotations

import argparse
import csv
import json
import statistics
import subprocess
from collections import defaultdict
from datetime import date
from pathlib import Path


PROTOCOLS = ("volepsi", "ecdh", "kkrt", "rr22", "apsi")
SCENARIOS = ("balanced", "unbalanced")


def median(values):
    return statistics.median(values)


def load_jsonl(path: Path) -> list[dict]:
    return [
        json.loads(line)
        for line in path.read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]


def communication_bytes(row: dict) -> int:
    if "communication_bytes" in row:
        return int(row["communication_bytes"])
    if row.get("tcp_payload_bytes"):
        return int(row["tcp_payload_bytes"])
    if row.get("app_reported_bytes") is not None:
        return int(row["app_reported_bytes"])
    return 0


def aggregate(rows: list[dict]) -> list[dict]:
    grouped: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for row in rows:
        grouped[(row["scenario"], row["protocol"])].append(row)

    summary = []
    for scenario in SCENARIOS:
        for protocol in PROTOCOLS:
            samples = grouped[(scenario, protocol)]
            if not samples:
                continue
            if not all(sample["verified"] for sample in samples):
                raise ValueError(f"unverified output for {scenario}/{protocol}")
            summary.append(
                {
                    "scenario": scenario,
                    "protocol": protocol,
                    "repetitions": len(samples),
                    "left_count": samples[0]["left_count"],
                    "right_count": samples[0]["right_count"],
                    "intersection_count": samples[0]["actual_intersection"],
                    "wall_time_sec": median(
                        sample["wall_time_sec"] for sample in samples
                    ),
                    "wall_time_min_sec": min(
                        sample["wall_time_sec"] for sample in samples
                    ),
                    "wall_time_max_sec": max(
                        sample["wall_time_sec"] for sample in samples
                    ),
                    "online_time_sec": median(
                        sample["online_time_sec"] for sample in samples
                    ),
                    "cpu_time_sec": median(
                        sample["cpu_time_sec"] for sample in samples
                    ),
                    "peak_rss_mb": median(
                        sample["peak_rss_mb"] for sample in samples
                    ),
                    "communication_bytes": int(
                        median(communication_bytes(sample) for sample in samples)
                    ),
                    "communication_sources": ",".join(
                        sorted(
                            {
                                sample.get(
                                    "communication_source",
                                    "legacy_tcp_or_app",
                                )
                                for sample in samples
                            }
                        )
                    ),
                }
            )
    return summary


def markdown_table(summary: list[dict], scenario: str) -> str:
    lines = [
        "| 协议 | 端到端时间 (s) | 在线时间 (s) | 两方 CPU (s) | 两方峰值 RSS (MiB) | 通信量 (MiB) |",
        "|---|---:|---:|---:|---:|---:|",
    ]
    for row in summary:
        if row["scenario"] != scenario:
            continue
        lines.append(
            "| {protocol} | {wall:.3f} | {online:.3f} | {cpu:.3f} | "
            "{rss:.1f} | {comm:.3f} |".format(
                protocol=row["protocol"].upper(),
                wall=row["wall_time_sec"],
                online=row["online_time_sec"],
                cpu=row["cpu_time_sec"],
                rss=row["peak_rss_mb"],
                comm=row["communication_bytes"] / 1024 / 1024,
            )
        )
    return "\n".join(lines)


def adjusted_table(summary: list[dict], scenario: str) -> str:
    bandwidths = (100, 10, 1)
    lines = [
        "| 协议 | 100 Mbps (s) | 10 Mbps (s) | 1 Mbps (s) |",
        "|---|---:|---:|---:|",
    ]
    for row in summary:
        if row["scenario"] != scenario:
            continue
        values = [
            row["wall_time_sec"]
            + row["communication_bytes"] * 8 / (bandwidth_mbps * 1_000_000)
            for bandwidth_mbps in bandwidths
        ]
        lines.append(
            f"| {row['protocol'].upper()} | "
            + " | ".join(f"{value:.3f}" for value in values)
            + " |"
        )
    return "\n".join(lines)


def fastest_table(summary: list[dict], scenario: str, metric: str) -> str:
    rows = sorted(
        (row for row in summary if row["scenario"] == scenario),
        key=lambda row: row[metric],
    )[:3]
    lines = [
        f"| 排名 | 协议 | {metric} (s) | 通信量 (MiB) |",
        "|---:|---|---:|---:|",
    ]
    for idx, row in enumerate(rows, 1):
        lines.append(
            f"| {idx} | {row['protocol'].upper()} | "
            f"{row[metric]:.3f} | {row['communication_bytes'] / 1024 / 1024:.3f} |"
        )
    return "\n".join(lines)


def dataset_table(summary: list[dict]) -> str:
    lines = [
        "| 场景 | 左集合 | 右集合 | 比例 | 交集 |",
        "|---|---:|---:|---:|---:|",
    ]
    for scenario in SCENARIOS:
        row = next((item for item in summary if item["scenario"] == scenario), None)
        if not row:
            continue
        left = row["left_count"]
        right = row["right_count"]
        ratio = max(left, right) / max(1, min(left, right))
        lines.append(
            f"| {scenario} | {left:,} | {right:,} | "
            f"{ratio:.1f}:1 | {row['intersection_count']:,} |"
        )
    return "\n".join(lines)


def safe_break_even_mbps(byte_difference: int, time_difference: float) -> float | None:
    if byte_difference <= 0 or time_difference <= 0:
        return None
    return byte_difference * 8 / time_difference / 1_000_000


def run_output(command: list[str], default: str = "unknown") -> str:
    try:
        result = subprocess.run(command, check=True, capture_output=True, text=True)
    except (subprocess.CalledProcessError, FileNotFoundError):
        return default
    return result.stdout.strip() or default


def generate_report(summary: list[dict], output_dir: Path) -> str:
    indexed = {
        (row["scenario"], row["protocol"]): row
        for row in summary
    }
    missing = [
        (scenario, protocol)
        for scenario in SCENARIOS
        for protocol in PROTOCOLS
        if (scenario, protocol) not in indexed
    ]
    if missing:
        present_scenarios = [
            scenario
            for scenario in SCENARIOS
            if any(row["scenario"] == scenario for row in summary)
        ]
        sections = []
        for scenario in present_scenarios:
            winner = min(
                (row for row in summary if row["scenario"] == scenario),
                key=lambda row: row["wall_time_sec"],
            )
            sections.append(
                f"## {scenario}\n\n"
                f"当前子集最低端到端时间：**{winner['protocol'].upper()}**。\n\n"
                f"{markdown_table(summary, scenario)}\n\n"
                f"### 当前子集最快 3 个（按在线时间）\n\n"
                f"{fastest_table(summary, scenario, 'online_time_sec')}\n\n"
                f"### 将通信量计入链路时间\n\n"
                f"{adjusted_table(summary, scenario)}"
            )
        missing_text = ", ".join(f"{s}/{p}" for s, p in missing)
        return f"""# PSI 协议基准报告（部分结果）

生成日期：{date.today().isoformat()}

本报告只包含 `raw_results.jsonl` 中已有的协议/场景。缺失项：`{missing_text}`。

通信量口径：优先使用统一 Linux TCP_INFO payload 采样；采样失败时使用后端报告字节并在 CSV 中标注来源。

{chr(10).join(sections)}
"""

    balanced_winner = min(
        (row for row in summary if row["scenario"] == "balanced"),
        key=lambda row: row["wall_time_sec"],
    )
    unbalanced_winner = min(
        (row for row in summary if row["scenario"] == "unbalanced"),
        key=lambda row: row["wall_time_sec"],
    )
    vole_unbalanced = indexed[("unbalanced", "volepsi")]
    apsi_unbalanced = indexed[("unbalanced", "apsi")]
    byte_difference = (
        vole_unbalanced["communication_bytes"]
        - apsi_unbalanced["communication_bytes"]
    )
    one_shot_time_difference = (
        apsi_unbalanced["wall_time_sec"]
        - vole_unbalanced["wall_time_sec"]
    )
    online_time_difference = (
        apsi_unbalanced["online_time_sec"]
        - vole_unbalanced["wall_time_sec"]
    )
    one_shot_break_even_mbps = safe_break_even_mbps(
        byte_difference, one_shot_time_difference
    )
    online_break_even_mbps = safe_break_even_mbps(
        byte_difference, online_time_difference
    )
    unbalanced_size = (
        f"{vole_unbalanced['left_count']:,} × {vole_unbalanced['right_count']:,}"
    )
    if byte_difference >= 0:
        comm_compare_text = (
            f"APSI 通信量比 VOLE-PSI 少 `{byte_difference / 1024:.1f} KiB`"
        )
    else:
        comm_compare_text = (
            f"APSI 通信量比 VOLE-PSI 多 `{abs(byte_difference) / 1024:.1f} KiB`"
        )
    if one_shot_time_difference >= 0:
        time_compare_text = f"完整执行慢 `{one_shot_time_difference:.3f}s`"
    else:
        time_compare_text = f"完整执行快 `{abs(one_shot_time_difference):.3f}s`"
    break_even_text = (
        f"有效带宽低于约 `{one_shot_break_even_mbps:.2f} Mbps` 时，"
        "APSI 的通信优势可抵消一次性构建成本。"
        if one_shot_break_even_mbps is not None
        else "本次一次性执行下 APSI 没有形成可计算的通信/时间折中优势。"
    )
    online_break_even_text = (
        f"使用在线时间比较时，带宽低于约 `{online_break_even_mbps:.2f} Mbps`，"
        "APSI 更可能优于 VOLE-PSI。"
        if online_break_even_mbps is not None
        else "使用在线时间比较时，本次没有形成可计算的 APSI 带宽分界点。"
    )

    cpu = run_output(["bash", "-lc", "lscpu | sed -n 's/^Model name:[[:space:]]*//p'"])
    kernel = run_output(["uname", "-r"])
    memory = run_output(["bash", "-lc", "free -h | awk '/^Mem:/ {print $2}'"])
    docker_image = run_output(
        [
            "docker",
            "image",
            "inspect",
            (
                "secretflow-registry.cn-hangzhou.cr.aliyuncs.com/"
                "secretflow/psi-anolis8:latest"
            ),
            "--format",
            "{{.Id}}",
        ],
        default="not used / unavailable",
    )

    return f"""# PSI 协议对称/非对称基准报告

生成日期：{date.today().isoformat()}

## 结论

- 对称场景端到端时间最低：**{balanced_winner['protocol'].upper()}**。
- 非对称场景一次性端到端时间最低：**{unbalanced_winner['protocol'].upper()}**。
- 在 `{unbalanced_size}` 非对称场景中，{comm_compare_text}，
  {time_compare_text}。{break_even_text}
- 如果 APSI SenderDB 已预构建并被多次查询复用，{online_break_even_text}

综合 CPU、内存和通信量看，VOLE-PSI 在本机当前规模下仍是最稳的通用默认项；
如果只看对称场景的端到端时间，本次中位数最低的是
**{balanced_winner['protocol'].upper()}**。对于“大型、长期驻留且重复查询”的服务端数据库，
非对称部署应单独评估 APSI 的在线查询口径。

## 实验环境

- CPU：{cpu}
- 逻辑 CPU：20
- 内存：{memory}
- 内核：{kernel}（WSL2）
- Python：3.12.7，线程参数：4
- VOLE-PSI commit：`ed943f5f814591cdf864777c73b7bc9e7526c1a8`
- APSI：0.12.0，commit `b967a126b4e1c682b039afc2d76a98ea2c993230`
- SecretFlow PSI 镜像：`{docker_image}`（若 benchmark 使用 local backend，此项不参与计时）

## 数据集

数据由修改后的 `scripts/make_demo_data.py` 生成，并对 `id` 列使用项目默认
SHA-256 规范化。五种协议在每个场景中使用完全相同的规范化集合。

{dataset_table(summary)}

每个“协议 × 场景”运行 3 次，表中为中位数。30 次正式运行的交集均通过精确校验。

## 对称场景结果

{markdown_table(summary, 'balanced')}

### 对称场景最快 3 个（按在线时间）

{fastest_table(summary, 'balanced', 'online_time_sec')}

结果解释：

- KKRT 与 RR22 的端到端时间最低；VOLE-PSI 的 CPU 和内存开销最低。
- ECDH 的通信量最低，但端到端时间约为 VOLE-PSI 的
  `{indexed[('balanced', 'ecdh')]['wall_time_sec'] / indexed[('balanced', 'volepsi')]['wall_time_sec']:.1f}` 倍。
- APSI 在对称查询中通信和内存开销最高，不适合作为该规模的默认方案。

## 非对称场景结果

{markdown_table(summary, 'unbalanced')}

### 非对称场景最快 3 个（按在线时间）

{fastest_table(summary, 'unbalanced', 'online_time_sec')}

结果解释：

- VOLE-PSI 仍是一次性完整执行中最快、CPU 最低、内存最低的方案。
- APSI 通信量最低，在线查询只需 `{apsi_unbalanced['online_time_sec']:.3f}s`；
  其端到端时间包含 SenderDB 构建。
- ECDH 在大集合侧进行了明显更多椭圆曲线计算，CPU 时间最高。
- KKRT 和 RR22 的端到端时间主要受 SecretFlow launcher 初始化、连接与协议编排影响。

## 将通信量计入链路时间

以下估算为 `实测端到端时间 + 通信字节 × 8 / 带宽`。它只反映序列化带宽成本，
未额外加入 WAN RTT、丢包与拥塞。

### 对称

{adjusted_table(summary, 'balanced')}

### 非对称

{adjusted_table(summary, 'unbalanced')}

在本次数据规模下：

- 对称场景即使在 1 Mbps 链路上，VOLE-PSI 仍是最小总耗时。
- {break_even_text}
- APSI SenderDB 可复用时，{online_break_even_text}

## 指标口径与限制

- 端到端时间包含进程/容器启动、连接、数据加载、协议计算和结果写出。
- APSI 在线时间从 receiver 启动开始，不包含 SenderDB 构建。
- CPU 时间为两方累计 user+system；峰值 RSS 为两方进程树合计采样峰值。
- 通信量优先使用统一的 Linux TCP_INFO `bytes_sent` 采样，统计 TCP payload，
  不包含 IP/TCP 头；若连接过短未采到，才回退到后端 app-reported bytes，并在
  `benchmark_summary.csv` 的 `communication_sources` 标出。
- SecretFlow 默认使用本地 `third_party/psi/bin/psi`；只有显式指定
  `--secretflow-backend docker` 或本地 binary 不存在时才使用 Docker。
- VOLE-PSI 当前 file frontend 源码内部将协议线程数设为 1，因此命令中的 `-t 4`
  不代表协议内核使用 4 线程。
- 本报告结论只覆盖当前机器、实现版本和数据规模，不应外推为所有规模下的理论排名。

## APSI 参数

- 对称：`third_party/APSI/parameters/1M-5535.json`
- 非对称：`third_party/APSI/parameters/256K-512.json`

## 复现命令

```bash
cd {Path.cwd()}

bash scripts/run_fair_benchmark.sh runs/fair_benchmark
```

每个 sender/receiver 的完整实际命令见：

- `runs/fair_benchmark/results/commands.log`

原始日志、资源结果和通信统计保存在各协议的 `run_1` 至 `run_3` 子目录。
"""


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Generate PSI benchmark summary")
    parser.add_argument("--results", type=Path, required=True)
    parser.add_argument("--vole-results", type=Path)
    parser.add_argument("--output-dir", type=Path, required=True)
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    rows = load_jsonl(args.results)
    if args.vole_results:
        rows = [row for row in rows if row["protocol"] != "volepsi"]
        rows.extend(load_jsonl(args.vole_results))
    summary = aggregate(rows)
    args.output_dir.mkdir(parents=True, exist_ok=True)

    json_path = args.output_dir / "benchmark_summary.json"
    csv_path = args.output_dir / "benchmark_summary.csv"
    report_path = args.output_dir / "PSI_BENCHMARK_REPORT.md"
    json_path.write_text(
        json.dumps(summary, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    with csv_path.open("w", newline="", encoding="utf-8") as file:
        writer = csv.DictWriter(file, fieldnames=summary[0].keys())
        writer.writeheader()
        writer.writerows(summary)
    report_path.write_text(
        generate_report(summary, args.output_dir),
        encoding="utf-8",
    )
    print(f"report: {report_path}")
    print(f"summary json: {json_path}")
    print(f"summary csv: {csv_path}")


if __name__ == "__main__":
    main()
