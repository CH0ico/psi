from pathlib import Path

from adaptive_psi.config import RuntimeConfig
from adaptive_psi.engines.local import LocalInsecureEngine
from adaptive_psi.models import ProtocolPlan


def make_plan() -> ProtocolPlan:
    return ProtocolPlan(
        engine="local",
        mode="balanced",
        reason="test",
        left_count=3,
        right_count=3,
        asymmetry_ratio=1.0,
        expected_security="test",
    )


def make_engine() -> LocalInsecureEngine:
    config = RuntimeConfig()
    config.allow_insecure_local = True
    return LocalInsecureEngine(config)


def test_local_union(tmp_path: Path):
    left = tmp_path / "left.set"
    right = tmp_path / "right.set"
    out = tmp_path / "union.set"
    left.write_text("a\nb\n", encoding="utf-8")
    right.write_text("b\nc\n", encoding="utf-8")

    result = make_engine().run(
        role="receiver",
        input_path=left,
        output_path=out,
        plan=make_plan(),
        host="127.0.0.1",
        port=1212,
        threads=1,
        peer_input_path=right,
        operation="union",
    )

    assert result.ok
    assert out.read_text(encoding="utf-8") == "a\nb\nc\n"
    assert result.metadata["union_size"] == 3


def test_local_matching_uses_intersection_keys(tmp_path: Path):
    left = tmp_path / "left.set"
    right = tmp_path / "right.set"
    out = tmp_path / "matches.set"
    left.write_text("a\nb\n", encoding="utf-8")
    right.write_text("b\nc\n", encoding="utf-8")

    result = make_engine().run(
        role="receiver",
        input_path=left,
        output_path=out,
        plan=make_plan(),
        host="127.0.0.1",
        port=1212,
        threads=1,
        peer_input_path=right,
        operation="matching",
    )

    assert result.ok
    assert out.read_text(encoding="utf-8") == "b\n"
    assert result.metadata["intersection_size"] == 1
