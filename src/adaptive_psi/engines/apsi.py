from __future__ import annotations

import shutil
from pathlib import Path

from adaptive_psi.models import ProtocolPlan, RunResult
from adaptive_psi.util import render_template, run_subprocess
from .base import BaseEngine, EngineError


class APSIEngine(BaseEngine):
    """Adapter for Microsoft APSI sender_cli/receiver_cli.

    APSI is asymmetric: `sender/server` should hold the large database; `receiver/client`
    should hold the small query set. The sender DB input must be a CSV with one item per row
    for unlabeled mode or `item,label` rows for labeled mode.
    """

    name = "apsi"

    @staticmethod
    def _project_root() -> Path:
        return Path(__file__).resolve().parents[3]

    @classmethod
    def _resolve_params_path(cls, configured: str) -> Path:
        params_path = Path(configured).expanduser()
        if params_path.is_absolute():
            return params_path
        cwd_candidate = Path.cwd() / params_path
        if cwd_candidate.exists():
            return cwd_candidate
        return cls._project_root() / params_path

    def _sender_binary(self) -> str:
        binary = self.config.apsi.sender_binary.resolve_path()
        if binary is None:
            raise EngineError("APSI_SENDER is not set and config.apsi.sender_binary.path is empty")
        resolved = shutil.which(binary) or binary
        if not Path(resolved).exists() and shutil.which(binary) is None:
            raise EngineError(f"APSI sender binary not found: {binary}")
        return resolved

    def _receiver_binary(self) -> str:
        binary = self.config.apsi.receiver_binary.resolve_path()
        if binary is None:
            raise EngineError("APSI_RECEIVER is not set and config.apsi.receiver_binary.path is empty")
        resolved = shutil.which(binary) or binary
        if not Path(resolved).exists() and shutil.which(binary) is None:
            raise EngineError(f"APSI receiver binary not found: {binary}")
        return resolved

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
        params_path = self._resolve_params_path(self.config.apsi.params_file)
        if not params_path.exists():
            raise EngineError(f"APSI params file not found: {params_path}")

        output_path.parent.mkdir(parents=True, exist_ok=True)
        output_path.unlink(missing_ok=True)

        if role in {"sender", "server", "party_a"}:
            binary = self._sender_binary()
            template = self.config.apsi.sender_template
            cmd = render_template(
                template,
                binary=binary,
                db_file=str(input_path),
                query_file=str(input_path),
                output=str(output_path),
                host=host,
                port=str(port),
                params_file=str(params_path),
                threads=str(threads),
                log_file=str(output_path.with_suffix(".apsi.sender.log")),
                extra_args=self.config.apsi.extra_args,
            )
        else:
            binary = self._receiver_binary()
            template = self.config.apsi.receiver_template
            cmd = render_template(
                template,
                binary=binary,
                db_file=str(input_path),
                query_file=str(input_path),
                output=str(output_path),
                host=host,
                port=str(port),
                params_file=str(params_path),
                threads=str(threads),
                log_file=str(output_path.with_suffix(".apsi.receiver.log")),
                extra_args=self.config.apsi.extra_args,
            )
        res = run_subprocess(cmd, role=role, output_path=output_path, cwd=self.config.apsi.sender_binary.working_dir if role in {"sender", "server", "party_a"} else self.config.apsi.receiver_binary.working_dir)
        res.engine = self.name
        if res.bytes_sent is not None or res.bytes_received is not None:
            res.metadata["communication_source"] = "psutil.net_io_counters"
        return res
