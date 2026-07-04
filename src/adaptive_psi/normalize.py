from __future__ import annotations

import csv
import json
import re
from pathlib import Path
from typing import Iterable

from .models import DatasetStats
from .util import ensure_parent, sha256_hex

_WS_RE = re.compile(r"\s+")


def _canonical_scalar(value: object) -> str:
    if value is None:
        return ""
    s = str(value).strip()
    s = _WS_RE.sub(" ", s)
    return s.lower()


def _join_key(parts: Iterable[object]) -> str:
    return "\x1e".join(_canonical_scalar(x) for x in parts)


def _json_path(obj: dict, path: str) -> object:
    if path.startswith("$."):
        path = path[2:]
    cur: object = obj
    for token in path.split("."):
        if not isinstance(cur, dict):
            return None
        cur = cur.get(token)
    return cur


def detect_format(input_path: str | Path, fmt: str = "auto") -> str:
    if fmt != "auto":
        return fmt.lower()
    suffix = Path(input_path).suffix.lower()
    if suffix in {".csv", ".tsv"}:
        return "csv" if suffix == ".csv" else "tsv"
    if suffix in {".jsonl", ".ndjson"}:
        return "jsonl"
    return "txt"


def normalize_file(
    input_path: str | Path,
    output_path: str | Path,
    *,
    fmt: str = "auto",
    key_cols: list[str] | None = None,
    json_paths: list[str] | None = None,
    delimiter: str | None = None,
    domain_tag: str = "adaptive-psi:v1",
    raw: bool = False,
    deduplicate: bool = True,
    label_col: str | None = None,
) -> DatasetStats:
    """Normalize a structured/semi-structured file into one PSI item per line.

    By default each canonical key tuple is SHA-256(domain_tag || key_tuple). The original
    plaintext never has to leave the local party. Set raw=True only for debugging or when
    an external backend expects unhashed strings and you have already handled salting/OPRF.

    APSI labeled mode is supported by writing `item,label` CSV lines when label_col is set.
    """
    fmt = detect_format(input_path, fmt)
    inp = Path(input_path)
    out = ensure_parent(output_path)
    seen: set[str] = set()
    samples: list[str] = []
    count = 0

    def emit(item: str, label: str | None = None) -> None:
        nonlocal count
        if not item:
            return
        psi_item = item if raw else sha256_hex(item, domain_tag=domain_tag)
        line = f"{psi_item},{label}" if label is not None else psi_item
        if deduplicate and line in seen:
            return
        seen.add(line)
        if len(samples) < 5:
            samples.append(line)
        fout.write(line + "\n")
        count += 1

    with out.open("w", encoding="utf-8", newline="") as fout:
        if fmt == "txt":
            with inp.open("r", encoding="utf-8") as f:
                for line in f:
                    emit(_canonical_scalar(line))
        elif fmt in {"csv", "tsv"}:
            delim = delimiter or ("\t" if fmt == "tsv" else ",")
            with inp.open("r", encoding="utf-8", newline="") as f:
                reader = csv.DictReader(f, delimiter=delim)
                if not key_cols:
                    if not reader.fieldnames:
                        raise ValueError("CSV/TSV input has no header")
                    key_cols = [reader.fieldnames[0]]
                for row in reader:
                    item = _join_key(row.get(col) for col in key_cols)
                    label = row.get(label_col, "") if label_col else None
                    emit(item, _canonical_scalar(label) if label_col else None)
        elif fmt == "jsonl":
            if not json_paths:
                raise ValueError("jsonl normalization requires --json-path at least once")
            with inp.open("r", encoding="utf-8") as f:
                for line in f:
                    if not line.strip():
                        continue
                    obj = json.loads(line)
                    item = _join_key(_json_path(obj, p) for p in json_paths)
                    emit(item)
        else:
            raise ValueError(f"unsupported format: {fmt}")

    return DatasetStats(path=out, count=count, byte_size=out.stat().st_size, sample=tuple(samples))
