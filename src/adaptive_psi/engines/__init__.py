from __future__ import annotations

from adaptive_psi.config import RuntimeConfig
from .apsi import APSIEngine
from .base import BaseEngine, EngineError
from .local import LocalInsecureEngine
from .openmined import OpenMinedEngine
from .secretflow import SecretFlowEngine
from .volepsi import VolePsiEngine


def get_engine(name: str, config: RuntimeConfig) -> BaseEngine:
    if name == "volepsi":
        return VolePsiEngine(config)
    if name == "apsi":
        return APSIEngine(config)
    if name == "openmined":
        return OpenMinedEngine(config)
    if name == "local":
        return LocalInsecureEngine(config)
    if name == "secretflow":
        return SecretFlowEngine(config)
    if name in {"ecdh", "kkrt", "rr22"}:
        # Allow direct protocol names as engine names for SecretFlow
        return SecretFlowEngine(config)
    raise EngineError(f"unknown engine: {name}")
