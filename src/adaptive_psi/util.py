from __future__ import annotations

import hashlib
import os
import subprocess
import time
from pathlib import Path
from typing import Iterable

import psutil

from .models import RunResult


def ensure_parent(path: str | Path) -> Path:
    p = Path(path)
    p.parent.mkdir(parents=True, exist_ok=True)
    return p


def sha256_hex(text: str, domain_tag: str = "adaptive-psi:v1") -> str:
    h = hashlib.sha256()
    h.update(domain_tag.encode("utf-8"))
    h.update(b"\x1f")
    h.update(text.encode("utf-8"))
    return h.hexdigest()


def count_lines(path: str | Path) -> int:
    p = Path(path)
    with p.open("rb") as f:
        return sum(1 for _ in f)


def read_set(path: str | Path) -> set[str]:
    with Path(path).open("r", encoding="utf-8") as f:
        return {line.strip() for line in f if line.strip()}


def write_lines(path: str | Path, lines: Iterable[str]) -> None:
    p = ensure_parent(path)
    with p.open("w", encoding="utf-8") as f:
        for x in lines:
            f.write(str(x).strip() + "\n")


def file_size(path: str | Path) -> int:
    return Path(path).stat().st_size if Path(path).exists() else 0


def _net_io_snapshot() -> tuple[int, int] | None:
    try:
        counters = psutil.net_io_counters()
    except (OSError, psutil.Error):
        return None
    return counters.bytes_sent, counters.bytes_recv


def render_template(parts: list[str], **kwargs: object) -> list[str]:
    rendered: list[str] = []
    for part in parts:
        value = part.format(**kwargs)
        if value == "":
            continue
        # Support splitting only for explicit extra_args field.
        if part == "{extra_args}":
            rendered.extend(str(value).split())
        else:
            rendered.append(value)
    return rendered


def run_subprocess(command: list[str], role: str, output_path: Path | None = None, cwd: str | None = None, env: dict[str, str] | None = None) -> RunResult:
    started = time.perf_counter()
    net_before = _net_io_snapshot()
    proc = subprocess.Popen(
        command,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=False,
        cwd=cwd,
        env={**os.environ, **(env or {})},
    )
    peak_rss = 0
    try:
        p = psutil.Process(proc.pid)
        while proc.poll() is None:
            try:
                rss = p.memory_info().rss
                peak_rss = max(peak_rss, rss)
            except psutil.Error:
                pass
            time.sleep(0.05)
    finally:
        stdout_raw, stderr_raw = proc.communicate()
    stdout = (stdout_raw or b"").decode("utf-8", errors="replace")
    stderr = (stderr_raw or b"").decode("utf-8", errors="replace")
    elapsed = time.perf_counter() - started
    net_after = _net_io_snapshot()
    net_sent_delta: int | None = None
    net_recv_delta: int | None = None
    metadata = {}
    if net_before is not None and net_after is not None:
        net_sent_delta = max(0, net_after[0] - net_before[0])
        net_recv_delta = max(0, net_after[1] - net_before[1])
        metadata["net_io_counters_delta"] = {
            "bytes_sent": net_sent_delta,
            "bytes_received": net_recv_delta,
            "source": "psutil.net_io_counters",
            "scope": "host-wide rough delta during subprocess",
        }
    return RunResult(
        engine="external",
        role=role,
        command=command,
        returncode=proc.returncode,
        stdout=stdout,
        stderr=stderr,
        wall_time_sec=elapsed,
        peak_rss_mb=round(peak_rss / 1024 / 1024, 3) if peak_rss else None,
        bytes_sent=net_sent_delta,
        bytes_received=net_recv_delta,
        output_path=output_path,
        metadata=metadata,
    )
