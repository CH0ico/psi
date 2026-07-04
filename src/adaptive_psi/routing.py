from __future__ import annotations

from .config import RuntimeConfig
from .models import ProtocolPlan, ProtocolRecommendation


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


def recommend_protocols(
    left_count: int,
    right_count: int,
    *,
    operation: str = "intersection",
    config: RuntimeConfig | None = None,
) -> list[ProtocolRecommendation]:
    """Rank protocol candidates from dataset sizes and operation semantics.

    This is an engineering heuristic for the Web UI and reports. It deliberately
    separates a generally good default from APSI's narrower but important
    asymmetric repeated-query niche.
    """
    cfg = config or RuntimeConfig()
    rcfg = cfg.router
    smaller = max(1, min(left_count, right_count))
    larger = max(left_count, right_count)
    ratio = larger / smaller
    operation = operation.lower()
    caveats: list[str] = []
    if operation in {"union", "matching"}:
        caveats.append(
            f"{operation} is implemented as PSI-assisted post-processing; "
            "the underlying private operation is still intersection."
        )

    recs: list[ProtocolRecommendation] = []
    if ratio <= rcfg.balanced_ratio:
        recs.append(
            ProtocolRecommendation(
                engine="volepsi",
                mode="balanced",
                score=96,
                reason=(
                    f"set sizes are close: ratio={ratio:.2f}; VOLE-PSI is the "
                    "lowest-risk default for balanced batch PSI"
                ),
                caveats=tuple(caveats),
            )
        )
        recs.append(
            ProtocolRecommendation(
                engine="kkrt",
                mode="balanced",
                score=90,
                reason="KKRT is a strong balanced PSI candidate when SecretFlow is available",
            )
        )
        recs.append(
            ProtocolRecommendation(
                engine="apsi",
                mode="unbalanced",
                score=45,
                reason="APSI is not the default for balanced one-shot workloads because HE setup and memory overhead dominate",
            )
        )
    elif ratio >= rcfg.unbalanced_ratio and smaller <= rcfg.apsi_small_side_max:
        recs.append(
            ProtocolRecommendation(
                engine="apsi",
                mode="unbalanced",
                score=94,
                reason=(
                    f"large asymmetry detected: ratio={ratio:.2f}, small side={smaller}; "
                    "APSI fits large server database plus small private query"
                ),
                caveats=tuple(
                    [
                        "Place the larger set on sender/server and the smaller set on receiver/client.",
                        "APSI is strongest when SenderDB can be reused across repeated queries.",
                        *caveats,
                    ]
                ),
            )
        )
        recs.append(
            ProtocolRecommendation(
                engine="volepsi",
                mode="balanced",
                score=82,
                reason="VOLE-PSI remains a robust one-shot fallback with simpler parameters and low CPU/memory overhead",
                caveats=tuple(caveats),
            )
        )
        recs.append(
            ProtocolRecommendation(
                engine="rr22",
                mode="balanced",
                score=72,
                reason="RR22 can be competitive for balanced-style two-party runs when SecretFlow is available",
            )
        )
    else:
        recs.append(
            ProtocolRecommendation(
                engine="volepsi",
                mode="balanced",
                score=92,
                reason=(
                    f"moderate asymmetry ratio={ratio:.2f}; VOLE-PSI avoids APSI parameter and SenderDB overhead"
                ),
                caveats=tuple(caveats),
            )
        )
        recs.append(
            ProtocolRecommendation(
                engine="kkrt",
                mode="balanced",
                score=84,
                reason="KKRT is a good alternate balanced PSI backend if SecretFlow local binary is configured",
            )
        )
        recs.append(
            ProtocolRecommendation(
                engine="apsi",
                mode="unbalanced",
                score=62,
                reason="APSI may help only if the small side is queried repeatedly against a reusable large SenderDB",
            )
        )

    return sorted(recs, key=lambda rec: rec.score, reverse=True)
