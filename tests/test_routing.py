from adaptive_psi.routing import choose_protocol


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
