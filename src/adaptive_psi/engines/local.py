from __future__ import annotations

import time
from pathlib import Path

from adaptive_psi.models import ProtocolPlan, RunResult
from adaptive_psi.util import read_set, write_lines
from .base import BaseEngine, EngineError


class LocalInsecureEngine(BaseEngine):
    """Local exact intersection engine for tests only.

    This is NOT privacy preserving. It allows you to validate normalization, routing,
    reporting and output mapping before building external C++ PSI backends.
    """

    name = "local"

    def run(
        self,
        *,
        role: str,
        input_path: Path,
        output_path: Path,
        plan: ProtocolPlan,
        host: str,
        port: int,
        threads: int,
        peer_input_path: Path | None = None,
    ) -> RunResult:
        if not self.config.allow_insecure_local:
            raise EngineError("local engine is disabled; set allow_insecure_local: true or pass --allow-insecure-local")
        if peer_input_path is None:
            raise EngineError("local engine requires --peer-input because it runs in one process")
        t0 = time.perf_counter()
        a = read_set(input_path)
        b = read_set(peer_input_path)
        inter = sorted(a & b)
        write_lines(output_path, inter)
        dt = time.perf_counter() - t0
        return RunResult(
            engine=self.name,
            role=role,
            command=None,
            returncode=0,
            stdout=f"local insecure intersection size={len(inter)}\n",
            stderr="",
            wall_time_sec=dt,
            peak_rss_mb=None,
            output_path=output_path,
            metadata={"intersection_size": len(inter), "warning": "not privacy preserving"},
        )
