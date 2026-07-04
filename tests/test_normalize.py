from pathlib import Path

from adaptive_psi.normalize import normalize_file


def test_txt_normalize(tmp_path: Path):
    inp = tmp_path / "a.txt"
    out = tmp_path / "a.set"
    inp.write_text("Alice\n alice \nBob\n", encoding="utf-8")
    stats = normalize_file(inp, out)
    assert stats.count == 2
    assert len(out.read_text().splitlines()[0]) == 64
