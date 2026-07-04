#!/usr/bin/env python3
from __future__ import annotations

import argparse
import csv
import json
import shlex
import statistics
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterable


SCRIPT_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = SCRIPT_DIR.parent
sys.path.insert(0, str(SCRIPT_DIR))

from run_pair_protocol import (  # noqa: E402
    SUPPORTED_ENGINES,
    resolve_adaptive_psi,
    run_pair,
)


@dataclass(frozen=True)
class ScenarioSpec:
    name: str
    left_count: int
    right_count: int
    intersection_count: int
    seed: int


def parse_csv_list(value: str) -> list[str]:
    return [item.strip() for item in value.split(",") if item.strip()]


def run_checked(command: list[str], *, cwd: Path, commands_log: Path) -> None:
    with commands_log.open("a", encoding="utf-8") as file:
        file.write(shlex.join(command) + "\n")
    result = subprocess.run(
        command,
        cwd=cwd,
        capture_output=True,
        text=True,
    )
    if result.returncode != 0:
        raise RuntimeError(
            "command failed\n"
            f"command: {shlex.join(command)}\n"
            f"returncode: {result.returncode}\n"
            f"stdout:\n{result.stdout[-4000:]}\n"
            f"stderr:\n{result.stderr[-4000:]}"
        )


def median_or_none(values: Iterable[Any]) -> float | None:
    numeric = [float(value) for value in values if isinstance(value, int | float)]
    if not numeric:
        return None
    return float(statistics.median(numeric))


def read_jsonl(path: Path) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    if not path.exists():
        return rows
    with path.open("r", encoding="utf-8") as file:
        for line in file:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


def write_jsonl_row(path: Path, row: dict[str, Any]) -> None:
    with path.open("a", encoding="utf-8") as file:
        file.write(json.dumps(row, ensure_ascii=False) + "\n")


def generate_and_normalize_data(
    *,
    scenario: ScenarioSpec,
    data_dir: Path,
    adaptive_psi: str,
    python: str,
    commands_log: Path,
) -> tuple[Path, Path]:
    scenario_dir = data_dir / scenario.name
    scenario_dir.mkdir(parents=True, exist_ok=True)
    run_checked(
        [
            python,
            str(PROJECT_ROOT / "scripts/make_demo_data.py"),
            "--left-size",
            str(scenario.left_count),
            "--right-size",
            str(scenario.right_count),
            "--intersection-size",
            str(scenario.intersection_count),
            "--seed",
            str(scenario.seed),
            "--out-dir",
            str(scenario_dir),
        ],
        cwd=PROJECT_ROOT,
        commands_log=commands_log,
    )
    left_set = scenario_dir / "left.set"
    right_set = scenario_dir / "right.set"
    run_checked(
        [
            adaptive_psi,
            "normalize",
            str(scenario_dir / "left.csv"),
            "--key-col",
            "id",
            "--out",
            str(left_set),
        ],
        cwd=PROJECT_ROOT,
        commands_log=commands_log,
    )
    run_checked(
        [
            adaptive_psi,
            "normalize",
            str(scenario_dir / "right.csv"),
            "--key-col",
            "id",
            "--out",
            str(right_set),
        ],
        cwd=PROJECT_ROOT,
        commands_log=commands_log,
    )
    return left_set, right_set


def select_apsi_params(query_count: int) -> Path | None:
    """Return an APSI params file when the default query_2048 profile is too small."""
    if query_count > 5_535:
        return (PROJECT_ROOT / "third_party/APSI/parameters/1M-11041.json").resolve()
    if query_count > 2_048:
        return (PROJECT_ROOT / "third_party/APSI/parameters/1M-5535.json").resolve()
    return None


def write_apsi_config(run_dir: Path, query_count: int) -> Path | None:
    params = select_apsi_params(query_count)
    if params is None:
        return None
    if not params.exists():
        raise FileNotFoundError(f"APSI params file not found: {params}")
    config_path = run_dir / "apsi_runtime_config.yaml"
    config_path.write_text(
        "apsi:\n"
        f"  params_file: {json.dumps(str(params))}\n",
        encoding="utf-8",
    )
    return config_path


def flatten_summary(
    *,
    scenario: ScenarioSpec,
    protocol: str,
    repetition: int,
    summary: dict[str, Any],
) -> dict[str, Any]:
    sender = summary.get("sender", {})
    receiver = summary.get("receiver", {})
    pair_comm = summary.get("pair_communication_bytes")
    report_comm = summary.get("report_communication_bytes")
    communication_bytes = pair_comm if isinstance(pair_comm, int) else report_comm
    communication_source = (
        summary.get("pair_communication_source")
        if isinstance(pair_comm, int)
        else summary.get("report_communication_source")
    )
    return {
        "scenario": scenario.name,
        "protocol": protocol,
        "repetition": repetition,
        "left_count": summary.get("left_count", scenario.left_count),
        "right_count": summary.get("right_count", scenario.right_count),
        "expected_intersection": summary.get(
            "expected_intersection", scenario.intersection_count
        ),
        "actual_intersection": summary.get("actual_intersection"),
        "verified": bool(summary.get("verified")),
        "total_wall_time_sec": summary.get("total_wall_time_sec"),
        "online_proxy_time_sec": summary.get("online_proxy_time_sec"),
        "online_proxy_source": summary.get("online_proxy_source"),
        "sender_cli_wall_time_sec": sender.get("cli_wall_time_sec"),
        "receiver_cli_wall_time_sec": receiver.get("cli_wall_time_sec"),
        "sender_backend_wall_time_sec": sender.get("backend_wall_time_sec"),
        "receiver_backend_wall_time_sec": receiver.get("backend_wall_time_sec"),
        "pair_bytes_sent": summary.get("pair_bytes_sent"),
        "pair_bytes_received": summary.get("pair_bytes_received"),
        "communication_bytes": communication_bytes,
        "communication_source": communication_source,
        "sender_returncode": sender.get("returncode"),
        "receiver_returncode": receiver.get("returncode"),
        "sender_command": shlex.join(sender.get("command", [])),
        "receiver_command": shlex.join(receiver.get("command", [])),
        "receiver_output": receiver.get("output_path"),
        "summary_json": str(
            Path(sender.get("json_report", "")).parent / f"{protocol}_pair_summary.json"
        )
        if sender.get("json_report")
        else None,
    }


def aggregate_rows(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    groups: dict[tuple[str, str], list[dict[str, Any]]] = {}
    for row in rows:
        groups.setdefault((row["scenario"], row["protocol"]), []).append(row)

    aggregated: list[dict[str, Any]] = []
    for (scenario, protocol), samples in sorted(groups.items()):
        first = samples[0]
        aggregated.append(
            {
                "scenario": scenario,
                "protocol": protocol,
                "repetitions": len(samples),
                "left_count": first.get("left_count"),
                "right_count": first.get("right_count"),
                "expected_intersection": first.get("expected_intersection"),
                "verified": all(sample.get("verified") for sample in samples),
                "total_wall_time_sec": median_or_none(
                    sample.get("total_wall_time_sec") for sample in samples
                ),
                "online_proxy_time_sec": median_or_none(
                    sample.get("online_proxy_time_sec") for sample in samples
                ),
                "sender_cli_wall_time_sec": median_or_none(
                    sample.get("sender_cli_wall_time_sec") for sample in samples
                ),
                "receiver_cli_wall_time_sec": median_or_none(
                    sample.get("receiver_cli_wall_time_sec") for sample in samples
                ),
                "sender_backend_wall_time_sec": median_or_none(
                    sample.get("sender_backend_wall_time_sec") for sample in samples
                ),
                "receiver_backend_wall_time_sec": median_or_none(
                    sample.get("receiver_backend_wall_time_sec") for sample in samples
                ),
                "communication_bytes": int(
                    median_or_none(sample.get("communication_bytes") for sample in samples)
                    or 0
                ),
                "communication_sources": ",".join(
                    sorted(
                        {
                            str(sample.get("communication_source"))
                            for sample in samples
                            if sample.get("communication_source")
                        }
                    )
                ),
            }
        )
    return aggregated


def write_summary_csv(path: Path, rows: list[dict[str, Any]]) -> None:
    fieldnames = [
        "scenario",
        "protocol",
        "repetitions",
        "left_count",
        "right_count",
        "expected_intersection",
        "verified",
        "total_wall_time_sec",
        "online_proxy_time_sec",
        "sender_cli_wall_time_sec",
        "receiver_cli_wall_time_sec",
        "sender_backend_wall_time_sec",
        "receiver_backend_wall_time_sec",
        "communication_bytes",
        "communication_sources",
    ]
    with path.open("w", newline="", encoding="utf-8") as file:
        writer = csv.DictWriter(file, fieldnames=fieldnames)
        writer.writeheader()
        for row in rows:
            writer.writerow(row)


def seconds(value: Any) -> str:
    return f"{float(value):.4f}" if isinstance(value, int | float) else "N/A"


def mib(value: Any) -> str:
    return f"{float(value) / 1024 / 1024:.3f}" if isinstance(value, int | float) else "N/A"


def write_markdown_report(
    *,
    path: Path,
    summary_rows: list[dict[str, Any]],
    commands_log: Path,
    raw_results: Path,
    summary_csv: Path,
) -> None:
    lines = [
        "# Adaptive-PSI CLI Benchmark Report",
        "",
        "本报告所有协议运行均通过 `adaptive-psi run` 发起；未直接调用 "
        "`frontend`、`sender_cli`、`receiver_cli` 或 `psi --config`。",
        "",
        "## Method",
        "",
        "- 输入数据由 `scripts/make_demo_data.py` 生成，再由 `adaptive-psi normalize` 归一化。",
        "- 每次运行都会比较 receiver 输出与本地集合交集，`verified=True` 才认为结果有效。",
        "- 通信开销使用 `psutil.net_io_counters()` 在 pair 启动前后取差值，是同机 host-wide 粗测。",
        "- `total_wall_time_sec` 是 wrapper 从第一方启动到双方清理完成的总耗时。",
        "- `online_proxy_time_sec` 对 APSI 使用 receiver 查询耗时，对其他协议使用 sender 耗时；该字段用于减少等待另一方启动造成的偏差。",
        "",
        "## Summary",
        "",
        "| Scenario | Protocol | Verified | Total wall(s) | Online proxy(s) | Sender CLI(s) | Receiver CLI(s) | Comm(MiB) |",
        "|---|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for row in summary_rows:
        lines.append(
            "| {scenario} | {protocol} | {verified} | {total} | {online} | "
            "{sender} | {receiver} | {comm} |".format(
                scenario=row["scenario"],
                protocol=str(row["protocol"]).upper(),
                verified=row["verified"],
                total=seconds(row.get("total_wall_time_sec")),
                online=seconds(row.get("online_proxy_time_sec")),
                sender=seconds(row.get("sender_cli_wall_time_sec")),
                receiver=seconds(row.get("receiver_cli_wall_time_sec")),
                comm=mib(row.get("communication_bytes")),
            )
        )

    scenarios = sorted({row["scenario"] for row in summary_rows})
    lines.extend(["", "## Fastest 3 by online proxy", ""])
    for scenario in scenarios:
        rows = [
            row
            for row in summary_rows
            if row["scenario"] == scenario
            and isinstance(row.get("online_proxy_time_sec"), int | float)
        ]
        rows.sort(key=lambda row: float(row["online_proxy_time_sec"]))
        lines.append(f"### {scenario}")
        lines.append("")
        for index, row in enumerate(rows[:3], 1):
            lines.append(
                f"{index}. {str(row['protocol']).upper()} - "
                f"{seconds(row['online_proxy_time_sec'])}s, "
                f"通信约 {mib(row['communication_bytes'])} MiB"
            )
        if not rows:
            lines.append("No successful runs.")
        lines.append("")

    lines.extend(["", "## Fastest 3 by sender CLI time", ""])
    for scenario in scenarios:
        rows = [
            row
            for row in summary_rows
            if row["scenario"] == scenario
            and isinstance(row.get("sender_cli_wall_time_sec"), int | float)
        ]
        rows.sort(key=lambda row: float(row["sender_cli_wall_time_sec"]))
        lines.append(f"### {scenario}")
        lines.append("")
        for index, row in enumerate(rows[:3], 1):
            lines.append(
                f"{index}. {str(row['protocol']).upper()} - "
                f"{seconds(row['sender_cli_wall_time_sec'])}s, "
                f"通信约 {mib(row['communication_bytes'])} MiB"
            )
        if not rows:
            lines.append("No successful runs.")
        lines.append("")

    lines.extend(
        [
            "## Artifacts",
            "",
            f"- Raw results: `{raw_results}`",
            f"- Summary CSV: `{summary_csv}`",
            f"- Exact command log: `{commands_log}`",
            "",
        ]
    )
    path.write_text("\n".join(lines), encoding="utf-8")


def scenario_specs(args: argparse.Namespace) -> list[ScenarioSpec]:
    specs = [
        ScenarioSpec(
            name="balanced",
            left_count=args.balanced_left,
            right_count=args.balanced_right,
            intersection_count=args.balanced_intersection,
            seed=args.balanced_seed,
        ),
        ScenarioSpec(
            name="unbalanced",
            left_count=args.unbalanced_left,
            right_count=args.unbalanced_right,
            intersection_count=args.unbalanced_intersection,
            seed=args.unbalanced_seed,
        ),
    ]
    selected = set(parse_csv_list(args.scenarios))
    return [spec for spec in specs if spec.name in selected]


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Benchmark PSI protocols using only adaptive-psi run commands",
    )
    parser.add_argument("--output-dir", type=Path, default=Path("runs/adaptive_cli_benchmark"))
    parser.add_argument("--repeats", type=int, default=3)
    parser.add_argument("--threads", type=int, default=4)
    parser.add_argument("--protocols", default="volepsi,ecdh,kkrt,rr22,apsi")
    parser.add_argument("--scenarios", default="balanced,unbalanced")
    parser.add_argument("--skip-balanced-apsi", action="store_true")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--base-port", type=int, default=23000)
    parser.add_argument("--delay", type=float, default=0.05)
    parser.add_argument("--timeout", type=float, default=900)
    parser.add_argument("--listen-timeout", type=float, default=300)
    parser.add_argument("--adaptive-psi", help="Path to adaptive-psi executable")
    parser.add_argument("--python", default=sys.executable)
    parser.add_argument("--balanced-left", type=int, default=10_000)
    parser.add_argument("--balanced-right", type=int, default=10_000)
    parser.add_argument("--balanced-intersection", type=int, default=1_000)
    parser.add_argument("--balanced-seed", type=int, default=20260625)
    parser.add_argument("--unbalanced-left", type=int, default=100_000)
    parser.add_argument("--unbalanced-right", type=int, default=10_000)
    parser.add_argument("--unbalanced-intersection", type=int, default=1_000)
    parser.add_argument("--unbalanced-seed", type=int, default=20260626)
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    if args.repeats < 1:
        raise ValueError("--repeats must be >= 1")

    protocols = parse_csv_list(args.protocols)
    unsupported = set(protocols) - SUPPORTED_ENGINES
    if unsupported:
        raise ValueError(f"unsupported protocols: {sorted(unsupported)}")

    adaptive_psi = resolve_adaptive_psi(args.adaptive_psi)
    output_dir = args.output_dir.resolve()
    data_dir = output_dir / "data"
    results_dir = output_dir / "results"
    raw_results = results_dir / "raw_results.jsonl"
    commands_log = results_dir / "commands.log"
    summary_csv = output_dir / "benchmark_summary.csv"
    report_md = output_dir / "ADAPTIVE_CLI_BENCHMARK_REPORT.md"

    results_dir.mkdir(parents=True, exist_ok=True)
    raw_results.write_text("", encoding="utf-8")
    commands_log.write_text(
        "# Every protocol command below is launched via adaptive-psi run.\n\n",
        encoding="utf-8",
    )

    scenarios = scenario_specs(args)
    protocol_offsets = {protocol: index * 10 for index, protocol in enumerate(protocols)}

    generated_sets: dict[str, tuple[Path, Path]] = {}
    for scenario in scenarios:
        generated_sets[scenario.name] = generate_and_normalize_data(
            scenario=scenario,
            data_dir=data_dir,
            adaptive_psi=adaptive_psi,
            python=args.python,
            commands_log=commands_log,
        )

    for scenario_index, scenario in enumerate(scenarios):
        left_set, right_set = generated_sets[scenario.name]
        for repetition in range(1, args.repeats + 1):
            for protocol in protocols:
                if (
                    args.skip_balanced_apsi
                    and scenario.name == "balanced"
                    and protocol == "apsi"
                ):
                    continue
                port = (
                    args.base_port
                    + scenario_index * 1000
                    + repetition * 100
                    + protocol_offsets[protocol]
                )
                run_dir = results_dir / scenario.name / protocol / f"run_{repetition}"
                run_dir.mkdir(parents=True, exist_ok=True)
                config_path = (
                    write_apsi_config(run_dir, scenario.right_count)
                    if protocol == "apsi"
                    else None
                )
                pair_args = argparse.Namespace(
                    engine=protocol,
                    left=left_set,
                    right=right_set,
                    port=port,
                    out_dir=run_dir,
                    mode=None,
                    host=args.host,
                    threads=args.threads,
                    delay=args.delay,
                    timeout=args.timeout,
                    listen_timeout=args.listen_timeout,
                    adaptive_psi=adaptive_psi,
                    config=config_path,
                )
                print(
                    f"[{scenario.name}] run={repetition} protocol={protocol} "
                    f"left={scenario.left_count} right={scenario.right_count}",
                    flush=True,
                )
                summary = run_pair(pair_args)
                row = flatten_summary(
                    scenario=scenario,
                    protocol=protocol,
                    repetition=repetition,
                    summary=summary,
                )
                write_jsonl_row(raw_results, row)
                with commands_log.open("a", encoding="utf-8") as file:
                    file.write(
                        f"\n# {scenario.name} run={repetition} protocol={protocol}\n"
                        f"{row['receiver_command']}\n"
                        f"{row['sender_command']}\n"
                    )

    rows = read_jsonl(raw_results)
    summary_rows = aggregate_rows(rows)
    write_summary_csv(summary_csv, summary_rows)
    write_markdown_report(
        path=report_md,
        summary_rows=summary_rows,
        commands_log=commands_log,
        raw_results=raw_results,
        summary_csv=summary_csv,
    )
    print(f"raw results: {raw_results}")
    print(f"summary csv: {summary_csv}")
    print(f"report: {report_md}")
    print(f"commands: {commands_log}")


if __name__ == "__main__":
    main()
