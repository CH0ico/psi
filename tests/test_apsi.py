from adaptive_psi.engines.apsi import APSIEngine


def test_apsi_params_resolve_relative_to_project_root():
    params = APSIEngine._resolve_params_path("configs/apsi_params/query_2048.json")
    assert params.name == "query_2048.json"
    assert params.exists()
