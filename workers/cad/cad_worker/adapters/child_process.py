"""One job step in a child process (security review M1): a crafted drawing must not hang or exhaust
the shared worker.

`run_child` runs `python -m <module> <request.json>` with a wall-clock timeout (killed at the end
of it) and `child_main` limits the child's own address space with RLIMIT_AS before it imports ezdxf
(Linux; a no-op where `resource` is missing, e.g. Windows). Setting the limit in the child, not
with `preexec_fn`, is safe with the worker's heartbeat thread. The answer is a small JSON file;
drawings never cross the process boundary.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any

DEFAULT_TIMEOUT_S = 300.0
DEFAULT_MAX_MEMORY_MB = 3072
_MESSAGE_LIMIT = 2000


class ChildFailedError(Exception):
    """`code`: `TIMEOUT`, `TOO_LARGE`, `INTERNAL`, or what the child itself answered."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message[-_MESSAGE_LIMIT:]


def run_child(
    module: str,
    request: dict[str, Any],
    out: Path,
    *,
    timeout_s: float,
    max_memory_mb: int,
    python: str = sys.executable,
) -> dict[str, Any]:
    """The child's answer; `out` (the file it writes) is removed when it fails."""
    try:
        return _run(module, request, out, timeout_s, max_memory_mb, python)
    except ChildFailedError:
        out.unlink(missing_ok=True)
        raise


def _run(
    module: str,
    request: dict[str, Any],
    out: Path,
    timeout_s: float,
    max_memory_mb: int,
    python: str,
) -> dict[str, Any]:
    request_path = out.with_name(out.name + ".request.json")
    result_path = out.with_name(out.name + ".result.json")
    request = {**request, "out": str(out), "result": str(result_path), "maxMemoryMb": max_memory_mb}
    request_path.write_text(json.dumps(request), "utf-8")
    env = {**os.environ, "OPENBLAS_NUM_THREADS": "1", "OMP_NUM_THREADS": "1"}
    try:
        proc = subprocess.run(
            [python, "-m", module, str(request_path)],
            capture_output=True,
            text=True,
            errors="replace",
            timeout=timeout_s,
            env=env,
            check=False,
        )
    except subprocess.TimeoutExpired as exc:  # the child is killed by subprocess.run
        raise ChildFailedError("TIMEOUT", f"{module} exceeded {timeout_s} s") from exc
    except OSError as exc:
        raise ChildFailedError("INTERNAL", f"cannot run {python}: {exc}") from exc
    result = _read_result(result_path)
    if result is None:
        if "MemoryError" in proc.stderr:
            raise ChildFailedError("TOO_LARGE", f"{module} exceeded the memory limit")
        stderr = proc.stderr.strip()[-_MESSAGE_LIMIT:]
        raise ChildFailedError("INTERNAL", f"{module} exited with {proc.returncode}: {stderr}")
    if not result.get("ok"):
        raise ChildFailedError(str(result.get("code")), str(result.get("message", "")))
    return result


def _read_result(path: Path) -> dict[str, Any] | None:
    try:
        data = json.loads(path.read_text("utf-8"))
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) else None


def limit_memory(max_memory_mb: int) -> None:
    """RLIMIT_AS for this process (Linux); nothing where `resource` is unavailable."""
    try:
        import resource
    except ImportError:  # pragma: no cover - Windows
        return
    limit = max_memory_mb * 1024 * 1024
    resource.setrlimit(resource.RLIMIT_AS, (limit, limit))


def child_main(request_path: str, work: Callable[[dict[str, Any]], dict[str, Any]]) -> int:
    """In the child: answers what `work` returns, or its ChildFailedError."""
    request = json.loads(Path(request_path).read_text("utf-8"))
    limit_memory(int(request["maxMemoryMb"]))
    result: dict[str, Any]
    try:
        result = {"ok": True, **work(request)}
    except ChildFailedError as failure:
        result = {"ok": False, "code": failure.code, "message": failure.message}
    except MemoryError:
        result = {"ok": False, "code": "TOO_LARGE", "message": "the memory limit was exceeded"}
    Path(request["result"]).write_text(json.dumps(result), "utf-8")
    return 0
