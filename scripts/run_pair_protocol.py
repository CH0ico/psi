#!/usr/bin/env python3
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import signal
import shlex
import subprocess
import sys
import time
from dataclasses import asdict, dataclass
from pathlib import Path

import psutil


PROJECT_ROOT = Path(__file__).resolve().parents[1]
APSI_ENGINES = {"apsi"}
SECRETFLOW_ENGINES = {"ecdh", "kkrt", "rr22"}
SUPPORTED_ENGINES = {"volepsi", "apsi", *SECRETFLOW_ENGINES}


@dataclass
class ProcessResult:
    role: str
    command: list[str]
    returncode: int | None
    backend_wall_time_sec: float | None
    cli_wall_time_sec: float
    log_path: str
    json_report: str
    output_path: str


def count_lines(path: Path) -> int:
    with path.open("rb") as file:
        return sum(1 for _ in file)


def read_set(path: Path) -> set[str]:
    if not path.exists():
        return set()
    return {
        line.strip().strip('"')
        for line in path.read_text(encoding="utf-8", errors="replace").splitlines()
        if line.strip()
    }


def net_io_snapshot() -> tuple[int, int] | None:
    try:
        counters = psutil.net_io_counters()
    except (OSError, psutil.Error):
        return None
    return counters.bytes_sent, counters.bytes_recv


def resolve_adaptive_psi(explicit: str | None) -> str:
    if explicit:
        return explicit
    local = PROJECT_ROOT / ".venv/bin/adaptive-psi"
    if local.exists() and os.access(local, os.X_OK):
        return str(local)
    resolved = shutil.which("adaptive-psi")
    if resolved:
        return resolved
    raise FileNotFoundError(
        "adaptive-psi not found. Activate .venv or pass --adaptive-psi."
    )


def wait_listening(port: int, proc: subprocess.Popen[str], timeout: float) -> None:
    deadline = time.monotonic() + timeout
    pattern = re.compile(rf":{port}\b")
    if shutil.which("ss"):
        probe = ["ss", "-ltn"]
    elif shutil.which("lsof"):
        probe = ["lsof", "-nP", "-iTCP", f"-sTCP:LISTEN"]
    else:
        probe = ["netstat", "-an"]
    while time.monotonic() < deadline:
        if proc.poll() is not None:
            raise RuntimeError("sender exited before opening its port")
        result = subprocess.run(probe, capture_output=True)
        probe_output = result.stdout.decode("utf-8", errors="replace")
        if result.returncode == 0 and pattern.search(probe_output):
            return
        time.sleep(0.02)
    raise RuntimeError(f"port {port} did not start listening within {timeout}s")


def terminate(proc: subprocess.Popen[str] | None) -> None:
    if not proc or proc.poll() is not None:
        return
    # Docker wrappers can daemonize/hand off the actual container process, so
    # process-group termination alone is insufficient on macOS.
    try:
        root = psutil.Process(proc.pid)
        descendants = root.children(recursive=True)
        for child in reversed(descendants):
            try:
                child.terminate()
            except psutil.Error:
                pass
        _, alive = psutil.wait_procs(descendants, timeout=2)
        for child in alive:
            try:
                child.kill()
            except psutil.Error:
                pass
    except psutil.Error:
        pass
    try:
        listed = subprocess.run(
            ["docker", "ps", "-q", "--filter", "label=adaptive-psi-platform=1"],
            capture_output=True,
            text=True,
            check=False,
        )
        ids = [item for item in listed.stdout.split() if item]
        if ids:
            subprocess.run(["docker", "rm", "-f", *ids], capture_output=True, check=False)
    except OSError:
        pass
    try:
        if os.name == "posix":
            os.killpg(proc.pid, signal.SIGTERM)
        else:
            proc.terminate()
    except (ProcessLookupError, PermissionError):
        return
    try:
        proc.wait(timeout=5)
    except subprocess.TimeoutExpired:
        try:
            if os.name == "posix":
                os.killpg(proc.pid, signal.SIGKILL)
            else:
                proc.kill()
        except (ProcessLookupError, PermissionError):
            pass
        proc.wait(timeout=5)


def build_command(
    *,
    adaptive_psi: str,
    input_path: Path,
    engine: str,
    mode: str,
    role: str,
    host: str,
    port: int,
    peer_count: int,
    threads: int,
    output_path: Path,
    report_path: Path,
    json_report_path: Path,
    config_path: Path | None = None,
) -> list[str]:
    command = [
        adaptive_psi,
        "run",
        str(input_path),
        "--engine",
        engine,
        "--mode",
        mode,
        "--role",
        role,
        "--host",
        host,
        "--port",
        str(port),
        "--peer-count",
        str(peer_count),
        "--threads",
        str(threads),
        "--out",
        str(output_path),
        "--report",
        str(report_path),
        "--json-report",
        str(json_report_path),
    ]
    if config_path is not None:
        command.extend(["--config", str(config_path)])
    return command


def process_wall_from_report(path: Path, fallback: float) -> float:
    if not path.exists():
        return fallback
    try:
        report = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        return fallback
    value = report.get("result", {}).get("wall_time_sec")
    return float(value) if isinstance(value, int | float) else fallback


def maybe_process_wall_from_report(path: Path) -> float | None:
    if not path.exists():
        return None
    try:
        report = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        return None
    value = report.get("result", {}).get("wall_time_sec")
    return float(value) if isinstance(value, int | float) else None


def load_report_result(path: Path) -> dict:
    if not path.exists():
        return {}
    try:
        report = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        return {}
    result = report.get("result", {})
    return result if isinstance(result, dict) else {}


def rough_party_bytes(path: Path) -> int:
    result = load_report_result(path)
    sent = result.get("bytes_sent") or 0
    received = result.get("bytes_received") or 0
    return int(sent) + int(received)


def write_synthetic_apsi_sender_report(
    *,
    report_path: Path,
    command: list[str],
    returncode: int | None,
    elapsed_sec: float,
    output_path: Path,
    log_path: Path,
    left_count: int,
    right_count: int,
) -> None:
    """Record wrapper-measured APSI sender lifetime.

    APSI sender is a service process. In the local pair runner it is stopped
    after the receiver query completes, so adaptive-psi itself normally cannot
    finish and write its JSON report. This synthetic report is deliberately
    marked as wrapper metadata instead of a backend-completed adaptive-psi run.
    """
    if report_path.exists() and report_path.stat().st_size > 0:
        return
    log_text = (
        log_path.read_text(encoding="utf-8", errors="replace")
        if log_path.exists()
        else ""
    )
    data = {
        "plan": {
            "engine": "apsi",
            "mode": "unbalanced",
            "reason": "synthetic APSI sender report generated by run_pair_protocol.py",
            "left_count": left_count,
            "right_count": right_count,
            "asymmetry_ratio": left_count / max(1, right_count),
            "expected_security": "backend dependent",
            "caveats": [
                "APSI sender is a long-running service and was terminated after receiver completed",
            ],
        },
        "result": {
            "engine": "apsi",
            "role": "sender",
            "command": command,
            "returncode": returncode,
            "wall_time_sec": elapsed_sec,
            "peak_rss_mb": None,
            "bytes_sent": None,
            "bytes_received": None,
            "output_path": str(output_path),
            "metadata": {
                "synthetic_report": True,
                "timing_source": "wrapper process lifetime",
            },
            "stdout_tail": log_text[-4000:],
            "stderr_tail": "",
        },
    }
    report_path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def launch(
    command: list[str],
    log_path: Path,
) -> tuple[subprocess.Popen[str], float]:
    log_path.parent.mkdir(parents=True, exist_ok=True)
    log_file = log_path.open("w", encoding="utf-8")
    started = time.perf_counter()
    proc = subprocess.Popen(
        command,
        stdout=log_file,
        stderr=subprocess.STDOUT,
        text=True,
        start_new_session=(os.name == "posix"),
    )
    proc._adaptive_psi_log_file = log_file  # type: ignore[attr-defined]
    proc._adaptive_psi_started_at = started  # type: ignore[attr-defined]
    return proc, started


def close_process_log(proc: subprocess.Popen[str] | None) -> None:
    if proc is None:
        return
    log_file = getattr(proc, "_adaptive_psi_log_file", None)
    if log_file:
        log_file.close()


def wait_proc(
    proc: subprocess.Popen[str],
    timeout: float,
) -> tuple[int, float]:
    started = getattr(proc, "_adaptive_psi_started_at", time.perf_counter())
    try:
        rc = proc.wait(timeout=timeout)
    except subprocess.TimeoutExpired:
        terminate(proc)
        raise RuntimeError(f"process timed out after {timeout}s")
    finally:
        close_process_log(proc)
    return rc, time.perf_counter() - started


def summarize(
    *,
    out_dir: Path,
    engine: str,
    left: Path,
    right: Path,
    receiver_output: Path,
    sender_result: ProcessResult,
    receiver_result: ProcessResult,
    total_wall_time_sec: float,
    second_party_started_after_sec: float,
    pair_bytes_sent: int | None,
    pair_bytes_received: int | None,
) -> dict:
    expected = read_set(left) & read_set(right)
    actual = read_set(receiver_output)
    # For the usual local launch order, non-APSI protocols start receiver first
    # and sender second. The sender backend time is therefore the cleanest quick
    # proxy for online protocol time without manual receiver-wait noise. APSI is
    # service-style, so the receiver query time is the comparable online proxy.
    online_proxy_time_sec = (
        receiver_result.backend_wall_time_sec
        if engine == "apsi"
        else sender_result.backend_wall_time_sec
    )
    if online_proxy_time_sec is None:
        online_proxy_time_sec = (
            receiver_result.cli_wall_time_sec
            if engine == "apsi"
            else sender_result.cli_wall_time_sec
        )
    online_proxy_source = (
        "receiver_backend_wall_time_sec"
        if engine == "apsi"
        else "sender_backend_wall_time_sec"
    )
    if (
        online_proxy_source == "receiver_backend_wall_time_sec"
        and receiver_result.backend_wall_time_sec is None
    ) or (
        online_proxy_source == "sender_backend_wall_time_sec"
        and sender_result.backend_wall_time_sec is None
    ):
        online_proxy_source = (
            "receiver_cli_wall_time_sec"
            if engine == "apsi"
            else "sender_cli_wall_time_sec"
        )

    pair_communication_bytes = (
        None
        if pair_bytes_sent is None and pair_bytes_received is None
        else int(pair_bytes_sent or 0) + int(pair_bytes_received or 0)
    )
    report_communication_bytes = rough_party_bytes(Path(sender_result.json_report)) + rough_party_bytes(
        Path(receiver_result.json_report)
    )
    summary = {
        "engine": engine,
        "left": str(left),
        "right": str(right),
        "left_count": len(read_set(left)),
        "right_count": len(read_set(right)),
        "expected_intersection": len(expected),
        "actual_intersection": len(actual),
        "verified": actual == expected,
        "missing": len(expected - actual),
        "extra": len(actual - expected),
        "total_wall_time_sec": total_wall_time_sec,
        "second_party_started_after_sec": second_party_started_after_sec,
        "online_proxy_time_sec": online_proxy_time_sec,
        "online_proxy_source": online_proxy_source,
        "pair_bytes_sent": pair_bytes_sent,
        "pair_bytes_received": pair_bytes_received,
        "pair_communication_bytes": pair_communication_bytes,
        "pair_communication_source": (
            "psutil.net_io_counters pair delta"
            if pair_communication_bytes is not None
            else None
        ),
        "report_communication_bytes": report_communication_bytes,
        "report_communication_source": "sum of per adaptive-psi JSON reports",
        "sender": asdict(sender_result),
        "receiver": asdict(receiver_result),
    }
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / f"{engine}_pair_summary.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    lines = [
        f"# {engine.upper()} pair run summary",
        "",
        f"- Verified: `{summary['verified']}`",
        f"- Expected intersection: `{summary['expected_intersection']}`",
        f"- Actual intersection: `{summary['actual_intersection']}`",
        f"- Total wall time: `{total_wall_time_sec:.6f}` sec",
        f"- Online proxy time: `{online_proxy_time_sec}` sec",
        f"- Online proxy source: `{online_proxy_source}`",
        f"- Pair communication rough bytes: `{pair_communication_bytes}`",
        f"- Pair communication source: `{summary['pair_communication_source']}`",
        f"- Report communication rough bytes: `{report_communication_bytes}`",
        f"- Second party started after: `{second_party_started_after_sec:.6f}` sec",
        f"- Sender CLI wall time: `{sender_result.cli_wall_time_sec:.6f}` sec",
        f"- Receiver CLI wall time: `{receiver_result.cli_wall_time_sec:.6f}` sec",
        f"- Sender backend wall time: `{sender_result.backend_wall_time_sec}` sec",
        f"- Receiver backend wall time: `{receiver_result.backend_wall_time_sec}` sec",
        f"- Receiver output: `{receiver_output}`",
        "",
        "## Commands",
        "",
        "### Receiver",
        "",
        "```bash",
        shlex.join(receiver_result.command),
        "```",
        "",
        "### Sender",
        "",
        "```bash",
        shlex.join(sender_result.command),
        "```",
        "",
    ]
    (out_dir / f"{engine}_pair_summary.md").write_text(
        "\n".join(lines),
        encoding="utf-8",
    )
    return summary


def run_pair(args: argparse.Namespace) -> dict:
    engine = args.engine.lower()
    if engine not in SUPPORTED_ENGINES:
        raise ValueError(f"unsupported engine: {engine}")

    adaptive_psi = resolve_adaptive_psi(args.adaptive_psi)
    left = args.left.resolve()
    right = args.right.resolve()
    out_dir = args.out_dir.resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    mode = args.mode or ("unbalanced" if engine == "apsi" else "balanced")

    sender_output = out_dir / f"party_a_{engine}.csv"
    receiver_output = out_dir / f"party_b_{engine}.csv"
    if engine == "apsi":
        sender_output = out_dir / "party_a_apsi_sender.log"
        receiver_output = out_dir / "party_b_apsi_intersection.out"

    sender_report = out_dir / f"party_a_{engine}_report.md"
    receiver_report = out_dir / f"party_b_{engine}_report.md"
    sender_json = out_dir / f"party_a_{engine}_report.json"
    receiver_json = out_dir / f"party_b_{engine}_report.json"
    sender_log = out_dir / f"party_a_{engine}_cli.log"
    receiver_log = out_dir / f"party_b_{engine}_cli.log"

    sender_cmd = build_command(
        adaptive_psi=adaptive_psi,
        input_path=left,
        engine=engine,
        mode=mode,
        role="sender",
        host=args.host,
        port=args.port,
        peer_count=count_lines(right),
        threads=args.threads,
        output_path=sender_output,
        report_path=sender_report,
        json_report_path=sender_json,
        config_path=args.config,
    )
    receiver_cmd = build_command(
        adaptive_psi=adaptive_psi,
        input_path=right,
        engine=engine,
        mode=mode,
        role="receiver",
        host=args.host,
        port=args.port,
        peer_count=count_lines(left),
        threads=args.threads,
        output_path=receiver_output,
        report_path=receiver_report,
        json_report_path=receiver_json,
        config_path=args.config,
    )

    sender_proc: subprocess.Popen[str] | None = None
    receiver_proc: subprocess.Popen[str] | None = None
    total_start = time.perf_counter()
    sender_started = receiver_started = total_start
    sender_rc: int | None = None
    receiver_rc: int | None = None
    sender_cli_elapsed = receiver_cli_elapsed = 0.0
    sender_backend_elapsed: float | None = None
    receiver_backend_elapsed: float | None = None
    pair_net_before = net_io_snapshot()
    try:
        if engine == "apsi":
            sender_proc, sender_started = launch(sender_cmd, sender_log)
            wait_listening(args.port, sender_proc, args.listen_timeout)
            receiver_proc, receiver_started = launch(receiver_cmd, receiver_log)
            receiver_rc, receiver_cli_elapsed = wait_proc(receiver_proc, args.timeout)
            receiver_backend_elapsed = maybe_process_wall_from_report(receiver_json)
            terminate(sender_proc)
            close_process_log(sender_proc)
            sender_rc = sender_proc.returncode
            sender_cli_elapsed = time.perf_counter() - sender_started
            sender_backend_elapsed = maybe_process_wall_from_report(sender_json)
            write_synthetic_apsi_sender_report(
                report_path=sender_json,
                command=sender_cmd,
                returncode=sender_rc,
                elapsed_sec=sender_cli_elapsed,
                output_path=sender_output,
                log_path=sender_log,
                left_count=count_lines(left),
                right_count=count_lines(right),
            )
        else:
            receiver_proc, receiver_started = launch(receiver_cmd, receiver_log)
            time.sleep(args.delay)
            sender_proc, sender_started = launch(sender_cmd, sender_log)
            sender_rc, sender_cli_elapsed = wait_proc(sender_proc, args.timeout)
            receiver_rc, receiver_cli_elapsed = wait_proc(receiver_proc, args.timeout)
            sender_backend_elapsed = maybe_process_wall_from_report(sender_json)
            receiver_backend_elapsed = maybe_process_wall_from_report(receiver_json)
    finally:
        terminate(sender_proc)
        terminate(receiver_proc)
        close_process_log(sender_proc)
        close_process_log(receiver_proc)

    total_wall = time.perf_counter() - total_start
    pair_net_after = net_io_snapshot()
    pair_bytes_sent: int | None = None
    pair_bytes_received: int | None = None
    if pair_net_before is not None and pair_net_after is not None:
        pair_bytes_sent = max(0, pair_net_after[0] - pair_net_before[0])
        pair_bytes_received = max(0, pair_net_after[1] - pair_net_before[1])
    sender_result = ProcessResult(
        role="sender",
        command=sender_cmd,
        returncode=sender_rc,
        backend_wall_time_sec=sender_backend_elapsed,
        cli_wall_time_sec=sender_cli_elapsed,
        log_path=str(sender_log),
        json_report=str(sender_json),
        output_path=str(sender_output),
    )
    receiver_result = ProcessResult(
        role="receiver",
        command=receiver_cmd,
        returncode=receiver_rc,
        backend_wall_time_sec=receiver_backend_elapsed,
        cli_wall_time_sec=receiver_cli_elapsed,
        log_path=str(receiver_log),
        json_report=str(receiver_json),
        output_path=str(receiver_output),
    )
    summary = summarize(
        out_dir=out_dir,
        engine=engine,
        left=left,
        right=right,
        receiver_output=receiver_output,
        sender_result=sender_result,
        receiver_result=receiver_result,
        total_wall_time_sec=total_wall,
        second_party_started_after_sec=(
            receiver_started - sender_started
            if engine == "apsi"
            else sender_started - receiver_started
        ),
        pair_bytes_sent=pair_bytes_sent,
        pair_bytes_received=pair_bytes_received,
    )
    print(
        "done "
        f"engine={engine} verified={summary['verified']} "
        f"expected={summary['expected_intersection']} "
        f"actual={summary['actual_intersection']} "
        f"total={summary['total_wall_time_sec']:.4f}s "
        f"online_proxy={summary['online_proxy_time_sec']} "
        f"sender_cli={sender_result.cli_wall_time_sec:.4f}s "
        f"receiver_cli={receiver_result.cli_wall_time_sec:.4f}s "
        f"sender_backend={sender_result.backend_wall_time_sec} "
        f"receiver_backend={receiver_result.backend_wall_time_sec} "
        f"pair_comm_bytes={summary['pair_communication_bytes']} "
        f"out={receiver_output}"
    )
    print(f"summary_json={out_dir / f'{engine}_pair_summary.json'}")
    print(f"summary_md={out_dir / f'{engine}_pair_summary.md'}")
    if receiver_rc not in {0, None}:
        tail = receiver_log.read_text(encoding="utf-8", errors="replace")[-2000:]
        raise RuntimeError(f"receiver failed: rc={receiver_rc}; log_tail={tail}")
    if engine != "apsi" and sender_rc not in {0, None}:
        tail = sender_log.read_text(encoding="utf-8", errors="replace")[-2000:]
        raise RuntimeError(f"sender failed: rc={sender_rc}; log_tail={tail}")
    if engine == "apsi" and sender_rc not in {0, -signal.SIGTERM, None}:
        tail = sender_log.read_text(encoding="utf-8", errors="replace")[-2000:]
        raise RuntimeError(f"APSI sender failed unexpectedly: rc={sender_rc}; log_tail={tail}")
    if not summary["verified"]:
        raise RuntimeError("intersection verification failed: output does not match expected set")
    return summary


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Launch sender and receiver adaptive-psi commands with controlled timing",
    )
    parser.add_argument("--engine", required=True, choices=sorted(SUPPORTED_ENGINES))
    parser.add_argument("--left", type=Path, required=True, help="party A/sender input")
    parser.add_argument("--right", type=Path, required=True, help="party B/receiver input")
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--out-dir", type=Path, required=True)
    parser.add_argument("--mode", choices=("balanced", "unbalanced"))
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--threads", type=int, default=4)
    parser.add_argument(
        "--delay",
        type=float,
        default=0.05,
        help="Delay between receiver and sender launch for non-APSI engines",
    )
    parser.add_argument("--timeout", type=float, default=900)
    parser.add_argument("--listen-timeout", type=float, default=300)
    parser.add_argument("--adaptive-psi", help="Path to adaptive-psi executable")
    parser.add_argument("--config", type=Path, help="Optional adaptive-psi config file")
    return parser.parse_args()


def main() -> None:
    try:
        run_pair(parse_args())
    except Exception as exc:
        print(f"error: {exc}", file=sys.stderr)
        raise SystemExit(1)


if __name__ == "__main__":
    main()
