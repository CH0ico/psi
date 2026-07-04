from __future__ import annotations

from abc import ABC, abstractmethod
from pathlib import Path

from adaptive_psi.config import RuntimeConfig
from adaptive_psi.models import ProtocolPlan, RunResult


class EngineError(RuntimeError):
    pass


class BaseEngine(ABC):
    name: str

    def __init__(self, config: RuntimeConfig):
        self.config = config

    @abstractmethod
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
        raise NotImplementedError
