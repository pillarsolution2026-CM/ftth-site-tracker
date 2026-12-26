"""The frozen drawing corrections, drawn into the document (ADR-097): the file shows the corrected
drawing, and the build reads from it the same rows as it makes itself (`apply_corrections`)."""

from __future__ import annotations

import math
import uuid
from pathlib import Path
from typing import Any

import pytest
from ezdxf.document import Drawing

from cad_worker.adapters.export_process import EzdxfModelWriter
from cad_worker.adapters.ezdxf_reader import EzdxfReader
from cad_worker.application.ports import ExportFailure, ModelExportOutput
from cad_worker.domain.corrections import apply_corrections, parse_corrections
from cad_worker.domain.design_build import DrawingData, SourceCurve, SourceInsert, SourceText
from cad_worker.domain.model import CurveRow, InsertRow, TextRow
from tests.support.network_drawing import (
    NetworkDrawing,
    at,
    found,
    inputs_of,
    model,
    named,
    network_drawing,
    written,
)


@pytest.fixture
def drawing() -> NetworkDrawing:
    return network_drawing()


def frozen(*bodies: dict[str, Any]) -> list[dict[str, Any]]:
    return [{"id": str(uuid.uuid4()), "correction": body} for body in bodies]


def draw(
    tmp_path: Path, drawing: NetworkDrawing, *bodies: dict[str, Any]
) -> tuple[Drawing, ModelExportOutput]:
    return written(tmp_path, drawing, model(), frozen(*bodies))


def rows_of(path: Path) -> DrawingData:
    curves, inserts, texts = [], [], []
    for row in EzdxfReader().open(path).features():
        if isinstance(row, CurveRow):
            points = tuple((p[0], p[1]) for p in row.points)
            curves.append(
                SourceCurve(row.handle, row.layer, points, row.is_closed, row.entity_type)
            )
        elif isinstance(row, InsertRow):
            x, y = (row.centre or row.position)[:2]
            inserts.append(SourceInsert(row.handle, row.layer, row.block_name, (x, y), ()))
        elif isinstance(row, TextRow):
            x, y = row.position[:2]
            texts.append(
                SourceText(
                    row.handle, row.layer, (x, y), row.height, row.raw_text, row.text, row.readable
                )
            )
    return DrawingData(tuple(curves), tuple(inserts), tuple(texts))


def shown(data: DrawingData) -> tuple[list[Any], ...]:
    """What is drawn where, without the handles (an added item gets another one in a file) and
    whatever the direction of a line."""

    def r(points: Any) -> tuple[tuple[float, float], ...]:
        out = tuple((round(x, 3), round(y, 3)) for x, y in points)
        return min(out, out[::-1])

    return (
        sorted((c.layer, c.closed, r(c.points)) for c in data.curves),
        sorted((i.layer, r([i.position])) for i in data.inserts),
        sorted((t.layer, t.text, r([t.position]), round(t.height or 0, 3)) for t in data.texts),
    )


def test_the_file_and_the_build_show_the_same_corrected_drawing(
    tmp_path: Path, drawing: NetworkDrawing
) -> None:
    x, y = at(0, 0)
    d = drawing
    corrections = frozen(
        {"kind": "move_layer", "handle": d["frame"], "toLayer": "BOX"},
        {"kind": "set_text", "handle": d["spare"], "text": "SP6(7/3.5)"},
        {"kind": "add_text", "layer": "LABELS", "x": x + 5, "y": y + 9, "text": "SP1", "height": None},
        {"kind": "add_item", "layer": "BOX", "x": x + 80, "y": y + 12},
        {"kind": "add_layer", "layer": "SINGLE B", "like": "SINGLE"},
        {
            "kind": "add_curve", "layer": "SINGLE B", "closed": False,
            "points": [[x + 80, y], [x + 80, y + 10]],
        },
        {
            "kind": "add_curve", "layer": "SINGLE", "closed": False,
            "points": [[x + 200, y + 12], [x + 210, y + 12]],
        },
        {"kind": "move_item", "handle": d["b1"], "dx": 2, "dy": 1},
        {"kind": "copy_item", "handle": d["s1"], "dx": 10, "dy": 0},
        {"kind": "rotate_item", "handle": d["s2"], "x": x + 200, "y": y, "angle": 10},
        {"kind": "scale_item", "handle": d["duct-type"], "x": x, "y": y, "factor": 2},
        {
            "kind": "mirror_item", "handle": d["b2-type"],
            "x1": x + 200, "y1": y, "x2": x + 200, "y2": y + 5,
        },
        {
            "kind": "set_curve", "handle": d["duct"], "closed": False,
            "points": [[x, y], [x + 90, y + 3], [x + 200, y]],
        },
        {"kind": "erase_item", "handle": d["b2-length"]},
        {"kind": "rename_layer", "from": "CONN", "to": "CONN 2"},
        {"kind": "delete_layer", "layer": "FRAMES"},
        {"kind": "dismiss_problem", "code": "ROUTE_SPLIT", "handle": d["s1"], "reason": "fine"},
    )  # fmt: skip
    doc, output = written(tmp_path, drawing, model(), corrections)
    assert output.warnings == ()
    built = apply_corrections(
        rows_of(tmp_path / "original.dxf"), parse_corrections(corrections), metres_per_unit=1.0
    )
    for ours, builds in zip(shown(rows_of(tmp_path / "out.dxf")), shown(built), strict=True):
        assert ours == builds
    # An added item of a layer whose items are all one block looks like them.
    assert len(found(doc, 'INSERT[name=="BOXSYM"]')) == 3
    # The new layer looks like the one it was added like.
    assert doc.layers.get("SINGLE B").color == 5


def test_routes_merged_are_one_line_under_the_key_handle(
    tmp_path: Path, drawing: NetworkDrawing
) -> None:
    end = drawing.doc.modelspace().add_lwpolyline(
        [at(40, 28), at(60, 28)], dxfattribs={"layer": "SINGLE"}
    )
    drawing.names["tail"] = end.dxf.handle
    handles = [drawing["tail"], drawing["s1"]]
    doc, output = draw(tmp_path, drawing, {"kind": "merge_routes", "handles": handles})
    assert output.warnings == ()
    [one] = [
        e for e in found(doc, 'LWPOLYLINE[layer=="SINGLE"]')
        if e.dxf.handle != drawing["s2"]
    ]  # fmt: skip
    ends = {tuple(round(v, 3) for v in p) for p in one.get_points("xy")}
    assert ends == {at(40, 0), at(40, 28), at(60, 28)}
    assert one.dxf.const_width == pytest.approx(0.1)


def test_what_a_correction_added_can_be_named_by_the_model(
    tmp_path: Path, drawing: NetworkDrawing
) -> None:
    x, y = at(80, 0)
    corrections = frozen(
        {"kind": "add_curve", "layer": "SINGLE", "closed": False, "points": [[x, y], [x, y + 9]]},
        {"kind": "add_item", "layer": "BOX", "x": x, "y": y + 9},
        {"kind": "add_text", "layer": "LABELS", "x": x, "y": y, "text": "SP3", "height": 1.0},
    )
    curve, item, text = (f"FIX-{c['id']}" for c in corrections)
    wanted = model(
        clearLayers=["SINGLE", "BOX", "LABELS"],
        keep=[item, text],
        counts=[{"handle": text, "was": 3, "now": 2}],
        remove=[curve],
    )
    doc, output = written(tmp_path, drawing, wanted, corrections)
    assert output.warnings == ()
    msp = doc.modelspace()
    assert len(msp.query('*[layer=="SINGLE"]')) == 0
    assert [e.dxf.name for e in msp.query('*[layer=="BOX"]')] == ["BOXSYM"]
    assert [e.dxf.text for e in msp.query('*[layer=="LABELS"]')] == ["SP2"]


def test_an_arc_and_a_bulge_stay_true(tmp_path: Path, drawing: NetworkDrawing) -> None:
    x, y = at(120, 50)
    path = [[x + 5, y], [x, y + 5], [x - 5, y]]
    doc, output = draw(
        tmp_path, drawing,
        {
            "kind": "add_curve", "layer": "DUCT", "points": path, "closed": False,
            "arc": {"x": x, "y": y, "r": 5, "start": 0, "end": 180},
        },
        {
            "kind": "add_curve", "layer": "DUCT", "points": path, "closed": False,
            "vertices": [[x + 5, y, 1.0], [x - 5, y, 0]],
        },
    )  # fmt: skip
    assert output.warnings == ()
    [arc] = found(doc, "ARC")
    assert (arc.dxf.radius, arc.dxf.start_angle, arc.dxf.end_angle) == (5, 0, 180)
    bulged = [e for e in found(doc, "LWPOLYLINE") if e.has_arc]
    assert [e.get_points("xyb")[0][2] for e in bulged] == [1.0]


def test_a_style_reaches_the_parts_of_a_symbol_and_not_the_other_symbols(
    tmp_path: Path, drawing: NetworkDrawing
) -> None:
    style = {"color": "#00ff00", "linetype": "dashed", "lineweight": 0.5}
    doc, output = draw(
        tmp_path, drawing,
        {"kind": "set_style", "handle": drawing["b1"], **style},
        {"kind": "set_style", "handle": drawing["s1"], **style},
    )  # fmt: skip
    assert output.warnings == ()
    line, insert = named(doc, drawing["s1"]), named(doc, drawing["b1"])
    parts = [e for e in doc.blocks.get(insert.dxf.name) if e.dxftype() != "ATTDEF"]
    for entity in (line, *parts):
        assert entity.dxf.true_color == 0x00FF00 and entity.dxf.lineweight == 50
        assert entity.dxf.linetype == "FTTH_DASHED"
    assert named(doc, drawing["b2"]).dxf.name == "BOXSYM"
    assert not any(e.dxf.hasattr("true_color") for e in doc.blocks.get("BOXSYM"))


def test_an_attribute_and_a_mirrored_symbol(tmp_path: Path, drawing: NetworkDrawing) -> None:
    x, y = at(40, 30)
    doc, output = draw(
        tmp_path, drawing,
        {"kind": "set_attribute", "handle": drawing["b1"], "from": "1", "to": "7"},
        {"kind": "mirror_item", "handle": drawing["b1"], "x1": x, "y1": y, "x2": x + 1, "y2": y + 1},
        {"kind": "copy_item", "handle": drawing["b2"], "dx": 1, "dy": 1, "toLayer": "BOX B"},
    )  # fmt: skip
    assert output.warnings == ()
    insert = named(doc, drawing["b1"])
    assert [a.dxf.text for a in insert.attribs] == ["7"]
    assert math.dist(insert.dxf.insert.vec2, (x, y)) < 0.001
    [copy] = found(doc, 'INSERT[layer=="BOX B"]')
    assert [a.dxf.text for a in copy.attribs] == ["2"]


def test_what_cannot_be_drawn_is_said(tmp_path: Path, drawing: NetworkDrawing) -> None:
    x, y = at(0, 0)
    group = {"kind": "set_group", "name": "G", "handles": [drawing["s1"], drawing["s2"]]}
    doc, output = draw(
        tmp_path, drawing,
        {
            "kind": "add_note", "note": "leader", "layer": "LABELS", "text": "N",
            "points": [[x, y], [x + 1, y]],
        },
        {**group, "block": False},
        {"kind": "set_order", "handle": drawing["s1"], "order": 1},
        {"kind": "erase_item", "handle": "AAAAA"},
        {"kind": "set_attribute", "handle": drawing["b1"], "from": "other", "to": "7"},
        {"kind": "erase_item", "handle": drawing["s1"]},
    )  # fmt: skip
    assert output.warnings == (
        {
            "code": "CORRECTION_NOT_DRAWN",
            "count": 5,
            "kinds": ["add_note", "set_group", "set_order", "erase_item", "set_attribute"],
        },
    )
    assert drawing["s1"] not in doc.entitydb  # the others are drawn


def test_corrections_that_are_not_as_the_contract_fail(
    tmp_path: Path, drawing: NetworkDrawing
) -> None:
    source = drawing.save(tmp_path / "in.dxf")
    inputs = inputs_of(drawing, model(), frozen({"kind": "explode"}))
    with pytest.raises(ExportFailure) as failure:
        EzdxfModelWriter().write_to(source, tmp_path / "out.dxf", inputs)
    assert failure.value.code == "MODEL_INVALID"
