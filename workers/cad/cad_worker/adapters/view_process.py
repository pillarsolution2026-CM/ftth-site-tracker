"""Drawing view render in a child process (security review M1, ADR-039; `child_process.py`).

The child writes the gzip view and a small result JSON; the view never crosses the process
boundary. The limits: wall clock -> `TIMEOUT`, address space (Linux) -> `TOO_LARGE`.
"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any, cast, get_args

from cad_worker.adapters.child_process import (
    DEFAULT_MAX_MEMORY_MB,
    DEFAULT_TIMEOUT_S,
    ChildFailedError,
    child_main,
    run_child,
)
from cad_worker.application.ports import RenderOutput, ViewFailure, ViewFailureCode
from cad_worker.domain.drawing_view import (
    DRAWING_VIEW_MAX_JSON_BYTES,
    DRAWING_VIEW_MAX_PARTS,
    DRAWING_VIEW_MAX_TEXTS,
    DRAWING_VIEW_MAX_VERTICES,
)
from cad_worker.domain.extents import Extents

_CODES: frozenset[str] = frozenset(get_args(ViewFailureCode))


class SubprocessViewRenderer:
    def __init__(
        self,
        *,
        timeout_s: float = DEFAULT_TIMEOUT_S,
        max_memory_mb: int = DEFAULT_MAX_MEMORY_MB,
        python: str = sys.executable,
        max_vertices: int = DRAWING_VIEW_MAX_VERTICES,
        max_texts: int = DRAWING_VIEW_MAX_TEXTS,
        max_parts: int = DRAWING_VIEW_MAX_PARTS,
        max_json_bytes: int = DRAWING_VIEW_MAX_JSON_BYTES,
    ) -> None:
        self._timeout_s = timeout_s
        self._max_memory_mb = max_memory_mb
        self._python = python
        self._caps = {
            "maxVertices": max_vertices,
            "maxTexts": max_texts,
            "maxParts": max_parts,
            "maxJsonBytes": max_json_bytes,
        }

    def render_to(
        self, dxf: Path, out: Path, cad_file_id: str, extents: Extents | None
    ) -> RenderOutput:
        request = {
            "dxf": str(dxf),
            "cadFileId": cad_file_id,
            "extents": None
            if extents is None
            else [extents.min_x, extents.min_y, extents.max_x, extents.max_y],
            **self._caps,
        }
        try:
            result = run_child(
                "cad_worker.adapters.view_process",
                request,
                out,
                timeout_s=self._timeout_s,
                max_memory_mb=self._max_memory_mb,
                python=self._python,
            )
        except ChildFailedError as failure:
            code = failure.code if failure.code in _CODES else "INTERNAL"
            raise ViewFailure(cast(ViewFailureCode, code), failure.message) from failure
        stats = result.get("stats")
        return RenderOutput(
            size_bytes=int(result["sizeBytes"]),
            json_bytes=int(result["jsonBytes"]),
            stats=dict(stats) if isinstance(stats, dict) else {},
        )


def _render(request: dict[str, Any]) -> dict[str, Any]:
    from cad_worker.adapters.ezdxf_view import EzdxfViewRenderer

    ext = request["extents"]
    try:
        output = EzdxfViewRenderer(
            max_vertices=int(request["maxVertices"]),
            max_texts=int(request["maxTexts"]),
            max_parts=int(request["maxParts"]),
            max_json_bytes=int(request["maxJsonBytes"]),
        ).render_to(
            Path(request["dxf"]),
            Path(request["out"]),
            str(request["cadFileId"]),
            None if ext is None else Extents(*(float(v) for v in ext)),
        )
    except ViewFailure as failure:
        raise ChildFailedError(failure.code, failure.message) from failure
    return {
        "sizeBytes": output.size_bytes,
        "jsonBytes": output.json_bytes,
        "stats": output.stats,
    }


if __name__ == "__main__":
    sys.exit(child_main(sys.argv[1], _render))
