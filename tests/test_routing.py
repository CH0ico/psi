from adaptive_psi.routing import choose_protocol, recommend_protocols


def test_balanced_selects_volepsi():
    p = choose_protocol(1_000_000, 900_000)
    assert p.engine == "volepsi"
    assert p.mode == "balanced"


def test_unbalanced_selects_apsi():
    p = choose_protocol(10_000_000, 10_000)
    assert p.engine == "apsi"
    assert p.mode == "unbalanced"


def test_explicit_engine_wins():
    p = choose_protocol(10, 10_000_000, engine="local")
    assert p.engine == "local"


def test_recommend_balanced_prefers_volepsi():
    recs = recommend_protocols(5_000, 5_000)
    assert recs[0].engine == "volepsi"


def test_recommend_unbalanced_prefers_apsi():
    recs = recommend_protocols(10_000_000, 10_000)
    assert recs[0].engine == "apsi"
