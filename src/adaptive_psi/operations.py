"""
Post-PSI operations: union, union-count, match.

These operations build on top of a completed PSI (intersection) result.
No additional cryptographic protocol is needed in the semi-honest model:

- **union-count**: |A ∪ B| = |A| + |B| - |A ∩ B|. Set sizes are public info.
- **union (element-level)**: After PSI, both parties know the intersection I.
  Each party computes its unique elements (A\\I or B\\I) and sends them to the
  other party. Both parties then merge: I ∪ (A\\I) ∪ (B\\I) = A ∪ B.
  This reveals |A\\B| and |B\\A| but not which specific elements are unique.
- **match**: Equivalent to extreme asymmetric PSI. Routed to APSI automatically.
"""
from __future__ import annotations

import socket
import struct
import time
from pathlib import Path
from typing import Any

from .models import OperationResult
from .util import count_lines, read_set, write_lines


# ═══════════════════════════════════════════════════════════════
# Union Count (Inclusion-Exclusion)
# ═══════════════════════════════════════════════════════════════

def compute_union_count(
    left_size: int,
    right_size: int,
    intersection_size: int,
) -> OperationResult:
    """Compute |A ∪ B| = |A| + |B| - |A ∩ B|.

    This is zero-communication: set sizes are public metadata, and the
    intersection size is known to the receiver after PSI completes.
    """
    union_size = left_size + right_size - intersection_size
    return OperationResult(
        operation="union-count",
        intersection_size=intersection_size,
        union_size=union_size,
        left_size=left_size,
        right_size=right_size,
        output_path=None,
        extra_info={
            "formula": "|A ∪ B| = |A| + |B| - |A ∩ B|",
            "left_size": left_size,
            "right_size": right_size,
            "intersection_size": intersection_size,
            "union_size": union_size,
            "communication_overhead": "zero (set sizes are public metadata)",
        },
    )


# ═══════════════════════════════════════════════════════════════
# Union (Element-level) — Local (in-process, for testing)
# ═══════════════════════════════════════════════════════════════

def compute_union_local(
    left_path: Path,
    right_path: Path,
    intersection_path: Path,
    output_path: Path,
) -> OperationResult:
    """Compute A ∪ B locally (testing only, not privacy-preserving)."""
    a = read_set(left_path)
    b = read_set(right_path)
    inter = read_set(intersection_path)
    union = a | b

    output_path.parent.mkdir(parents=True, exist_ok=True)
    write_lines(output_path, sorted(union))

    return OperationResult(
        operation="union",
        intersection_size=len(inter),
        union_size=len(union),
        left_size=len(a),
        right_size=len(b),
        output_path=output_path,
        extra_info={
            "unique_left": len(a - inter),
            "unique_right": len(b - inter),
            "mode": "local (not privacy-preserving)",
        },
    )


# ═══════════════════════════════════════════════════════════════
# Union (Element-level) — Distributed (semi-honest, TCP exchange)
# ═══════════════════════════════════════════════════════════════

def _send_all(sock: socket.socket, data: bytes) -> None:
    """Send all bytes, handling partial sends."""
    sent = 0
    while sent < len(data):
        n = sock.send(data[sent:])
        if n == 0:
            raise RuntimeError("connection closed during send")
        sent += n


def _recv_exact(sock: socket.socket, n: int) -> bytes:
    """Receive exactly n bytes."""
    buf = bytearray()
    while len(buf) < n:
        chunk = sock.recv(min(n - len(buf), 65536))
        if not chunk:
            raise RuntimeError("connection closed during recv")
        buf.extend(chunk)
    return bytes(buf)


def _send_set(sock: socket.socket, items: set[str]) -> None:
    """Send a set of strings: [4-byte count][for each: 4-byte len][bytes]."""
    encoded = [s.encode("utf-8") for s in items]
    _send_all(sock, struct.pack("!I", len(encoded)))
    for item in encoded:
        _send_all(sock, struct.pack("!I", len(item)))
        _send_all(sock, item)


def _recv_set(sock: socket.socket) -> set[str]:
    """Receive a set of strings."""
    count = struct.unpack("!I", _recv_exact(sock, 4))[0]
    result = set()
    for _ in range(count):
        length = struct.unpack("!I", _recv_exact(sock, 4))[0]
        data = _recv_exact(sock, length)
        result.add(data.decode("utf-8"))
    return result


def compute_union_distributed(
    local_input_path: Path,
    intersection_path: Path,
    output_path: Path,
    *,
    role: str,
    host: str,
    port: int,
    local_size: int,
) -> OperationResult:
    """Compute A ∪ B in distributed semi-honest mode.

    After PSI completes, both parties know the intersection I.
    Each party sends its unique elements (local_set \\ I) to the peer.
    Both parties then merge: I ∪ (A\\I) ∪ (B\\I) = A ∪ B.

    This reveals |A\\B| and |B\\A| (the count of unique elements each party has),
    but not the specific unique elements themselves (they are sent in shuffled order).

    Communication: O(|A\\B| + |B\\A|) items, each item is a hash string.
    """
    local_set = read_set(local_input_path)
    intersection = read_set(intersection_path)
    unique_local = local_set - intersection  # Elements only I have

    is_sender = role in {"sender", "server", "party_a"}

    # Exchange unique elements over TCP
    if is_sender:
        # Sender: listen for receiver connection.
        # Brief delay so receiver has time to start its retry loop.
        time.sleep(2)
        srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        srv.bind((host, port))
        srv.listen(1)
        srv.settimeout(55)
        conn, _ = srv.accept()
        try:
            _send_set(conn, unique_local)
            peer_unique = _recv_set(conn)
        finally:
            conn.close()
            srv.close()
    else:
        # Receiver: connect to sender with 60 retries (60s max).
        # Docker-based engines (ECDH/KKRT/RR22) may take 10-30s
        # to reach the union exchange after PSI completes.
        # NOTE: Must create a new socket per attempt because macOS
        # fails with EINVAL when reusing a socket after a failed connect().
        cli = None
        max_retries = 60
        for attempt in range(max_retries):
            try:
                cli = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
                cli.settimeout(55)
                cli.connect((host, port))
                break
            except (ConnectionRefusedError, OSError):
                if cli:
                    cli.close()
                if attempt == max_retries - 1:
                    raise
                time.sleep(1)
        try:
            peer_unique = _recv_set(cli)
            _send_set(cli, unique_local)
        finally:
            if cli:
                cli.close()

    # Merge: intersection ∪ unique_local ∪ peer_unique = A ∪ B
    union = intersection | unique_local | peer_unique

    output_path.parent.mkdir(parents=True, exist_ok=True)
    write_lines(output_path, sorted(union))

    return OperationResult(
        operation="union",
        intersection_size=len(intersection),
        union_size=len(union),
        left_size=local_size,
        right_size=None,
        output_path=output_path,
        extra_info={
            "unique_local": len(unique_local),
            "unique_peer": len(peer_unique),
            "mode": "distributed semi-honest (unique element exchange)",
            "communication": f"{len(unique_local) + len(peer_unique)} hash items exchanged",
            "security_note": "reveals |A\\B| and |B\\A| counts; unique elements sent in set order (shuffled by hash)",
        },
    )


# ═══════════════════════════════════════════════════════════════
# Match (Membership Testing)
# ═══════════════════════════════════════════════════════════════

def compute_match_result(
    intersection_path: Path,
    output_path: Path,
    local_size: int,
) -> OperationResult:
    """Match result: the intersection IS the match result.

    Membership testing is just extreme asymmetric PSI. The output is
    the set of query elements that exist in the database.
    """
    matched = read_set(intersection_path)
    return OperationResult(
        operation="match",
        intersection_size=len(matched),
        union_size=None,
        left_size=local_size,
        right_size=None,
        output_path=intersection_path,
        extra_info={
            "matched_count": len(matched),
            "query_size": local_size,
            "note": "Match = extreme asymmetric PSI; intersection output is the match result",
        },
    )
