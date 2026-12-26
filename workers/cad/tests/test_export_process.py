"""The As-Built DXF written in a child process with limits, as the drawing view (ADR-097)."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

from cad_worker.adapters.export_process import SubprocessModelWriter
from cad_worker.application.ports import ExportFailure
from tests.support.network_drawing import (
    TURNED,
    NetworkDrawing,
    inputs_of,
    model,
    network_drawing,
    read_clean,
)


@pytest.fixture
def drawing() -> NetworkDrawing:
    return network_drawing(0.001, TURNED)


def test_the_child_writes_the_file_and_answers_stats_and_warnings(
    tmp_path: Path, drawing: NetworkDrawing
) -> None:
    source, out = drawing.save(tmp_path / "in.dxf"), tmp_path / "out.dxf"
    wanted = model(remove=[drawing["s2"], "AAAAA"])
    output = SubprocessModelWriter(timeout_s=120).write_to(source, out, inputs_of(drawing, wanted))
    assert output.stats.to_json() == {"designFeatures": 3, "editedFeatures": 1, "addedFeatures": 0}
    assert output.warnings == (
        {"code": "HANDLE_NOT_FOUND", "count": 1, "handles": ["AAAAA"]},
    )  # fmt: skip
    assert drawing["s2"] not in read_clean(out.read_bytes()).entitydb


def test_a_slow_child_is_stopped(tmp_path: Path, drawing: NetworkDrawing) -> None:
    source, out = drawing.save(tmp_path / "in.dxf"), tmp_path / "out.dxf"
    with pytest.raises(ExportFailure) as failure:
        SubprocessModelWriter(timeout_s=0.01).write_to(source, out, inputs_of(drawing, model()))
    assert failure.value.code == "TIMEOUT" and not out.exists()


def test_what_the_child_refuses_keeps_its_code(tmp_path: Path, drawing: NetworkDrawing) -> None:
    source, out = drawing.save(tmp_path / "in.dxf"), tmp_path / "out.dxf"
    writer = SubprocessModelWriter(timeout_s=120)
    with pytest.raises(ExportFailure) as failure:
        writer.write_to(source, out, inputs_of(drawing, model(format=9)))
    assert failure.value.code == "MODEL_INVALID" and "format" in failure.value.message
    assert not out.exists()


@pytest.mark.skipif(sys.platform == "win32", reason="RLIMIT_AS needs POSIX")
def test_a_child_over_the_memory_limit_fails(tmp_path: Path, drawing: NetworkDrawing) -> None:
    source, out = drawing.save(tmp_path / "in.dxf"), tmp_path / "out.dxf"
    with pytest.raises(ExportFailure) as failure:
        SubprocessModelWriter(timeout_s=120, max_memory_mb=64).write_to(
            source, out, inputs_of(drawing, model())
        )
    assert failure.value.code in ("TOO_LARGE", "INTERNAL") and not out.exists()
