from __future__ import annotations

from pathlib import Path
from typing import Optional

import typer
from rich import print
from rich.table import Table

from .config import load_config
from .engines import get_engine
from .engines.base import EngineError
from .normalize import normalize_file
from .report import write_json_report, write_markdown_report
from .routing import choose_protocol
from .util import count_lines, file_size

app = typer.Typer(
    help=(
        "Adaptive PSI platform: VOLE-PSI, APSI, and SecretFlow "
        "ECDH/KKRT/RR22 orchestration"
    )
)


@app.command()
def normalize(
    input: Path = typer.Argument(..., help="Input txt/csv/tsv/jsonl file"),
    output: Path = typer.Option(..., "--out", "-o", help="Output normalized PSI item file"),
    fmt: str = typer.Option("auto", help="auto/txt/csv/tsv/jsonl"),
    key_col: list[str] = typer.Option(None, "--key-col", help="CSV/TSV key column; repeat for composite key"),
    json_path: list[str] = typer.Option(None, "--json-path", help="JSONL path such as $.user.phone; repeat for composite key"),
    delimiter: Optional[str] = typer.Option(None, help="CSV delimiter override"),
    domain_tag: str = typer.Option("adaptive-psi:v1", help="Domain separation tag for SHA-256 preprocessing"),
    raw: bool = typer.Option(False, help="Do not hash; for debugging only"),
    label_col: Optional[str] = typer.Option(None, help="Optional CSV column for APSI labeled mode"),
) -> None:
    stats = normalize_file(
        input,
        output,
        fmt=fmt,
        key_cols=key_col,
        json_paths=json_path,
        delimiter=delimiter,
        domain_tag=domain_tag,
        raw=raw,
        label_col=label_col,
    )
    print(f"[green]normalized[/green] {input} -> {stats.path} count={stats.count} bytes={stats.byte_size}")
    if stats.sample:
        print("sample:")
        for x in stats.sample:
            print(f"  {x}")


@app.command()
def plan(
    left_count: int = typer.Argument(..., help="Size of local/left set"),
    right_count: Optional[int] = typer.Argument(None, help="Size of peer/right set"),
    engine: str = typer.Option("auto", help="auto/volepsi/apsi/secretflow/ecdh/kkrt/rr22/openmined/local"),
    mode: str = typer.Option("auto", help="auto/balanced/unbalanced"),
    config: Optional[Path] = typer.Option(None, "--config", "-c"),
) -> None:
    cfg = load_config(config)
    p = choose_protocol(left_count, right_count, mode=mode, engine=engine, config=cfg)
    table = Table(title="Protocol Plan")
    table.add_column("Field")
    table.add_column("Value")
    table.add_row("engine", p.engine)
    table.add_row("mode", p.mode)
    table.add_row("reason", p.reason)
    table.add_row("left_count", str(p.left_count))
    table.add_row("right_count", str(p.right_count))
    table.add_row("ratio", str(p.asymmetry_ratio))
    table.add_row("security", p.expected_security)
    table.add_row("caveats", "\n".join(p.caveats))
    print(table)


@app.command()
def run(
    input: Path = typer.Argument(..., help="Normalized local input file, one PSI item per line"),
    output: Path = typer.Option(..., "--out", "-o", help="Output file"),
    peer_count: Optional[int] = typer.Option(None, help="Peer set size for auto routing"),
    peer_input: Optional[Path] = typer.Option(None, help="Only used by local insecure/testing engine"),
    role: str = typer.Option("receiver", help="sender/receiver/server/client/party_a/party_b"),
    host: str = typer.Option("127.0.0.1", help="Peer host or bind IP depending on backend"),
    port: int = typer.Option(1212, help="Port"),
    threads: int = typer.Option(4, help="Thread count for external backend"),
    engine: str = typer.Option("auto", help="auto/volepsi/apsi/secretflow/ecdh/kkrt/rr22/openmined/local"),
    mode: str = typer.Option("auto", help="auto/balanced/unbalanced"),
    config: Optional[Path] = typer.Option(None, "--config", "-c"),
    allow_insecure_local: bool = typer.Option(False, help="Enable local non-private engine for testing"),
    report: Optional[Path] = typer.Option(None, help="Write markdown run report"),
    json_report: Optional[Path] = typer.Option(None, help="Write JSON run report"),
) -> None:
    cfg = load_config(config)
    if allow_insecure_local:
        cfg.allow_insecure_local = True
    left_count = count_lines(input)
    selected = choose_protocol(left_count, peer_count, mode=mode, engine=engine, config=cfg)
    print(f"[cyan]selected engine[/cyan]: {selected.engine} ({selected.mode}) - {selected.reason}")
    try:
        eng = get_engine(selected.engine, cfg)
        result = eng.run(
            role=role,
            input_path=input,
            output_path=output,
            plan=selected,
            host=host,
            port=port,
            threads=threads,
            peer_input_path=peer_input,
        )
    except EngineError as e:
        print(f"[red]engine error:[/red] {e}")
        raise typer.Exit(2)

    if result.ok:
        print(f"[green]done[/green] engine={result.engine} time={result.wall_time_sec:.4f}s out={result.output_path}")
        if result.output_path and result.output_path.exists():
            output_lines = result.metadata.get(
                "intersection_size", count_lines(result.output_path)
            )
            print(
                f"output_bytes={file_size(result.output_path)} "
                f"lines={output_lines}"
            )
        elif result.metadata.get("intersection_available") is False:
            print(
                "intersection_size=not_available "
                f"reason={result.metadata.get('reason', 'not produced by this role')}"
            )
        if result.bytes_sent is not None or result.bytes_received is not None:
            print(
                f"communication_sent_bytes={result.bytes_sent} "
                f"communication_received_bytes={result.bytes_received}"
            )
    else:
        print(f"[red]backend failed[/red] returncode={result.returncode}")
        error_text = result.stderr or result.stdout
        print(error_text[-2000:])
        raise typer.Exit(result.returncode or 1)

    if report:
        p = write_markdown_report(report, selected, result)
        print(f"markdown_report={p}")
    if json_report:
        p = write_json_report(json_report, selected, result)
        print(f"json_report={p}")


@app.command()
def bench(
    left: Path = typer.Argument(..., help="Normalized left set"),
    right: Path = typer.Argument(..., help="Normalized right set"),
    out_dir: Path = typer.Option(Path("runs/bench"), help="Output directory"),
    engines: str = typer.Option("local", help="Comma-separated engines; use local for smoke test"),
    config: Optional[Path] = typer.Option(None, "--config", "-c"),
) -> None:
    cfg = load_config(config)
    if "local" in engines.split(","):
        cfg.allow_insecure_local = True
    out_dir.mkdir(parents=True, exist_ok=True)
    left_n, right_n = count_lines(left), count_lines(right)
    table = Table(title="Benchmark")
    table.add_column("engine")
    table.add_column("mode")
    table.add_column("ok")
    table.add_column("sec")
    table.add_column("out_lines")
    for engine_name in [x.strip() for x in engines.split(",") if x.strip()]:
        selected = choose_protocol(left_n, right_n, engine=engine_name, config=cfg)
        output = out_dir / f"{engine_name}.intersection.txt"
        try:
            res = get_engine(engine_name, cfg).run(
                role="receiver",
                input_path=left,
                output_path=output,
                plan=selected,
                host="127.0.0.1",
                port=1212,
                threads=4,
                peer_input_path=right if engine_name in {"local", "openmined"} else None,
            )
            out_lines = count_lines(output) if output.exists() else 0
            table.add_row(engine_name, selected.mode, str(res.ok), f"{res.wall_time_sec:.4f}", str(out_lines))
            write_json_report(out_dir / f"{engine_name}.report.json", selected, res)
        except Exception as e:  # noqa: BLE001
            table.add_row(engine_name, selected.mode, "false", "-", f"ERROR: {e}")
    print(table)


if __name__ == "__main__":
    app()
