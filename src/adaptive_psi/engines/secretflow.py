from __future__ import annotations

import csv
import json
import os
import re
import shutil
import subprocess
from pathlib import Path

from adaptive_psi.models import ProtocolPlan, RunResult
from adaptive_psi.util import count_lines, file_size, run_subprocess

from .base import BaseEngine, EngineError


class SecretFlowEngine(BaseEngine):
    """Adapter for SecretFlow PSI's ECDH, KKRT, and RR22 protocols."""

    name = "secretflow"
    PROTOCOLS = {
        "ecdh": "PROTOCOL_ECDH",
        "kkrt": "PROTOCOL_KKRT",
        "rr22": "PROTOCOL_RR22",
    }
    PROTOCOL_CONFIGS = {
        "ecdh": {"ecdh_config": {"curve": "CURVE_25519"}},
        "kkrt": {"kkrt_config": {"bucket_size": 4096}},
        "rr22": {},
    }
    SENDER_ROLES = {"sender", "server", "party_a"}
    RECEIVER_ROLES = {"receiver", "client", "party_b"}

    @staticmethod
    def _project_root() -> Path:
        return Path(__file__).resolve().parents[3]

    def _resolve_binary(self) -> Path | None:
        value = self.config.secretflow.binary.resolve_path()
        if not value:
            return None

        candidate = Path(value).expanduser()
        candidates = [candidate]
        if not candidate.is_absolute():
            candidates = [Path.cwd() / candidate, self._project_root() / candidate]
        for path in candidates:
            resolved = path.resolve()
            if resolved.is_file() and os.access(resolved, os.X_OK):
                return resolved
        return None

    def _check_docker(self) -> None:
        if not shutil.which("docker"):
            raise EngineError("Docker is not installed or not in PATH")
        try:
            subprocess.run(
                ["docker", "image", "inspect", self.config.secretflow.docker_image],
                check=True,
                capture_output=True,
            )
        except subprocess.CalledProcessError as exc:
            raise EngineError(
                f"Docker image '{self.config.secretflow.docker_image}' not found"
            ) from exc

    def _select_backend(self) -> tuple[str, Path | None]:
        backend = self.config.secretflow.backend.lower()
        if backend not in {"auto", "local", "docker"}:
            raise EngineError(
                "config.secretflow.backend must be auto, local, or docker"
            )

        binary = self._resolve_binary()
        if backend in {"auto", "local"} and binary is not None:
            return "local", binary
        if backend == "local":
            configured = self.config.secretflow.binary.resolve_path()
            raise EngineError(
                "SecretFlow PSI local binary not found or not executable: "
                f"{configured or '<unset>'}. Run scripts/build_secretflow_psi.sh "
                "or set SECRETFLOW_PSI_BIN."
            )

        self._check_docker()
        return "docker", None

    @staticmethod
    def _role_info(role: str) -> tuple[str, str]:
        normalized = role.lower()
        if normalized in SecretFlowEngine.SENDER_ROLES:
            return "ROLE_SENDER", "sender"
        if normalized in SecretFlowEngine.RECEIVER_ROLES:
            return "ROLE_RECEIVER", "receiver"
        raise EngineError(
            f"unsupported SecretFlow role '{role}'; use sender or receiver"
        )

    @staticmethod
    def _convert_set_to_csv(input_path: Path, output_csv: Path) -> None:
        output_csv.parent.mkdir(parents=True, exist_ok=True)
        with input_path.open("r", encoding="utf-8") as source, output_csv.open(
            "w", encoding="utf-8", newline=""
        ) as target:
            writer = csv.writer(target)
            writer.writerow(["id_0"])
            for line in source:
                item = line.strip()
                if item:
                    writer.writerow([item])

    @staticmethod
    def _convert_csv_to_set(input_csv: Path, output_set: Path) -> None:
        output_set.parent.mkdir(parents=True, exist_ok=True)
        with input_csv.open("r", encoding="utf-8", newline="") as source:
            reader = csv.DictReader(source)
            if not reader.fieldnames:
                raise EngineError(
                    f"SecretFlow output CSV has no header: {input_csv}"
                )
            key = "id_0" if "id_0" in reader.fieldnames else reader.fieldnames[0]
            with output_set.open("w", encoding="utf-8") as target:
                for row in reader:
                    item = (row.get(key) or "").strip()
                    if item:
                        target.write(f"{item}\n")

    def _generate_config(
        self,
        *,
        role: str,
        input_path: Path,
        output_path: Path,
        host: str,
        port: int,
        protocol: str,
        config_dir: Path,
    ) -> Path:
        sf_role, party_id = self._role_info(role)
        sender_port = port + self.config.secretflow.sender_port_offset
        config = {
            "psi_config": {
                "protocol_config": {
                    "protocol": self.PROTOCOLS[protocol],
                    "role": sf_role,
                    "broadcast_result": self.config.secretflow.broadcast_result,
                    **self.PROTOCOL_CONFIGS[protocol],
                },
                "input_config": {
                    "type": "IO_TYPE_FILE_CSV",
                    "path": str(input_path),
                },
                "output_config": {
                    "type": "IO_TYPE_FILE_CSV",
                    "path": str(output_path),
                },
                "keys": ["id_0"],
                "disable_alignment": True,
                "recovery_config": {"enabled": False},
            },
            "link_config": {
                "parties": [
                    {"id": "receiver", "host": f"{host}:{port}"},
                    {"id": "sender", "host": f"{host}:{sender_port}"},
                ]
            },
            "self_link_party": party_id,
        }
        config_dir.mkdir(parents=True, exist_ok=True)
        config_file = config_dir / f"{protocol}_{party_id}.json"
        config_file.write_text(
            json.dumps(config, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        return config_file

    @staticmethod
    def _parse_report(text: str) -> dict:
        matches = re.findall(r"Report:\s*(\{[^\r\n]*\})", text)
        if not matches:
            return {}
        try:
            value = json.loads(matches[-1])
        except json.JSONDecodeError:
            return {}
        return value if isinstance(value, dict) else {}

    @staticmethod
    def _parse_link_stats(text: str) -> tuple[int | None, int | None]:
        matches = re.findall(
            r"(?:Link stats:?\s*)?sent_bytes[=:]\s*(\d+)"
            r"[, ]+\s*recv_bytes[=:]\s*(\d+)",
            text,
            flags=re.IGNORECASE,
        )
        if not matches:
            return None, None
        sent, received = matches[-1]
        return int(sent), int(received)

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
        del peer_input_path
        protocol = (
            plan.engine
            if plan.engine in self.PROTOCOLS
            else self.config.secretflow.default_protocol
        )
        if protocol not in self.PROTOCOLS:
            raise EngineError(f"unsupported SecretFlow protocol: {protocol}")
        if not input_path.is_file():
            raise EngineError(f"input file not found: {input_path}")

        backend, binary = self._select_backend()
        input_path = input_path.resolve()
        output_path = output_path.resolve()
        _, party_id = self._role_info(role)
        work_dir = (
            output_path.parent
            / ".adaptive_psi"
            / f"secretflow_{protocol}_{party_id}_{port}_{output_path.stem}"
        ).resolve()
        work_dir.mkdir(parents=True, exist_ok=True)

        input_csv = work_dir / "input.csv"
        native_output = work_dir / "intersection.csv"
        native_output.unlink(missing_ok=True)
        output_path.unlink(missing_ok=True)
        self._convert_set_to_csv(input_path, input_csv)

        if backend == "local":
            config_file = self._generate_config(
                role=role,
                input_path=input_csv,
                output_path=native_output,
                host=host,
                port=port,
                protocol=protocol,
                config_dir=work_dir,
            )
            command = [str(binary), "--config", str(config_file)]
            configured_cwd = self.config.secretflow.binary.working_dir
            cwd = (
                str(Path(configured_cwd).expanduser().resolve())
                if configured_cwd
                else str(work_dir)
            )
        else:
            container_input = Path("/root/data/input.csv")
            container_output = Path("/root/data/intersection.csv")
            config_file = self._generate_config(
                role=role,
                input_path=container_input,
                output_path=container_output,
                host=host,
                port=port,
                protocol=protocol,
                config_dir=work_dir,
            )
            command = [
                "docker",
                "run",
                "--rm",
                "--network",
                "host",
                "--mount",
                f"type=bind,source={work_dir},target=/root/data",
                *self.config.secretflow.extra_docker_args,
                self.config.secretflow.docker_image,
                "--config",
                f"/root/data/{config_file.name}",
            ]
            cwd = str(work_dir)

        result = run_subprocess(
            command,
            role=role,
            output_path=output_path,
            cwd=cwd,
            env={
                "OMP_NUM_THREADS": str(max(1, threads)),
                "TBB_NUM_THREADS": str(max(1, threads)),
            },
        )
        result.engine = f"{self.name}-{protocol}"
        combined_log = f"{result.stdout}\n{result.stderr}"
        report = self._parse_report(combined_log)
        result.bytes_sent, result.bytes_received = self._parse_link_stats(
            combined_log
        )
        if result.bytes_sent is not None or result.bytes_received is not None:
            result.metadata["communication_source"] = "secretflow link stats"
        else:
            result.metadata["communication_source"] = "psutil.net_io_counters"
        result.metadata.update(
            {
                "backend": backend,
                "protocol": protocol,
                "config_file": str(config_file),
                "native_output": str(native_output),
                "report": report,
            }
        )

        if not result.ok:
            return result

        if not native_output.is_file():
            result.returncode = 1
            result.stderr += (
                "\nSecretFlow PSI exited successfully but did not create "
                f"the expected output: {native_output}"
            )
            result.metadata["missing_output"] = True
            return result

        try:
            self._convert_csv_to_set(native_output, output_path)
        except (OSError, csv.Error, EngineError) as exc:
            result.returncode = 1
            result.stderr += f"\nFailed to convert SecretFlow output: {exc}"
            result.metadata["output_conversion_error"] = str(exc)
            return result

        intersection_size = count_lines(output_path)
        result.metadata["intersection_size"] = intersection_size
        result.metadata["output_bytes"] = file_size(output_path)
        reported_size = report.get("intersection_count")
        if isinstance(reported_size, str) and reported_size.lstrip("-").isdigit():
            reported_size = int(reported_size)
        if isinstance(reported_size, int) and reported_size >= 0:
            result.metadata["reported_intersection_size"] = reported_size
            if reported_size != intersection_size:
                result.returncode = 1
                result.stderr += (
                    "\nSecretFlow report/output mismatch: "
                    f"report={reported_size}, output={intersection_size}"
                )
                result.metadata["intersection_mismatch"] = True

        return result
