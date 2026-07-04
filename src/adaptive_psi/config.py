from __future__ import annotations

import os
from pathlib import Path
from typing import Any

import yaml
from pydantic import BaseModel, Field


class RouterConfig(BaseModel):
    # max(left,right)/min(left,right) <= balanced_ratio => balanced PSI
    balanced_ratio: float = 8.0
    # If ratio >= unbalanced_ratio and small side <= apsi_small_side_max, prefer APSI.
    unbalanced_ratio: float = 16.0
    apsi_small_side_max: int = 200_000
    # Tiny local demos can use OpenMined/ECDH when enabled.
    openmined_demo_max: int = 50_000
    prefer_volepsi_above: int = 10_000
    default_security: str = "semi-honest or malicious depending on selected backend build/profile"


class BinaryConfig(BaseModel):
    path: str | None = None
    env_var: str | None = None
    working_dir: str | None = None

    def resolve_path(self) -> str | None:
        if self.env_var and os.getenv(self.env_var):
            return os.getenv(self.env_var)
        return self.path


class VolePsiConfig(BaseModel):
    binary: BinaryConfig = Field(default_factory=lambda: BinaryConfig(env_var="VOLEPSI_FRONTEND"))
    # The volepsi frontend CLI has changed across forks/builds. Keep commands templated.
    # Placeholders: binary, role, input, output, host, port, threads, log_file, extra_args.
    sender_template: list[str] = Field(default_factory=lambda: [
        "{binary}", "-r", "0", "-in", "{input}", "-out", "{output}",
        "-ip", "{host}:{port}", "-t", "{threads}"
    ])
    receiver_template: list[str] = Field(default_factory=lambda: [
        "{binary}", "-r", "1", "-in", "{input}", "-out", "{output}",
        "-ip", "{host}:{port}", "-t", "{threads}"
    ])
    extra_args: str = ""


class APSIConfig(BaseModel):
    sender_binary: BinaryConfig = Field(default_factory=lambda: BinaryConfig(env_var="APSI_SENDER"))
    receiver_binary: BinaryConfig = Field(default_factory=lambda: BinaryConfig(env_var="APSI_RECEIVER"))
    params_file: str = "configs/apsi_params/query_2048.json"
    # Placeholders: binary, db_file, query_file, output, host, port, params_file, threads, log_file, extra_args.
    sender_template: list[str] = Field(default_factory=lambda: [
        "{binary}", "-d", "{db_file}", "-p", "{params_file}", "--port", "{port}",
        "-t", "{threads}", "-l", "warning"
    ])
    receiver_template: list[str] = Field(default_factory=lambda: [
        "{binary}", "-q", "{query_file}", "-o", "{output}", "-a", "{host}",
        "--port", "{port}", "-t", "{threads}", "-l", "warning"
    ])
    extra_args: str = ""


class OpenMinedConfig(BaseModel):
    enabled: bool = False
    reveal_intersection: bool = True
    fpr: float = 1e-9


class SecretFlowConfig(BaseModel):
    binary: BinaryConfig = Field(
        default_factory=lambda: BinaryConfig(
            path="third_party/psi/bin/psi",
            env_var="SECRETFLOW_PSI_BIN",
        )
    )
    # auto: prefer the locally compiled binary and fall back to Docker.
    # local/docker: require the selected backend.
    backend: str = "auto"
    docker_image: str = "secretflow-registry.cn-hangzhou.cr.aliyuncs.com/secretflow/psi-anolis8:latest"
    # Protocol to use: ecdh, kkrt, or rr22
    default_protocol: str = "ecdh"
    # SecretFlow's two-party examples use receiver=port and sender=port+100.
    sender_port_offset: int = 100
    # Reveal and write the intersection on both roles for uniform CLI output.
    broadcast_result: bool = True
    # Additional docker run options
    extra_docker_args: list[str] = Field(default_factory=list)


class RuntimeConfig(BaseModel):
    router: RouterConfig = Field(default_factory=RouterConfig)
    volepsi: VolePsiConfig = Field(default_factory=VolePsiConfig)
    apsi: APSIConfig = Field(default_factory=APSIConfig)
    openmined: OpenMinedConfig = Field(default_factory=OpenMinedConfig)
    secretflow: SecretFlowConfig = Field(default_factory=SecretFlowConfig)
    allow_insecure_local: bool = False


def load_config(path: str | Path | None = None) -> RuntimeConfig:
    if path is None:
        return RuntimeConfig()
    with open(path, "r", encoding="utf-8") as f:
        data: dict[str, Any] = yaml.safe_load(f) or {}
    return RuntimeConfig.model_validate(data)
