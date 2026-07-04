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

    Supports all operations: intersect, union, union-count, match.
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
        operation: str = "intersect",
    ) -> RunResult:
        operation = {
            "intersection": "intersect",
            "matching": "match",
        }.get(operation, operation)
        if not self.config.allow_insecure_local:
            raise EngineError("local engine is disabled; set allow_insecure_local: true or pass --allow-insecure-local")
        if peer_input_path is None:
            raise EngineError("local engine requires --peer-input because it runs in one process")
        t0 = time.perf_counter()
        a = read_set(input_path)
        b = read_set(peer_input_path)
        inter = a & b

        metadata: dict = {"warning": "not privacy preserving"}

        if operation == "intersect" or operation == "match":
            write_lines(output_path, sorted(inter))
            metadata["intersection_size"] = len(inter)
            if operation == "match":
                metadata["match_count"] = len(inter)
                metadata["note"] = "match = asymmetric PSI; intersection is match result"
        elif operation == "union-count":
            # |A ∪ B| = |A| + |B| - |A ∩ B|
            union_count = len(a) + len(b) - len(inter)
            # Write a summary file instead of element list
            summary = output_path.with_suffix(".union-count.txt")
            ensure_parent_dir(summary)
            with summary.open("w", encoding="utf-8") as f:
                f.write(f"left_size={len(a)}\n")
                f.write(f"right_size={len(b)}\n")
                f.write(f"intersection_size={len(inter)}\n")
                f.write(f"union_size={union_count}\n")
                f.write(f"formula=|A ∪ B| = |A| + |B| - |A ∩ B|\n")
            metadata["intersection_size"] = len(inter)
            metadata["union_count"] = union_count
            metadata["left_size"] = len(a)
            metadata["right_size"] = len(b)
            metadata["output_summary"] = str(summary)
        elif operation == "union":
            union = a | b
            write_lines(output_path, sorted(union))
            metadata["intersection_size"] = len(inter)
            metadata["union_size"] = len(union)
            metadata["left_size"] = len(a)
            metadata["right_size"] = len(b)
            metadata["unique_left"] = len(a - inter)
            metadata["unique_right"] = len(b - inter)
        else:
            raise EngineError(f"unknown operation: {operation}")

        dt = time.perf_counter() - t0
        return RunResult(
            engine=self.name,
            role=role,
            command=None,
            returncode=0,
            stdout=f"local insecure {operation} done (intersection={len(inter)})\n",
            stderr="",
            wall_time_sec=dt,
            peak_rss_mb=None,
            output_path=output_path,
            metadata=metadata,
        )


def ensure_parent_dir(path: Path) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    return path
