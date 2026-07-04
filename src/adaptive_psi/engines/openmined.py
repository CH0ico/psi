from __future__ import annotations

import time
from pathlib import Path

from adaptive_psi.models import ProtocolPlan, RunResult
from adaptive_psi.util import read_set, write_lines
from .base import BaseEngine, EngineError


class OpenMinedEngine(BaseEngine):
    """Adapter placeholder for OpenMined PSI.

    OpenMined's Python API has changed across package versions. For reliability this
    wrapper checks installation and exposes a clear error by default. The project still
    routes production workloads to volepsi/APSI. Enable and implement version-specific
    OpenMined calls here when you pin openmined-psi in requirements.
    """

    name = "openmined"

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
        operation: str = "intersect",
    ) -> RunResult:
        if not self.config.openmined.enabled:
            raise EngineError("OpenMined engine is disabled; set openmined.enabled=true after pinning openmined-psi")
        # Development-only fallback if peer file is supplied. Not privacy preserving.
        if peer_input_path is None:
            raise EngineError("OpenMined network orchestration is version-specific; provide a pinned implementation in engines/openmined.py")
        t0 = time.perf_counter()
        inter = sorted(read_set(input_path) & read_set(peer_input_path))
        write_lines(output_path, inter)
        return RunResult(
            engine=self.name,
            role=role,
            command=None,
            returncode=0,
            stdout=f"openmined placeholder intersection size={len(inter)}\n",
            stderr="WARNING: placeholder local execution; implement pinned OpenMined API for real PSI\n",
            wall_time_sec=time.perf_counter() - t0,
            peak_rss_mb=None,
            output_path=output_path,
            metadata={"intersection_size": len(inter), "warning": "placeholder local execution"},
        )
