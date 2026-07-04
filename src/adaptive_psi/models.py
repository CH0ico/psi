from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal

EngineName = Literal[
    "auto",
    "volepsi",
    "apsi",
    "secretflow",
    "ecdh",
    "kkrt",
    "rr22",
    "openmined",
    "local",
]
RoleName = Literal["sender", "receiver", "server", "client", "party_a", "party_b"]
ModeName = Literal["auto", "balanced", "unbalanced"]
OperationName = Literal[
    "intersect",
    "intersection",
    "union",
    "union-count",
    "match",
    "matching",
]


@dataclass(frozen=True)
class DatasetStats:
    path: Path
    count: int
    byte_size: int
    sample: tuple[str, ...] = field(default_factory=tuple)


@dataclass(frozen=True)
class ProtocolPlan:
    engine: str
    mode: str
    reason: str
    left_count: int
    right_count: int | None
    asymmetry_ratio: float | None
    expected_security: str
    caveats: tuple[str, ...] = ()


@dataclass(frozen=True)
class ProtocolRecommendation:
    engine: str
    mode: str
    score: int
    reason: str
    caveats: tuple[str, ...] = ()


@dataclass
class RunResult:
    engine: str
    role: str
    command: list[str] | None
    returncode: int
    stdout: str
    stderr: str
    wall_time_sec: float
    peak_rss_mb: float | None
    bytes_sent: int | None = None
    bytes_received: int | None = None
    output_path: Path | None = None
    metadata: dict[str, Any] = field(default_factory=dict)

    @property
    def ok(self) -> bool:
        return self.returncode == 0


@dataclass
class OperationResult:
    """Post-PSI operation result (union, union-count, match)."""
    operation: str
    intersection_size: int
    union_size: int | None = None
    left_size: int | None = None
    right_size: int | None = None
    output_path: Path | None = None
    extra_info: dict[str, Any] = field(default_factory=dict)
