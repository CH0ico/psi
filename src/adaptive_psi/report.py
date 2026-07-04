from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

from .models import ProtocolPlan, RunResult
from .util import ensure_parent


def plan_to_dict(plan: ProtocolPlan) -> dict:
    return {
        "engine": plan.engine,
        "mode": plan.mode,
        "reason": plan.reason,
        "left_count": plan.left_count,
        "right_count": plan.right_count,
        "asymmetry_ratio": plan.asymmetry_ratio,
        "expected_security": plan.expected_security,
        "caveats": list(plan.caveats),
    }


def result_to_dict(result: RunResult) -> dict:
    return {
        "engine": result.engine,
        "role": result.role,
        "command": result.command,
        "returncode": result.returncode,
        "wall_time_sec": result.wall_time_sec,
        "peak_rss_mb": result.peak_rss_mb,
        "bytes_sent": result.bytes_sent,
        "bytes_received": result.bytes_received,
        "output_path": str(result.output_path) if result.output_path else None,
        "metadata": result.metadata,
        "stdout_tail": result.stdout[-4000:],
        "stderr_tail": result.stderr[-4000:],
    }


def write_json_report(path: str | Path, plan: ProtocolPlan, result: RunResult | None = None) -> Path:
    p = ensure_parent(path)
    data = {
        "created_at": datetime.now(timezone.utc).isoformat(),
        "plan": plan_to_dict(plan),
        "result": result_to_dict(result) if result else None,
    }
    p.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    return p


def write_markdown_report(path: str | Path, plan: ProtocolPlan, result: RunResult | None = None) -> Path:
    p = ensure_parent(path)
    lines = [
        "# Adaptive PSI Run Report",
        "",
        f"Created at: `{datetime.now(timezone.utc).isoformat()}`",
        "",
        "## Protocol Plan",
        "",
        f"- Engine: `{plan.engine}`",
        f"- Mode: `{plan.mode}`",
        f"- Reason: {plan.reason}",
        f"- Left count: `{plan.left_count}`",
        f"- Right count: `{plan.right_count}`",
        f"- Asymmetry ratio: `{plan.asymmetry_ratio}`",
        f"- Expected security: {plan.expected_security}",
    ]
    if plan.caveats:
        lines.append("- Caveats:")
        for c in plan.caveats:
            lines.append(f"  - {c}")
    if result:
        net_delta = result.metadata.get("net_io_counters_delta", {})
        operation = result.metadata.get("operation", "intersection")
        result_size = result.metadata.get(
            "result_size",
            result.metadata.get(
                "intersection_size",
                result.metadata.get("union_size"),
            ),
        )
        lines += [
            "",
            "## Runtime Result",
            "",
            f"- OK: `{result.ok}`",
            f"- Return code: `{result.returncode}`",
            f"- Wall time: `{result.wall_time_sec:.6f}` sec",
            f"- Peak RSS: `{result.peak_rss_mb}` MB",
            f"- Bytes sent: `{result.bytes_sent}`",
            f"- Bytes received: `{result.bytes_received}`",
            f"- Communication source: `{net_delta.get('source', result.metadata.get('communication_source'))}`",
            f"- Communication note: `{net_delta.get('scope', '')}`",
            f"- Output: `{result.output_path}`",
            f"- Operation: `{operation}`",
            f"- Result size: `{result_size}`",
            f"- Intersection size: `{result.metadata.get('intersection_size')}`",
            "",
            "### Command",
            "",
            "```bash",
            " ".join(result.command or ["<in-process>"]),
            "```",
            "",
            "### Stdout tail",
            "",
            "```text",
            result.stdout[-4000:],
            "```",
            "",
            "### Stderr tail",
            "",
            "```text",
            result.stderr[-4000:],
            "```",
        ]
    p.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return p
