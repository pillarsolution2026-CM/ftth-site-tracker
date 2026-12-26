"""The As-Built DXF written into the original drawing, in a child process with the limits of the
drawing view (ADR-097, `child_process.py`): the original is an uploaded file, read again here.

original -> the revision's frozen corrections -> the drawing model -> DXF.
"""

from __future__ import annotations

import dataclasses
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
from cad_worker.application.ports import (
    ExportFailure,
    ExportFailureCode,
    ModelExportInputs,
    ModelExportOutput,
)
from cad_worker.domain.asbuilt_drawing import ExportStats
from cad_worker.domain.corrections import (
    CorrectionInvalidError,
    layer_aliases,
    with_layer_aliases,
)
from cad_worker.domain.design_build import MappingInvalidError, parse_rules
from cad_worker.domain.export_model import (
    ExportModelError,
    ModelStats,
    cleared_layers,
    parse_export_model,
)
from cad_worker.domain.placement import (
    PlacementInvalidError,
    make_placer,
    parse_placement,
)

_CODES: frozenset[str] = frozenset(get_args(ExportFailureCode))


class SubprocessModelWriter:
    def __init__(
        self,
        *,
        timeout_s: float = DEFAULT_TIMEOUT_S,
        max_memory_mb: int = DEFAULT_MAX_MEMORY_MB,
        python: str = sys.executable,
    ) -> None:
        self._timeout_s = timeout_s
        self._max_memory_mb = max_memory_mb
        self._python = python

    def write_to(self, dxf: Path, out: Path, inputs: ModelExportInputs) -> ModelExportOutput:
        try:
            result = run_child(
                "cad_worker.adapters.export_process",
                {"dxf": str(dxf), "inputs": dataclasses.asdict(inputs)},
                out,
                timeout_s=self._timeout_s,
                max_memory_mb=self._max_memory_mb,
                python=self._python,
            )
        except ChildFailedError as failure:
            code = failure.code if failure.code in _CODES else "INTERNAL"
            raise ExportFailure(cast(ExportFailureCode, code), failure.message) from failure
        stats = ModelStats.model_validate(result["stats"])
        return ModelExportOutput(
            ExportStats(stats.design_features, stats.edited_features, stats.added_features),
            tuple(result["warnings"]),
        )


class EzdxfModelWriter:
    """The work itself, in this process."""

    def write_to(self, dxf: Path, out: Path, inputs: ModelExportInputs) -> ModelExportOutput:
        from ezdxf import recover

        from cad_worker.adapters.ezdxf_canvas import Canvas
        from cad_worker.adapters.ezdxf_corrections import draw_corrections
        from cad_worker.adapters.ezdxf_model import write_model

        try:
            model = parse_export_model(inputs.model, inputs.crs_epsg)
            placer = make_placer(
                parse_placement(inputs.placement), inputs.crs_epsg, inputs.metres_per_unit
            )
            try:
                doc, _ = recover.readfile(str(dxf))
            except MemoryError:
                raise
            except Exception as exc:
                raise ExportFailure("READ_FAILED", f"{type(exc).__name__}: {exc}") from exc
            canvas = Canvas(doc)
            corrections = draw_corrections(canvas, inputs.corrections, placer.unit_m)
            rules = parse_rules(with_layer_aliases(inputs.rules or [], layer_aliases(corrections)))
            clear = cleared_layers(model, inputs.rules, corrections)
            write_model(canvas, model, clear, placer, rules)
        except (
            ExportModelError,
            CorrectionInvalidError,
            MappingInvalidError,
            PlacementInvalidError,
        ) as exc:
            raise ExportFailure("MODEL_INVALID", str(exc)) from exc
        canvas.finish()
        audit = doc.audit()
        for _error in audit.errors:
            canvas.warnings.add("AUDIT_ERROR")
        doc.saveas(out)
        return ModelExportOutput(model.export_stats, canvas.warnings.to_json())


def _write(request: dict[str, Any]) -> dict[str, Any]:
    inputs = ModelExportInputs(**request["inputs"])
    try:
        output = EzdxfModelWriter().write_to(Path(request["dxf"]), Path(request["out"]), inputs)
    except ExportFailure as failure:
        raise ChildFailedError(failure.code, failure.message) from failure
    return {"stats": output.stats.to_json(), "warnings": list(output.warnings)}


if __name__ == "__main__":
    sys.exit(child_main(sys.argv[1], _write))
