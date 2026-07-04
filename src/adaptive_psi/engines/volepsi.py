from __future__ import annotations

import re
import shutil
from pathlib import Path

from adaptive_psi.models import ProtocolPlan, RunResult
from adaptive_psi.util import count_lines, ensure_parent, file_size, render_template, run_subprocess
from .base import BaseEngine, EngineError


class VolePsiEngine(BaseEngine):
    """Adapter for ladnir/volepsi or Visa-Research/volepsi frontend.

    It assumes you built the C++ `frontend` executable and either:
      - exported VOLEPSI_FRONTEND=/path/to/frontend, or
      - set config.volepsi.binary.path.

    Because frontend argument names may differ across forks/versions, command lines are
    configurable through configs/default.yaml.
    """

    name = "volepsi"
    _SENDER_ROLES = {"sender", "server", "party_a"}
    _BACKEND_ERROR_MARKERS = ("Exception:", "Try adding command line argument -debug")

    def _binary(self) -> str:
        binary = self.config.volepsi.binary.resolve_path()
        if binary is None:
            raise EngineError("VOLEPSI_FRONTEND is not set and config.volepsi.binary.path is empty")
        resolved = shutil.which(binary) or binary
        if not Path(resolved).exists() and shutil.which(binary) is None:
            raise EngineError(f"volepsi frontend not found: {binary}")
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
        binary = self._binary()
        is_sender = role in self._SENDER_ROLES
        template = (
            self.config.volepsi.sender_template
            if is_sender
            else self.config.volepsi.receiver_template
        )
        output_path = ensure_parent(output_path)
        output_path.unlink(missing_ok=True)
        cmd = render_template(
            template,
            binary=binary,
            role=role,
            input=str(input_path),
            output=str(output_path),
            host=host,
            port=str(port),
            threads=str(threads),
            log_file=str(output_path.with_suffix(".volepsi.log")),
            extra_args=self.config.volepsi.extra_args,
        )
        if input_path.suffix.lower() not in {".csv", ".bin"} and not {
            "-csv",
            "-bin",
        }.intersection(cmd):
            # Normalized project inputs commonly use .set. The volepsi frontend
            # otherwise rejects them even though their content is CSV/text compatible.
            cmd.append("-csv")

        res = run_subprocess(
            cmd,
            role=role,
            output_path=output_path,
            cwd=self.config.volepsi.binary.working_dir,
        )
        res.engine = self.name

        communication = re.search(
            r"communication_sent_bytes=(\d+)\s+communication_received_bytes=(\d+)",
            res.stdout,
        )
        if communication:
            res.bytes_sent = int(communication.group(1))
            res.bytes_received = int(communication.group(2))
            res.metadata["communication_source"] = "volepsi backend stdout"
        elif res.bytes_sent is not None or res.bytes_received is not None:
            res.metadata["communication_source"] = "psutil.net_io_counters"

        if any(marker in res.stdout for marker in self._BACKEND_ERROR_MARKERS):
            res.returncode = res.returncode or 1
            res.stderr = (
                f"{res.stderr}\nVOLE-PSI backend reported an exception:\n"
                f"{res.stdout[-2000:]}"
            ).strip()
            res.metadata["backend_exception"] = True
            return res

        if is_sender:
            res.output_path = None
            res.metadata.update(
                {
                    "intersection_available": False,
                    "reason": "VOLE-PSI sender does not learn the intersection",
                }
            )
            return res

        if not output_path.exists():
            res.returncode = res.returncode or 1
            res.stderr = (
                f"{res.stderr}\nVOLE-PSI receiver completed without creating "
                f"the expected output file: {output_path}"
            ).strip()
            res.metadata["missing_output"] = True
            return res

        intersection_size = count_lines(output_path)
        res.metadata.update(
            {
                "intersection_available": True,
                "intersection_size": intersection_size,
                "output_bytes": file_size(output_path),
            }
        )
        return res
