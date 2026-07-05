#!/usr/bin/env python3
from __future__ import annotations

import argparse
import csv
import json
import os
import re
import shlex
import socket
import subprocess
import threading
import time
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Iterable

import psutil


PROJECT_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_IMAGE = (
    "secretflow-registry.cn-hangzhou.cr.aliyuncs.com/"
    "secretflow/psi-anolis8:latest"
)
SECRETFLOW_PROTOCOLS = {"ecdh", "kkrt", "rr22"}


@dataclass
class BenchmarkResult:
    scenario: str
    protocol: str
    repetition: int
    left_count: int
    right_count: int
    expected_intersection: int
    actual_intersection: int
    verified: bool
    wall_time_sec: float
    online_time_sec: float
    sender_time_sec: float
    receiver_time_sec: float
    cpu_time_sec: float
    peak_rss_mb: float
    tcp_payload_bytes: int
    app_reported_bytes: int | None
    communication_bytes: int
    communication_source: str
    sender_returncode: int
    receiver_returncode: int
    output_path: str
    traffic_trace_path: str
    sender_command: str
    receiver_command: str
    notes: str


class ResourceSampler:
    def __init__(self, interval: float = 0.05):
        self.interval = interval
        self._root_pids: set[int] = set()
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._cpu_by_pid: dict[int, float] = {}
        self.peak_rss_bytes = 0

    def add_pid(self, pid: int | None) -> None:
        if pid and pid > 0:
            with self._lock:
                self._root_pids.add(pid)

    def start(self) -> None:
        self._thread = threading.Thread(target=self._run, daemon=True)
        self._thread.start()

    def stop(self) -> tuple[float, float]:
        self._stop.set()
        if self._thread:
            self._thread.join(timeout=2)
        return (
            sum(self._cpu_by_pid.values()),
            self.peak_rss_bytes / 1024 / 1024,
        )

    def _run(self) -> None:
        while not self._stop.is_set():
            with self._lock:
                roots = tuple(self._root_pids)
            processes: dict[int, psutil.Process] = {}
            for pid in roots:
                try:
                    root = psutil.Process(pid)
                    processes[root.pid] = root
                    for child in root.children(recursive=True):
                        processes[child.pid] = child
                except psutil.Error:
                    continue

            current_rss = 0
            for pid, proc in processes.items():
                try:
                    current_rss += proc.memory_info().rss
                    cpu = proc.cpu_times()
                    self._cpu_by_pid[pid] = max(
                        self._cpu_by_pid.get(pid, 0.0),
                        cpu.user + cpu.system,
                    )
                except psutil.Error:
                    continue
            self.peak_rss_bytes = max(self.peak_rss_bytes, current_rss)
            self._stop.wait(self.interval)


class SocketTrafficSampler:
    def __init__(self, trace_path: Path, ports: Iterable[int], interval: float = 0.001):
        self.trace_path = trace_path
        self.port_pattern = re.compile(
            r":(?:" + "|".join(str(port) for port in ports) + r")\b"
        )
        self.interval = interval
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._max_sent: dict[str, int] = {}
        self._max_received: dict[str, int] = {}
        self._error: str | None = None

    def start(self) -> None:
        self.trace_path.parent.mkdir(parents=True, exist_ok=True)
        self._thread = threading.Thread(target=self._run, daemon=True)
        self._thread.start()

    def stop(self) -> int:
        self._stop.set()
        if self._thread:
            self._thread.join(timeout=2)
        payload_bytes = sum(self._max_sent.values())
        self.trace_path.write_text(
            json.dumps(
                {
                    "method": "ss -tin TCP_INFO sampling",
                    "tcp_payload_bytes": payload_bytes,
                    "max_bytes_sent_by_endpoint": self._max_sent,
                    "max_bytes_received_by_endpoint": self._max_received,
                    "error": self._error,
                },
                indent=2,
            ),
            encoding="utf-8",
        )
        return payload_bytes

    def _run(self) -> None:
        while not self._stop.is_set():
            self._sample()
            self._stop.wait(self.interval)
        self._sample()

    def _sample(self) -> None:
        try:
            result = subprocess.run(
                ["ss", "-tinH"],
                capture_output=True,
                text=True,
            )
        except FileNotFoundError:
            self._error = "ss command not found"
            self._stop.set()
            return
        if result.returncode != 0:
            self._error = result.stderr.strip() or f"ss exited {result.returncode}"
            return
        endpoint: str | None = None
        for line in result.stdout.splitlines():
            if line and not line[0].isspace():
                endpoint = None
                if not self.port_pattern.search(line):
                    continue
                fields = line.split()
                if len(fields) >= 5:
                    endpoint = f"{fields[3]}->{fields[4]}"
                continue
            if not endpoint:
                continue
            sent_match = re.search(r"\bbytes_sent:(\d+)", line)
            received_match = re.search(r"\bbytes_received:(\d+)", line)
            if sent_match:
                self._max_sent[endpoint] = max(
                    self._max_sent.get(endpoint, 0),
                    int(sent_match.group(1)),
                )
            if received_match:
                self._max_received[endpoint] = max(
                    self._max_received.get(endpoint, 0),
                    int(received_match.group(1)),
                )


def shell_join(command: list[str]) -> str:
    return shlex.join(command)


def first_executable(candidates: Iterable[Path]) -> Path | None:
    for candidate in candidates:
        expanded = candidate.expanduser()
        search_paths = (
            [expanded]
            if expanded.is_absolute()
            else [Path.cwd() / expanded, PROJECT_ROOT / expanded]
        )
        for path in search_paths:
            resolved = path.resolve()
            if resolved.is_file() and os.access(resolved, os.X_OK):
                return resolved
    return None


def resolve_executable(
    *,
    label: str,
    explicit: Path | None,
    env_var: str,
    candidates: Iterable[Path],
    required: bool = True,
) -> Path | None:
    options: list[Path] = []
    if explicit is not None:
        options.append(explicit)
    env_value = os.environ.get(env_var)
    if env_value:
        options.append(Path(env_value))
    options.extend(candidates)
    resolved = first_executable(options)
    if resolved is None and required:
        checked = ", ".join(str(path) for path in options) or "<none>"
        raise FileNotFoundError(f"{label} executable not found; checked: {checked}")
    return resolved


def choose_communication_bytes(
    tcp_payload_bytes: int,
    app_reported_bytes: int | None,
) -> tuple[int, str]:
    """Use one comparable communication field while retaining raw sources.

    TCP_INFO payload bytes are collected by the same sampler for every protocol.
    If a run is too short for TCP sampling or `ss` is unavailable, fall back to
    backend-reported bytes and mark the source explicitly.
    """

    if tcp_payload_bytes > 0:
        return tcp_payload_bytes, "tcp_info"
    if app_reported_bytes is not None:
        return app_reported_bytes, "app_reported_fallback"
    return 0, "unavailable"


def terminate_process(proc: subprocess.Popen[str] | None) -> None:
    if not proc or proc.poll() is not None:
        return
    proc.terminate()
    try:
        proc.wait(timeout=5)
    except subprocess.TimeoutExpired:
        proc.kill()
        proc.wait(timeout=5)


def wait_process(proc: subprocess.Popen[str], timeout: float) -> tuple[int, float]:
    started = time.perf_counter()
    try:
        returncode = proc.wait(timeout=timeout)
    except subprocess.TimeoutExpired:
        terminate_process(proc)
        raise RuntimeError(f"process timed out after {timeout} seconds")
    return returncode, time.perf_counter() - started


def read_set(path: Path) -> set[str]:
    return {line.strip().strip('"') for line in path.read_text().splitlines() if line.strip()}


def read_secretflow_csv(path: Path) -> set[str]:
    with path.open(newline="", encoding="utf-8") as file:
        rows = csv.reader(file)
        next(rows, None)
        return {row[0] for row in rows if row}


def write_secretflow_csv(source: Path, target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    with target.open("w", newline="", encoding="utf-8") as file:
        writer = csv.writer(file, quoting=csv.QUOTE_ALL)
        writer.writerow(["id_0"])
        for item in source.read_text(encoding="utf-8").splitlines():
            if item.strip():
                writer.writerow([item.strip()])


def write_secretflow_config(
    path: Path,
    *,
    role: str,
    protocol: str,
    input_path: str,
    output_path: str,
    host: str,
    port: int,
) -> None:
    protocol_configs = {
        "ecdh": {"ecdh_config": {"curve": "CURVE_25519"}},
        "kkrt": {"kkrt_config": {"bucket_size": 4096}},
        "rr22": {},
    }
    config = {
        "psi_config": {
            "protocol_config": {
                "protocol": f"PROTOCOL_{protocol.upper()}",
                "role": f"ROLE_{role.upper()}",
                "broadcast_result": True,
                **protocol_configs[protocol],
            },
            "input_config": {
                "type": "IO_TYPE_FILE_CSV",
                "path": input_path,
            },
            "output_config": {
                "type": "IO_TYPE_FILE_CSV",
                "path": output_path,
            },
            "keys": ["id_0"],
            "disable_alignment": True,
            "recovery_config": {"enabled": False},
        },
        "link_config": {
            "parties": [
                {"id": "receiver", "host": f"{host}:{port}"},
                {"id": "sender", "host": f"{host}:{port + 100}"},
            ]
        },
        "self_link_party": role,
    }
    path.write_text(json.dumps(config, indent=2), encoding="utf-8")


def wait_container_pid(name: str, timeout: float = 20) -> int:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        result = subprocess.run(
            ["docker", "inspect", "-f", "{{.State.Pid}}", name],
            capture_output=True,
            text=True,
        )
        if result.returncode == 0:
            value = result.stdout.strip()
            if value.isdigit() and int(value) > 0:
                return int(value)
        time.sleep(0.05)
    raise RuntimeError(f"container did not start: {name}")


def parse_apsi_app_bytes(log_text: str) -> int | None:
    match = re.search(r"Communication total:\s+([0-9]+)\s+(B|KB)", log_text)
    if not match:
        return None
    value = int(match.group(1))
    return value if match.group(2) == "B" else value * 1024


def select_apsi_params(default_params: Path, receiver_count: int) -> Path:
    """Pick an APSI parameter file large enough for the query side.

    The previous default 1M-5535 fails for 10k query items because the cuckoo
    table can overflow. Use the 11041-query parameter set for the new 10k
    scenarios while keeping the lighter defaults for smaller tests.
    """

    if receiver_count > 5535:
        candidate = PROJECT_ROOT / "third_party/APSI/parameters/1M-11041.json"
        if candidate.exists():
            return candidate
    return default_params


def parse_vole_app_bytes(sender_text: str, receiver_text: str) -> int | None:
    pattern = re.compile(r"communication_sent_bytes=(\d+)")
    values = []
    for text in (sender_text, receiver_text):
        match = pattern.search(text)
        if not match:
            return None
        values.append(int(match.group(1)))
    return sum(values)


def parse_secretflow_app_bytes(sender_text: str, receiver_text: str) -> int | None:
    pattern = re.compile(
        r"(?:Link stats:?\s*)?sent_bytes[=:]\s*(\d+)"
        r"[, ]+\s*recv_bytes[=:]\s*(\d+)",
        flags=re.IGNORECASE,
    )
    values = []
    for text in (sender_text, receiver_text):
        match = pattern.search(text)
        if not match:
            return None
        values.append(int(match.group(1)))
    return sum(values)


def parse_gnu_time(path: Path) -> tuple[float, float]:
    text = path.read_text(encoding="utf-8")
    user = re.search(r"\buser_sec=([0-9.]+)", text)
    system = re.search(r"\bsystem_sec=([0-9.]+)", text)
    rss = re.search(r"\bmax_rss_kb=(\d+)", text)
    if not user or not system or not rss:
        raise RuntimeError(f"failed to parse GNU time output: {path}")
    return float(user.group(1)) + float(system.group(1)), int(rss.group(1)) / 1024


def run_volepsi(
    *,
    scenario: str,
    repetition: int,
    left: Path,
    right: Path,
    expected: set[str],
    output_dir: Path,
    binary: Path,
    port: int,
    threads: int,
) -> BenchmarkResult:
    run_dir = output_dir / scenario / "volepsi" / f"run_{repetition}"
    run_dir.mkdir(parents=True, exist_ok=True)
    sender_output = run_dir / "sender_output.csv"
    receiver_output = run_dir / "receiver_intersection.csv"
    sender_log = run_dir / "sender.log"
    receiver_log = run_dir / "receiver.log"
    sender_time_log = run_dir / "sender.time"
    receiver_time_log = run_dir / "receiver.time"
    traffic_trace = run_dir / "traffic.json"
    sender_protocol_cmd = [
        str(binary),
        "-r",
        "0",
        "-in",
        str(left),
        "-out",
        str(sender_output),
        "-ip",
        f"127.0.0.1:{port}",
        "-t",
        str(threads),
    ]
    receiver_protocol_cmd = [
        str(binary),
        "-r",
        "1",
        "-in",
        str(right),
        "-out",
        str(receiver_output),
        "-ip",
        f"127.0.0.1:{port}",
        "-t",
        str(threads),
    ]
    sender_cmd = [
        "/usr/bin/time",
        "-f",
        "user_sec=%U system_sec=%S max_rss_kb=%M",
        "-o",
        str(sender_time_log),
        *sender_protocol_cmd,
    ]
    receiver_cmd = [
        "/usr/bin/time",
        "-f",
        "user_sec=%U system_sec=%S max_rss_kb=%M",
        "-o",
        str(receiver_time_log),
        *receiver_protocol_cmd,
    ]

    traffic = SocketTrafficSampler(traffic_trace, [port])
    sampler = ResourceSampler()
    sender_proc = receiver_proc = None
    traffic.start()
    total_started = time.perf_counter()
    receiver_started = total_started
    try:
        receiver_file = receiver_log.open("w", encoding="utf-8")
        sender_file = sender_log.open("w", encoding="utf-8")
        protocol_env = {
            **os.environ,
            "OMP_NUM_THREADS": str(max(1, threads)),
            "TBB_NUM_THREADS": str(max(1, threads)),
        }
        receiver_proc = subprocess.Popen(
            receiver_cmd,
            stdout=receiver_file,
            stderr=subprocess.STDOUT,
            text=True,
            env=protocol_env,
        )
        sampler.add_pid(receiver_proc.pid)
        time.sleep(0.1)
        sender_started = time.perf_counter()
        sender_proc = subprocess.Popen(
            sender_cmd, stdout=sender_file, stderr=subprocess.STDOUT, text=True
        )
        sampler.add_pid(sender_proc.pid)
        sampler.start()
        sender_rc, _ = wait_process(sender_proc, 300)
        sender_finished = time.perf_counter()
        receiver_rc, _ = wait_process(receiver_proc, 300)
        receiver_finished = time.perf_counter()
        sender_file.close()
        receiver_file.close()
    finally:
        terminate_process(sender_proc)
        terminate_process(receiver_proc)
        _sampled_cpu_time, peak_rss = sampler.stop()
        tcp_bytes = traffic.stop()

    sender_text = sender_log.read_text(encoding="utf-8", errors="replace")
    receiver_text = receiver_log.read_text(encoding="utf-8", errors="replace")
    if "Exception:" in sender_text or "Exception:" in receiver_text:
        raise RuntimeError(f"VOLE-PSI backend exception; inspect {run_dir}")
    actual = read_set(receiver_output) if receiver_output.exists() else set()
    sender_cpu, sender_peak_rss = parse_gnu_time(sender_time_log)
    receiver_cpu, receiver_peak_rss = parse_gnu_time(receiver_time_log)
    app_bytes = parse_vole_app_bytes(sender_text, receiver_text)
    communication_bytes, communication_source = choose_communication_bytes(
        tcp_bytes, app_bytes
    )
    pair_finished = max(sender_finished, receiver_finished)
    return BenchmarkResult(
        scenario=scenario,
        protocol="volepsi",
        repetition=repetition,
        left_count=len(read_set(left)),
        right_count=len(read_set(right)),
        expected_intersection=len(expected),
        actual_intersection=len(actual),
        verified=actual == expected,
        wall_time_sec=pair_finished - total_started,
        online_time_sec=pair_finished - sender_started,
        sender_time_sec=sender_finished - sender_started,
        receiver_time_sec=receiver_finished - receiver_started,
        cpu_time_sec=sender_cpu + receiver_cpu,
        peak_rss_mb=max(peak_rss, sender_peak_rss + receiver_peak_rss),
        tcp_payload_bytes=tcp_bytes,
        app_reported_bytes=app_bytes,
        communication_bytes=communication_bytes,
        communication_source=communication_source,
        sender_returncode=sender_rc,
        receiver_returncode=receiver_rc,
        output_path=str(receiver_output),
        traffic_trace_path=str(traffic_trace),
        sender_command=shell_join(sender_protocol_cmd),
        receiver_command=shell_join(receiver_protocol_cmd),
        notes="VOLE frontend file mode; TCP payload sampled from Linux TCP_INFO",
    )


def run_secretflow(
    *,
    scenario: str,
    protocol: str,
    repetition: int,
    left: Path,
    right: Path,
    expected: set[str],
    output_dir: Path,
    image: str,
    binary: Path | None,
    backend: str,
    port: int,
    threads: int,
) -> BenchmarkResult:
    if backend not in {"auto", "local", "docker"}:
        raise ValueError("secretflow backend must be auto, local, or docker")
    selected_backend = backend
    if selected_backend == "auto":
        selected_backend = "local" if binary is not None else "docker"
    if selected_backend == "local" and binary is None:
        raise FileNotFoundError(
            "SecretFlow local backend selected but no executable was found"
        )

    run_dir = output_dir / scenario / protocol / f"run_{repetition}"
    run_dir.mkdir(parents=True, exist_ok=True)
    sender_input = run_dir / "sender_input.csv"
    receiver_input = run_dir / "receiver_input.csv"
    sender_output = run_dir / "sender_output.csv"
    receiver_output = run_dir / "receiver_output.csv"
    sender_config = run_dir / "sender.json"
    receiver_config = run_dir / "receiver.json"
    sender_log = run_dir / "sender.log"
    receiver_log = run_dir / "receiver.log"
    sender_time_log = run_dir / "sender.time"
    receiver_time_log = run_dir / "receiver.time"
    traffic_trace = run_dir / "traffic.json"
    write_secretflow_csv(left, sender_input)
    write_secretflow_csv(right, receiver_input)

    cleanup_container_names: tuple[str, str] = ()
    if selected_backend == "local":
        write_secretflow_config(
            sender_config,
            role="sender",
            protocol=protocol,
            input_path=str(sender_input.resolve()),
            output_path=str(sender_output.resolve()),
            host="127.0.0.1",
            port=port,
        )
        write_secretflow_config(
            receiver_config,
            role="receiver",
            protocol=protocol,
            input_path=str(receiver_input.resolve()),
            output_path=str(receiver_output.resolve()),
            host="127.0.0.1",
            port=port,
        )
        assert binary is not None
        sender_protocol_cmd = [str(binary), "--config", str(sender_config)]
        receiver_protocol_cmd = [str(binary), "--config", str(receiver_config)]
        sender_cmd = [
            "/usr/bin/time",
            "-f",
            "user_sec=%U system_sec=%S max_rss_kb=%M",
            "-o",
            str(sender_time_log),
            *sender_protocol_cmd,
        ]
        receiver_cmd = [
            "/usr/bin/time",
            "-f",
            "user_sec=%U system_sec=%S max_rss_kb=%M",
            "-o",
            str(receiver_time_log),
            *receiver_protocol_cmd,
        ]
    else:
        write_secretflow_config(
            sender_config,
            role="sender",
            protocol=protocol,
            input_path=f"/root/data/{sender_input.name}",
            output_path=f"/root/data/{sender_output.name}",
            host="127.0.0.1",
            port=port,
        )
        write_secretflow_config(
            receiver_config,
            role="receiver",
            protocol=protocol,
            input_path=f"/root/data/{receiver_input.name}",
            output_path=f"/root/data/{receiver_output.name}",
            host="127.0.0.1",
            port=port,
        )
        name_prefix = f"psi_bench_{scenario}_{protocol}_{repetition}"
        sender_name = f"{name_prefix}_sender"
        receiver_name = f"{name_prefix}_receiver"
        cleanup_container_names = (sender_name, receiver_name)
        for name in cleanup_container_names:
            subprocess.run(
                ["docker", "rm", "-f", name],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
        common = [
            "docker",
            "run",
            "--rm",
            "--network",
            "host",
            "--mount",
            f"type=bind,source={run_dir.resolve()},target=/root/data",
            "--cap-add=SYS_PTRACE",
            "--security-opt",
            "seccomp=unconfined",
            "--cap-add=NET_ADMIN",
            "--privileged=true",
        ]
        receiver_cmd = common + [
            "--name",
            receiver_name,
            image,
            "--config",
            f"/root/data/{receiver_config.name}",
        ]
        sender_cmd = common + [
            "--name",
            sender_name,
            image,
            "--config",
            f"/root/data/{sender_config.name}",
        ]

    traffic = SocketTrafficSampler(traffic_trace, [port, port + 100])
    sampler = ResourceSampler()
    sender_proc = receiver_proc = None
    traffic.start()
    total_started = time.perf_counter()
    receiver_started = total_started
    try:
        receiver_file = receiver_log.open("w", encoding="utf-8")
        sender_file = sender_log.open("w", encoding="utf-8")
        protocol_env = {
            **os.environ,
            "OMP_NUM_THREADS": str(max(1, threads)),
            "TBB_NUM_THREADS": str(max(1, threads)),
        }
        receiver_proc = subprocess.Popen(
            receiver_cmd,
            stdout=receiver_file,
            stderr=subprocess.STDOUT,
            text=True,
            env=protocol_env,
        )
        if selected_backend == "local":
            sampler.add_pid(receiver_proc.pid)
        else:
            sampler.add_pid(wait_container_pid(cleanup_container_names[1]))
        sender_started = time.perf_counter()
        sender_proc = subprocess.Popen(
            sender_cmd,
            stdout=sender_file,
            stderr=subprocess.STDOUT,
            text=True,
            env=protocol_env,
        )
        if selected_backend == "local":
            sampler.add_pid(sender_proc.pid)
        else:
            sampler.add_pid(wait_container_pid(cleanup_container_names[0]))
        sampler.start()
        sender_rc, _ = wait_process(sender_proc, 600)
        sender_finished = time.perf_counter()
        receiver_rc, _ = wait_process(receiver_proc, 600)
        receiver_finished = time.perf_counter()
        sender_file.close()
        receiver_file.close()
    finally:
        terminate_process(sender_proc)
        terminate_process(receiver_proc)
        for name in cleanup_container_names:
            subprocess.run(
                ["docker", "rm", "-f", name],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
        cpu_time, peak_rss = sampler.stop()
        tcp_bytes = traffic.stop()

    sender_text = sender_log.read_text(encoding="utf-8", errors="replace")
    receiver_text = receiver_log.read_text(encoding="utf-8", errors="replace")
    app_bytes = parse_secretflow_app_bytes(sender_text, receiver_text)
    communication_bytes, communication_source = choose_communication_bytes(
        tcp_bytes, app_bytes
    )
    if selected_backend == "local":
        sender_cpu, sender_peak_rss = parse_gnu_time(sender_time_log)
        receiver_cpu, receiver_peak_rss = parse_gnu_time(receiver_time_log)
        cpu_time = sender_cpu + receiver_cpu
        peak_rss = max(peak_rss, sender_peak_rss + receiver_peak_rss)

    actual = read_secretflow_csv(receiver_output) if receiver_output.exists() else set()
    pair_finished = max(sender_finished, receiver_finished)
    return BenchmarkResult(
        scenario=scenario,
        protocol=protocol,
        repetition=repetition,
        left_count=len(read_set(left)),
        right_count=len(read_set(right)),
        expected_intersection=len(expected),
        actual_intersection=len(actual),
        verified=actual == expected,
        wall_time_sec=pair_finished - total_started,
        online_time_sec=pair_finished - sender_started,
        sender_time_sec=sender_finished - sender_started,
        receiver_time_sec=receiver_finished - receiver_started,
        cpu_time_sec=cpu_time,
        peak_rss_mb=peak_rss,
        tcp_payload_bytes=tcp_bytes,
        app_reported_bytes=app_bytes,
        communication_bytes=communication_bytes,
        communication_source=communication_source,
        sender_returncode=sender_rc,
        receiver_returncode=receiver_rc,
        output_path=str(receiver_output),
        traffic_trace_path=str(traffic_trace),
        sender_command=shell_join(sender_cmd),
        receiver_command=shell_join(receiver_cmd),
        notes=(
            f"SecretFlow {selected_backend} backend; online time starts when the "
            "second party is launched"
        ),
    )


def wait_listening(port: int, proc: subprocess.Popen[str], timeout: float = 300) -> None:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if proc.poll() is not None:
            raise RuntimeError("APSI sender exited before opening its port")
        try:
            sock = socket.create_connection(("127.0.0.1", port), timeout=0.1)
            sock.close()
            return
        except (ConnectionRefusedError, OSError):
            pass
        time.sleep(0.05)
    raise RuntimeError(f"APSI sender did not listen on port {port}")


def run_apsi(
    *,
    scenario: str,
    repetition: int,
    left: Path,
    right: Path,
    expected: set[str],
    output_dir: Path,
    sender_binary: Path,
    receiver_binary: Path,
    params: Path,
    port: int,
    threads: int,
) -> BenchmarkResult:
    run_dir = output_dir / scenario / "apsi" / f"run_{repetition}"
    run_dir.mkdir(parents=True, exist_ok=True)
    receiver_output = run_dir / "receiver_intersection.csv"
    sender_log = run_dir / "sender.log"
    receiver_log = run_dir / "receiver.log"
    traffic_trace = run_dir / "traffic.json"
    sender_cmd = [
        str(sender_binary),
        "-d",
        str(left),
        "-p",
        str(params),
        "--port",
        str(port),
        "-t",
        str(threads),
        "-l",
        "info",
    ]
    receiver_cmd = [
        str(receiver_binary),
        "-q",
        str(right),
        "-o",
        str(receiver_output),
        "-a",
        "127.0.0.1",
        "--port",
        str(port),
        "-t",
        str(threads),
        "-l",
        "info",
    ]

    traffic = SocketTrafficSampler(traffic_trace, [port])
    sampler = ResourceSampler()
    sender_proc = receiver_proc = None
    traffic.start()
    total_started = time.perf_counter()
    sender_started = total_started
    try:
        sender_file = sender_log.open("w", encoding="utf-8")
        receiver_file = receiver_log.open("w", encoding="utf-8")
        sender_proc = subprocess.Popen(
            sender_cmd, stdout=sender_file, stderr=subprocess.STDOUT, text=True
        )
        sampler.add_pid(sender_proc.pid)
        sampler.start()
        wait_listening(port, sender_proc)
        receiver_started = time.perf_counter()
        receiver_proc = subprocess.Popen(
            receiver_cmd, stdout=receiver_file, stderr=subprocess.STDOUT, text=True
        )
        sampler.add_pid(receiver_proc.pid)
        receiver_rc, _ = wait_process(receiver_proc, 900)
        receiver_finished = time.perf_counter()
        terminate_process(sender_proc)
        sender_finished = time.perf_counter()
        sender_rc = sender_proc.returncode if sender_proc.returncode is not None else -1
        sender_file.close()
        receiver_file.close()
    finally:
        terminate_process(receiver_proc)
        terminate_process(sender_proc)
        cpu_time, peak_rss = sampler.stop()
        tcp_bytes = traffic.stop()

    receiver_text = receiver_log.read_text(encoding="utf-8", errors="replace")
    actual = read_set(receiver_output) if receiver_output.exists() else set()
    app_bytes = parse_apsi_app_bytes(receiver_text)
    communication_bytes, communication_source = choose_communication_bytes(
        tcp_bytes, app_bytes
    )
    return BenchmarkResult(
        scenario=scenario,
        protocol="apsi",
        repetition=repetition,
        left_count=len(read_set(left)),
        right_count=len(read_set(right)),
        expected_intersection=len(expected),
        actual_intersection=len(actual),
        verified=actual == expected,
        wall_time_sec=receiver_finished - total_started,
        online_time_sec=receiver_finished - receiver_started,
        sender_time_sec=sender_finished - sender_started,
        receiver_time_sec=receiver_finished - receiver_started,
        cpu_time_sec=cpu_time,
        peak_rss_mb=peak_rss,
        tcp_payload_bytes=tcp_bytes,
        app_reported_bytes=app_bytes,
        communication_bytes=communication_bytes,
        communication_source=communication_source,
        sender_returncode=sender_rc,
        receiver_returncode=receiver_rc,
        output_path=str(receiver_output),
        traffic_trace_path=str(traffic_trace),
        sender_command=shell_join(sender_cmd),
        receiver_command=shell_join(receiver_cmd),
        notes=(
            "APSI sender termination after one completed query is expected; "
            "wall time includes SenderDB construction, online time starts at receiver launch"
        ),
    )


def append_result(path: Path, result: BenchmarkResult) -> None:
    with path.open("a", encoding="utf-8") as file:
        file.write(json.dumps(asdict(result), ensure_ascii=False) + "\n")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Benchmark five PSI backends")
    parser.add_argument("--data-root", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--repeats", type=int, default=3)
    parser.add_argument("--threads", type=int, default=4)
    parser.add_argument(
        "--protocols",
        default="volepsi,ecdh,kkrt,rr22,apsi",
        help="Comma-separated subset of volepsi,ecdh,kkrt,rr22,apsi",
    )
    parser.add_argument(
        "--scenarios",
        default="balanced,unbalanced",
        help="Comma-separated subset of balanced,unbalanced",
    )
    parser.add_argument("--image", default=DEFAULT_IMAGE)
    parser.add_argument(
        "--volepsi",
        type=Path,
        default=None,
        help="VOLE-PSI frontend path; defaults to VOLEPSI_FRONTEND or repo build output",
    )
    parser.add_argument(
        "--apsi-sender",
        type=Path,
        default=None,
        help="APSI sender_cli path; defaults to APSI_SENDER or repo build output",
    )
    parser.add_argument(
        "--apsi-receiver",
        type=Path,
        default=None,
        help="APSI receiver_cli path; defaults to APSI_RECEIVER or repo build output",
    )
    parser.add_argument(
        "--secretflow-binary",
        type=Path,
        default=None,
        help="SecretFlow PSI local binary; defaults to SECRETFLOW_PSI_BIN or third_party/psi/bin/psi",
    )
    parser.add_argument(
        "--secretflow-backend",
        choices=("auto", "local", "docker"),
        default="auto",
        help="SecretFlow backend. auto prefers the local binary when available.",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    args.output_dir.mkdir(parents=True, exist_ok=True)
    results_path = args.output_dir / "raw_results.jsonl"
    commands_path = args.output_dir / "commands.log"
    results_path.write_text("", encoding="utf-8")
    commands_path.write_text("", encoding="utf-8")

    scenarios = {
        "balanced": {
            "params": PROJECT_ROOT / "third_party/APSI/parameters/1M-5535.json",
        },
        "unbalanced": {
            "params": PROJECT_ROOT / "third_party/APSI/parameters/256K-512.json",
        },
    }
    protocol_offsets = {
        "volepsi": 0,
        "ecdh": 10,
        "kkrt": 20,
        "rr22": 30,
        "apsi": 40,
    }
    selected_protocols = [
        value.strip() for value in args.protocols.split(",") if value.strip()
    ]
    selected_scenarios = {
        value.strip() for value in args.scenarios.split(",") if value.strip()
    }
    invalid_protocols = set(selected_protocols) - set(protocol_offsets)
    invalid_scenarios = selected_scenarios - set(scenarios)
    if invalid_protocols:
        raise ValueError(f"unsupported protocols: {sorted(invalid_protocols)}")
    if invalid_scenarios:
        raise ValueError(f"unsupported scenarios: {sorted(invalid_scenarios)}")

    volepsi_binary = (
        resolve_executable(
            label="VOLE-PSI frontend",
            explicit=args.volepsi,
            env_var="VOLEPSI_FRONTEND",
            candidates=[
                PROJECT_ROOT / "third_party/volepsi/out/build/linux/frontend/frontend",
                PROJECT_ROOT / "third_party/volepsi/out/build/linux/frontend",
            ],
        )
        if "volepsi" in selected_protocols
        else None
    )
    apsi_sender_binary = (
        resolve_executable(
            label="APSI sender",
            explicit=args.apsi_sender,
            env_var="APSI_SENDER",
            candidates=[
                PROJECT_ROOT / "third_party/APSI/build/bin/sender_cli",
                PROJECT_ROOT / "third_party/APSI/build/bin/sender",
            ],
        )
        if "apsi" in selected_protocols
        else None
    )
    apsi_receiver_binary = (
        resolve_executable(
            label="APSI receiver",
            explicit=args.apsi_receiver,
            env_var="APSI_RECEIVER",
            candidates=[
                PROJECT_ROOT / "third_party/APSI/build/bin/receiver_cli",
                PROJECT_ROOT / "third_party/APSI/build/bin/receiver",
            ],
        )
        if "apsi" in selected_protocols
        else None
    )
    secretflow_binary = resolve_executable(
        label="SecretFlow PSI",
        explicit=args.secretflow_binary,
        env_var="SECRETFLOW_PSI_BIN",
        candidates=[PROJECT_ROOT / "third_party/psi/bin/psi"],
        required=args.secretflow_backend == "local",
    )

    for scenario_index, (scenario, settings) in enumerate(scenarios.items()):
        if scenario not in selected_scenarios:
            continue
        left = (args.data_root / scenario / "left.set").resolve()
        right = (args.data_root / scenario / "right.set").resolve()
        left_csv = (args.data_root / scenario / "left_items.csv").resolve()
        right_csv = (args.data_root / scenario / "right_items.csv").resolve()
        expected = read_set(left) & read_set(right)
        for repetition in range(1, args.repeats + 1):
            for protocol in selected_protocols:
                port = 20000 + scenario_index * 1000 + repetition * 100 + protocol_offsets[protocol]
                print(
                    f"[{scenario}] run={repetition} protocol={protocol} "
                    f"left={len(read_set(left))} right={len(read_set(right))}",
                    flush=True,
                )
                if protocol == "volepsi":
                    result = run_volepsi(
                        scenario=scenario,
                        repetition=repetition,
                        left=left_csv,
                        right=right_csv,
                        expected=expected,
                        output_dir=args.output_dir,
                        binary=volepsi_binary,
                        port=port,
                        threads=args.threads,
                    )
                elif protocol in SECRETFLOW_PROTOCOLS:
                    result = run_secretflow(
                        scenario=scenario,
                        protocol=protocol,
                        repetition=repetition,
                        left=left,
                        right=right,
                        expected=expected,
                        output_dir=args.output_dir,
                        image=args.image,
                        binary=secretflow_binary,
                        backend=args.secretflow_backend,
                        port=port,
                        threads=args.threads,
                    )
                else:
                    result = run_apsi(
                        scenario=scenario,
                        repetition=repetition,
                        left=left_csv,
                        right=right_csv,
                        expected=expected,
                        output_dir=args.output_dir,
                        sender_binary=apsi_sender_binary,
                        receiver_binary=apsi_receiver_binary,
                        params=select_apsi_params(
                            settings["params"].resolve(),
                            len(read_set(right)),
                        ).resolve(),
                        port=port,
                        threads=args.threads,
                    )

                append_result(results_path, result)
                with commands_path.open("a", encoding="utf-8") as command_file:
                    command_file.write(
                        f"# {scenario} run={repetition} protocol={protocol}\n"
                        f"{result.receiver_command}\n"
                        f"{result.sender_command}\n\n"
                    )
                print(
                    f"  verified={result.verified} wall={result.wall_time_sec:.3f}s "
                    f"cpu={result.cpu_time_sec:.3f}s rss={result.peak_rss_mb:.1f}MiB "
                    f"comm={result.communication_bytes}B "
                    f"source={result.communication_source}",
                    flush=True,
                )
                if not result.verified:
                    raise RuntimeError(
                        f"intersection mismatch for {scenario}/{protocol}/run_{repetition}"
                    )

    print(f"raw results: {results_path}")
    print(f"commands: {commands_path}")


if __name__ == "__main__":
    main()
