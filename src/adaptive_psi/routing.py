from __future__ import annotations

from .config import RuntimeConfig
from .models import ProtocolPlan


def choose_protocol(
    left_count: int,
    right_count: int | None,
    *,
    mode: str = "auto",
    engine: str = "auto",
    config: RuntimeConfig | None = None,
) -> ProtocolPlan:
    cfg = config or RuntimeConfig()
    rcfg = cfg.router

    if right_count is None:
        # Single-party role cannot infer asymmetry without peer metadata.
        if engine != "auto":
            return ProtocolPlan(
                engine=engine,
                mode=mode if mode != "auto" else "unknown-single-role",
                reason="engine was explicitly selected; peer size was not supplied",
                left_count=left_count,
                right_count=None,
                asymmetry_ratio=None,
                expected_security=rcfg.default_security,
            )
        return ProtocolPlan(
            engine="volepsi" if left_count >= rcfg.prefer_volepsi_above else "apsi",
            mode="unknown-single-role",
            reason="peer size not supplied; using size heuristic only",
            left_count=left_count,
            right_count=None,
            asymmetry_ratio=None,
            expected_security=rcfg.default_security,
            caveats=("Supply --peer-count for deterministic balanced/unbalanced routing.",),
        )

    smaller = max(1, min(left_count, right_count))
    larger = max(left_count, right_count)
    ratio = larger / smaller

    if engine != "auto":
        selected_mode = mode if mode != "auto" else ("balanced" if ratio <= rcfg.balanced_ratio else "unbalanced")
        return ProtocolPlan(
            engine=engine,
            mode=selected_mode,
            reason="engine was explicitly selected",
            left_count=left_count,
            right_count=right_count,
            asymmetry_ratio=ratio,
            expected_security=rcfg.default_security,
        )

    if mode == "balanced" or ratio <= rcfg.balanced_ratio:
        return ProtocolPlan(
            engine="volepsi",
            mode="balanced",
            reason=f"set sizes are close enough: ratio={ratio:.2f} <= balanced_ratio={rcfg.balanced_ratio}",
            left_count=left_count,
            right_count=right_count,
            asymmetry_ratio=ratio,
            expected_security="VOLE/OKVS-based PSI; backend security depends on volepsi profile/build",
        )

    if mode == "unbalanced" or (ratio >= rcfg.unbalanced_ratio and smaller <= rcfg.apsi_small_side_max):
        return ProtocolPlan(
            engine="apsi",
            mode="unbalanced",
            reason=f"large asymmetry detected: ratio={ratio:.2f}, small side={smaller}",
            left_count=left_count,
            right_count=right_count,
            asymmetry_ratio=ratio,
            expected_security="HE-based APSI; sender large database, receiver small query set",
            caveats=("APSI sender should hold the large set; APSI receiver should hold the small query set.",),
        )

    return ProtocolPlan(
        engine="volepsi",
        mode="balanced",
        reason=f"asymmetry ratio={ratio:.2f} is moderate or small side too large for APSI threshold; prefer linear VOLE-PSI",
        left_count=left_count,
        right_count=right_count,
        asymmetry_ratio=ratio,
        expected_security="VOLE/OKVS-based PSI; backend security depends on volepsi profile/build",
    )
