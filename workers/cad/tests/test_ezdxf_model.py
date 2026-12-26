"""The drawing model of the API written into a copy of a synthetic drawing (ADR-097), saved, read
again and audited. The same cases run on a drawing turned, scaled and in millimetres."""

from __future__ import annotations

import math
from pathlib import Path
from typing import Any

import pytest
from ezdxf.document import Drawing
from ezdxf.math import Vec3

from cad_worker.adapters.export_process import EzdxfModelWriter
from cad_worker.application.ports import ExportFailure
from cad_worker.domain.export_model import (
    BESIDE_GAP,
    CROSS_HALF,
    DOT_RADIUS,
    FAINT_TRANSPARENCY,
    ROUTE_TEXT_GAP,
)
from tests.support.network_drawing import (
    NETWORK,
    TEXT_M,
    TURNED,
    NetworkDrawing,
    at,
    content,
    element,
    found,
    inputs_of,
    model,
    named,
    network_drawing,
    read_clean,
    written,
)

FRAMES = [
    pytest.param((1.0, None), id="metres"),
    pytest.param((0.001, TURNED), id="turned-scaled-mm"),
]


@pytest.fixture(params=FRAMES)
def drawing(request: pytest.FixtureRequest) -> NetworkDrawing:
    metres_per_unit, placement = request.param
    return network_drawing(metres_per_unit, placement)


@pytest.fixture
def plain() -> NetworkDrawing:
    return network_drawing()


def line(**over: Any) -> dict[str, Any]:
    return {
        "elementId": element(), "layer": "DUCT", "like": None, "points": [at(0, 5), at(50, 5)],
        "look": "strong", **over,
    }  # fmt: skip


def symbol(**over: Any) -> dict[str, Any]:
    return {
        "elementId": element(), "type": "box", "layer": "BOX", "copyOf": None, "at": at(60, 40),
        "look": "strong", **over,
    }  # fmt: skip


def mark(**over: Any) -> dict[str, Any]:
    return {
        "elementId": element(), "kind": "connector", "layer": "DUCT", "like": None,
        "at": at(60, 0), "angleRad": 0, "look": "strong", **over,
    }  # fmt: skip


def text(**over: Any) -> dict[str, Any]:
    return {
        "elementId": element(), "lines": ["NEW"], "replaces": [], "like": None, "layer": "LABELS",
        "at": at(50, 0), "angleRad": 0, "beside": False, "look": "strong", **over,
    }  # fmt: skip


def new_entities(before: NetworkDrawing, after: Drawing) -> list[Any]:
    old = {str(e.dxf.handle) for e in before.doc.modelspace()}
    return [e for e in after.modelspace() if str(e.dxf.handle) not in old]


def metres(drawing: NetworkDrawing, point: Any) -> tuple[float, float]:
    """A place of the file, back in project metres."""
    x, y = Vec3(point).x, Vec3(point).y
    return drawing.placer.to_project((x, y))


def near(drawing: NetworkDrawing, point: Any, expected: tuple[float, float]) -> bool:
    return math.dist(metres(drawing, point), expected) < 0.01


def unit(drawing: NetworkDrawing) -> float:
    """Drawing units in a metre."""
    return 1.0 / drawing.placer.unit_m


def faint(entity: Any) -> bool:
    return bool(entity.transparency == pytest.approx(FAINT_TRANSPARENCY, abs=0.01))


# ---------- the base map ----------


def test_what_the_model_does_not_name_stays_exactly(tmp_path: Path) -> None:
    drawing = network_drawing(0.001, TURNED)
    before = content(read_clean(drawing.save(tmp_path / "before.dxf").read_bytes()))
    named = {drawing[k] for k in ("s2", "b2", "b2-num", "duct-type", "spare", "b1", "b1-num")}
    wanted = model(
        remove=[drawing["s2"]],
        faint=[drawing["b1"]],
        counts=[{"handle": drawing["spare"], "was": 5, "now": 4}],
        lines=[line(like=drawing["duct"])],
        symbols=[symbol(copyOf={"handles": [drawing["b2"]], "at": at(200, 14)})],
        marks=[mark(kind=k) for k in ("cancelled", "ring", "connector", "dug_end", "removed")],
        texts=[text(replaces=[drawing["duct-type"]])],
    )
    after_doc, output = written(tmp_path, drawing, wanted)
    after = content(after_doc)
    assert output.warnings == ()
    gone = {drawing["s2"], drawing["duct-type"]}
    assert gone.isdisjoint(after)
    for handle, tags in before.items():
        if handle not in named:
            assert after[handle] == tags, handle
    # The copied symbol itself is where it was.
    assert after[drawing["b2"]] == before[drawing["b2"]]


def test_a_cleared_layer_loses_all_but_what_is_kept(
    tmp_path: Path, drawing: NetworkDrawing
) -> None:
    keep = [drawing[k] for k in ("duct", "b1", "spare")]
    wanted = model(kind="certificate", clearLayers=NETWORK, keep=keep, remove=[drawing["frame"]])
    doc, output = written(tmp_path, drawing, wanted)
    left = {str(e.dxf.handle): e for e in found(doc)}
    assert output.warnings == ()
    assert {h for h, e in left.items() if e.dxf.layer in NETWORK} == set(keep)
    assert drawing["frame"] not in left
    assert len([e for e in left.values() if e.dxf.layer == "ROADS"]) == 4
    assert [a.dxf.text for a in left[drawing["b1"]].attribs] == ["1"]


# ---------- lines ----------


def test_a_line_takes_the_look_of_the_one_it_is_like(
    tmp_path: Path, drawing: NetworkDrawing
) -> None:
    points = [at(0, 5), at(50, 5), at(70, 9)]
    wanted = model(lines=[line(like=drawing["s1"], layer="SINGLE", points=points)])
    doc, _ = written(tmp_path, drawing, wanted)
    [new] = new_entities(drawing, doc)
    source = doc.entitydb[drawing["s1"]]
    assert (new.dxftype(), new.dxf.layer, new.dxf.color) == ("LWPOLYLINE", "SINGLE", 256)
    assert new.dxf.const_width == pytest.approx(source.dxf.const_width)
    assert not new.dxf.hasattr("transparency")
    for got, expected in zip(new.get_points("xy"), points, strict=True):
        assert near(drawing, got, expected)


@pytest.mark.parametrize("look", ["plan", "cancelled", "removed"])
def test_the_old_place_of_a_line_is_dashed_and_transparent(
    tmp_path: Path, drawing: NetworkDrawing, look: str
) -> None:
    layer = f"ASBUILT_{look.upper()}"
    wanted = model(lines=[line(like=drawing["s1"], layer=layer, look=look)])
    doc, _ = written(tmp_path, drawing, wanted)
    [new] = new_entities(drawing, doc)
    assert new.dxf.layer == layer
    assert new.dxf.color == 5  # of layer SINGLE, not of the new layer
    assert faint(new)
    pattern = doc.linetypes.get(new.dxf.linetype).simplified_line_pattern()
    dash = pattern[0] * new.dxf.ltscale * doc.header["$LTSCALE"]
    assert dash == pytest.approx(1.2 * TEXT_M * unit(drawing), rel=0.05)


def test_dashes_do_not_depend_on_the_line_type_scale_of_the_file(
    tmp_path: Path, plain: NetworkDrawing
) -> None:
    plain.doc.header["$LTSCALE"] = 50.0
    doc, _ = written(tmp_path, plain, model(lines=[line(look="plan", layer="ASBUILT_PLAN")]))
    [new] = new_entities(plain, doc)
    pattern = doc.linetypes.get(new.dxf.linetype).simplified_line_pattern()
    assert pattern[0] * 50.0 == pytest.approx(1.2, rel=0.01)


# ---------- symbols ----------


def test_a_symbol_is_copied_to_its_new_place_as_it_is_turned(
    tmp_path: Path, drawing: NetworkDrawing
) -> None:
    source = {"handles": [drawing["b1"], drawing["frame"]], "at": at(40, 30)}
    doc, output = written(tmp_path, drawing, model(symbols=[symbol(copyOf=source)]))
    assert output.warnings == ()
    insert, frame = sorted(new_entities(drawing, doc), key=lambda e: str(e.dxftype()))
    old = doc.entitydb[drawing["b1"]]
    assert insert.dxftype() == "INSERT" and near(drawing, insert.dxf.insert, at(60, 40))
    for key in ("name", "layer", "rotation", "xscale", "yscale"):
        assert insert.dxf.get(key) == old.dxf.get(key)
    [number] = insert.attribs
    assert number.dxf.text == "1" and near(drawing, number.dxf.insert, at(61, 41))
    assert frame.dxf.layer == "FRAMES"  # another layer than the symbol's: it keeps it
    assert near(drawing, frame.get_points("xy")[0], at(60, 44))


def test_a_faint_symbol_is_transparent_down_to_its_nested_blocks(
    tmp_path: Path, drawing: NetworkDrawing
) -> None:
    copied = symbol(
        layer="ASBUILT_CANCELLED", look="cancelled",
        copyOf={"handles": [drawing["b2"]], "at": at(200, 14)},
    )  # fmt: skip
    doc, _ = written(tmp_path, drawing, model(faint=[drawing["b1"]], symbols=[copied]))
    [new] = new_entities(drawing, doc)
    inserts = [doc.entitydb[drawing["b1"]], new]
    for insert in inserts:
        assert faint(insert) and all(faint(a) for a in insert.attribs)
        parts = [e for e in doc.blocks.get(insert.dxf.name) if e.dxftype() != "ATTDEF"]
        assert len(parts) == 3 and all(faint(e) for e in parts)
        [nested] = [e for e in parts if e.dxftype() == "INSERT"]
        assert all(faint(e) for e in doc.blocks.get(nested.dxf.name))
    # Its colours are those of its own layer; the part on layer 0 took the colour of BOX.
    assert new.dxf.layer == "ASBUILT_CANCELLED"
    [part] = [e for e in doc.blocks.get(new.dxf.name) if e.dxftype() == "LINE"]
    assert (part.dxf.layer, part.dxf.color) == ("0", 7)
    # The block of the drawing is as it was, for the other symbols.
    assert doc.entitydb[drawing["b2"]].dxf.name == "BOXSYM"
    for name in ("BOXSYM", "DOT"):
        assert not any(e.dxf.hasattr("transparency") for e in doc.blocks.get(name))


@pytest.mark.parametrize("kind", ["box", "cabinet", "hhi", "joint", "mh", "ring"])
def test_a_symbol_without_one_to_copy_is_the_small_one(
    tmp_path: Path, drawing: NetworkDrawing, kind: str
) -> None:
    doc, _ = written(tmp_path, drawing, model(symbols=[symbol(type=kind)]))
    [new] = new_entities(drawing, doc)
    assert new.dxf.name == f"FTTH_{kind.upper()}" and near(drawing, new.dxf.insert, at(60, 40))
    assert doc.blocks.get(new.dxf.name).__len__() > 0


# ---------- marks ----------


def test_marks_have_the_size_of_the_drawings_own_writing(
    tmp_path: Path, drawing: NetworkDrawing
) -> None:
    height = TEXT_M  # metres
    wanted = model(
        marks=[
            mark(kind="cancelled", at=at(10, 0), layer="A"),
            mark(kind="ring", at=at(20, 0), layer="B", angleRad=math.pi / 2),
            mark(kind="connector", at=at(30, 0), layer="C", like=drawing["duct"]),
            mark(kind="dug_end", at=at(50, 0), layer="D"),
            mark(kind="removed", at=at(60, 0), layer="E", look="removed"),
            mark(kind="connector", at=at(70, 0), layer="F", look="faint"),
        ],
        texts=[text(replaces=[drawing["duct-type"]])],
    )
    doc, _ = written(tmp_path, drawing, wanted)
    by_layer: dict[str, list[Any]] = {}
    for entity in new_entities(drawing, doc):
        by_layer.setdefault(entity.dxf.layer, []).append(entity)
    cross = by_layer["A"]
    assert len(cross) == 2 and not any(e.dxf.hasattr("transparency") for e in cross)
    ends = [metres(drawing, p) for e in cross for p in e.get_points("xy")]
    assert all(
        math.dist(p, at(10, 0)) == pytest.approx(CROSS_HALF * height, abs=0.01) for p in ends
    )
    # The bar lies across the single: along x for a single that comes up the page.
    [bar] = by_layer["B"]
    a, b = (metres(drawing, p) for p in bar.get_points("xy"))
    assert abs(a[1] - b[1]) < 0.01 and abs(a[0] - b[0]) == pytest.approx(2.0, abs=0.01)
    [dot] = by_layer["C"]
    # Two half circles as wide as they are across: a full disc.
    assert dot.closed and near(drawing, dot.vertices_in_wcs().__next__(), at(30 - 0.225, 0)) == (
        drawing.placement is None
    )
    assert dot.dxf.const_width == pytest.approx(DOT_RADIUS * height * unit(drawing))
    assert dot.dxf.color == 1  # its layer C is new and white; the route it is on is red
    assert len(by_layer["D"]) == 1 and len(by_layer["E"]) == 2
    assert all(not e.dxf.hasattr("transparency") for e in by_layer["E"])
    assert faint(by_layer["F"][0])


# ---------- counts and texts ----------


def test_only_the_count_of_a_spare_text_changes(tmp_path: Path, drawing: NetworkDrawing) -> None:
    drawing.doc.entitydb[drawing["b1-num"]].dxf.text = "SP2(7/3.5)"
    counts = [
        {"handle": drawing["spare"], "was": 5, "now": 4},
        {"handle": drawing["spare-m"], "was": 3, "now": 1},
        {"handle": drawing["b1-num"], "was": 2, "now": 0},
        {"handle": drawing["b1-type"], "was": 4, "now": 0},
        {"handle": drawing["duct"], "was": 1, "now": 0},
        {"handle": "FFFFF", "was": 1, "now": 0},
    ]
    doc, output = written(tmp_path, drawing, model(counts=counts))
    assert named(doc, drawing["spare"]).dxf.text == "SP4(7/3.5)"
    assert named(doc, drawing["spare-m"]).text == "{\\fTimes New Roman|b0;SP1(7/3.5)}"
    assert named(doc, drawing["b1-num"]).dxf.text == "SP0(7/3.5)"
    assert named(doc, drawing["b1-type"]).dxf.text == "F4C"
    assert output.warnings == (
        {"code": "COUNT_NOT_FOUND", "count": 1, "handles": [drawing["b1-type"]]},
        {"code": "HANDLE_NOT_FOUND", "count": 1, "handles": ["FFFFF"]},
        {"code": "NOT_A_TEXT", "count": 1, "handles": [drawing["duct"]]},
    )


def test_as_many_lines_as_texts_take_their_places(tmp_path: Path, drawing: NetworkDrawing) -> None:
    replaced = [drawing["duct-type"], drawing["duct-length"]]
    wanted = model(texts=[text(lines=["7 Way * 0.35*0.70", "198m"], replaces=replaced)])
    before = [drawing.doc.entitydb[h].copy() for h in replaced]
    doc, _ = written(tmp_path, drawing, wanted)
    new = new_entities(drawing, doc)
    assert [t.dxf.text for t in new] == ["7 Way * 0.35*0.70", "198m"]
    assert not any(h in doc.entitydb for h in replaced)
    for got, old in zip(new, before, strict=True):
        assert Vec3(got.dxf.align_point).isclose(old.dxf.align_point, abs_tol=1e-3)
        for key in ("layer", "style", "height", "halign"):
            assert got.dxf.get(key) == old.dxf.get(key)
        assert got.dxf.rotation == pytest.approx(old.dxf.rotation)


def test_more_lines_than_texts_go_on_below(tmp_path: Path, drawing: NetworkDrawing) -> None:
    replaced = [drawing["duct-type"], drawing["duct-length"]]
    lines = ["7 Way", "As Built 198m", "As Plan 200m"]
    doc, _ = written(tmp_path, drawing, model(texts=[text(lines=lines, replaces=replaced)]))
    places = [metres(drawing, t.dxf.align_point) for t in new_entities(drawing, doc)]
    expected = [at(100, 0.6), at(100, -1.4), at(100, -3.4)]  # 2 m apart as the design's two
    for got, wanted in zip(places, expected, strict=True):
        assert math.dist(got, wanted) < 0.01


def test_a_text_on_a_route_is_written_over_it_and_never_upside_down(
    tmp_path: Path, drawing: NetworkDrawing
) -> None:
    along = text(lines=["ONE", "TWO"], like=drawing["duct-type"], angleRad=math.pi)
    doc, _ = written(tmp_path, drawing, model(texts=[along]))
    one, two = new_entities(drawing, doc)
    turn = doc.entitydb[drawing["duct-type"]].dxf.rotation
    assert one.dxf.rotation == pytest.approx(turn) and one.dxf.style == "PLAIN"
    assert near(drawing, two.dxf.align_point, at(50, ROUTE_TEXT_GAP * TEXT_M))
    assert metres(drawing, one.dxf.align_point)[1] > metres(drawing, two.dxf.align_point)[1]


def test_a_text_beside_a_moved_symbol_is_right_of_its_new_place(
    tmp_path: Path, plain: NetworkDrawing
) -> None:
    moved = element()
    source = {"handles": [plain["b1"]], "at": at(40, 30)}
    wanted = model(
        symbols=[
            symbol(elementId=moved, copyOf=source, at=at(40, 30), look="plan", layer="PLAN"),
            symbol(elementId=moved, copyOf=source),
        ],
        texts=[text(elementId=moved, like=plain["b1-type"], at=at(60, 40), beside=True)],
    )
    doc, _ = written(tmp_path, plain, wanted)
    [new] = [e for e in new_entities(plain, doc) if e.dxftype() == "TEXT"]
    x, y = metres(plain, new.dxf.insert)
    # Half of the symbol (1.6 m wide, and its number beside it) and a gap: close to the new
    # place, not as far as the two places are from each other.
    assert at(60, 0)[0] + 0.8 + BESIDE_GAP * TEXT_M - 0.01 <= x < at(63, 0)[0]
    assert y == pytest.approx(at(0, 39.5)[1], abs=0.01)


def test_new_words_cannot_carry_codes(tmp_path: Path, plain: NetworkDrawing) -> None:
    words = "A%%u{\\H9x;B}\n\x07C\\P^J"
    texts = [
        text(lines=[words], replaces=[plain["spare-m"]]),
        text(lines=[words], replaces=[plain["spare"]]),
        text(lines=[words], at=at(20, 0)),
    ]
    doc, output = written(tmp_path, plain, model(texts=texts))
    assert output.warnings == ()
    [mtext] = [e for e in new_entities(plain, doc) if e.dxftype() == "MTEXT"]
    # The font it began with goes on; the words are only words, on one line.
    assert mtext.text.startswith("\\fTimes New Roman|b0;")
    shown = mtext.plain_text(split=True)
    assert len(shown) == 1 and "{\\H9x;B}" in shown[0]
    for entity in new_entities(plain, doc):
        if entity.dxftype() == "TEXT":
            assert "\n" not in entity.dxf.text and "\x07" not in entity.dxf.text
            assert "{\\H9x;B}" in entity.plain_text() and "%%u" in entity.plain_text()


# ---------- what is not as expected ----------


def test_a_handle_that_is_not_in_the_file_is_one_warning(
    tmp_path: Path, plain: NetworkDrawing
) -> None:
    wanted = model(
        keep=["AAAA1"], remove=["AAAA2"], faint=["AAAA3"],
        lines=[line(like="AAAA1")],
        symbols=[symbol(copyOf={"handles": ["AAAA4"], "at": at(0, 0)})],
        marks=[mark(like="AAAA1")],
        texts=[text(like="AAAA5", replaces=["AAAA2"])],
    )  # fmt: skip
    doc, output = written(tmp_path, plain, wanted)
    missing = [f"AAAA{n}" for n in range(1, 6)]
    [warning] = output.warnings
    assert (warning["code"], warning["count"]) == ("HANDLE_NOT_FOUND", 5)
    assert sorted(warning["handles"]) == missing  # type: ignore[call-overload]
    kinds = sorted(e.dxftype() for e in new_entities(plain, doc))
    assert kinds == ["INSERT", "LWPOLYLINE", "LWPOLYLINE", "TEXT"]


def test_a_layer_name_autocad_refuses_is_replaced(tmp_path: Path, plain: NetworkDrawing) -> None:
    wanted = model(lines=[line(layer="A<B"), line(layer="A<B"), line(layer="")])
    doc, output = written(tmp_path, plain, wanted)
    layers = [e.dxf.layer for e in new_entities(plain, doc)]
    assert layers == ["INVALID_LAYER_1", "INVALID_LAYER_1", "INVALID_LAYER_2"]
    assert output.warnings == ({"code": "INVALID_LAYER_NAME", "count": 2},)


def test_the_stats_are_those_of_the_model(tmp_path: Path, plain: NetworkDrawing) -> None:
    _, output = written(tmp_path, plain, model())
    assert output.stats.to_json() == {"designFeatures": 3, "editedFeatures": 1, "addedFeatures": 0}


@pytest.mark.parametrize(
    "wanted",
    [
        model(format=2),
        model(symbols=[symbol(type="route")]),
        model(crsEpsg=32635),
    ],
)
def test_a_model_that_cannot_be_drawn_fails(
    tmp_path: Path, plain: NetworkDrawing, wanted: object
) -> None:
    source = plain.save(tmp_path / "in.dxf")
    with pytest.raises(ExportFailure) as failure:
        EzdxfModelWriter().write_to(source, tmp_path / "out.dxf", inputs_of(plain, wanted))
    assert failure.value.code == "MODEL_INVALID"
    assert not (tmp_path / "out.dxf").exists()


def test_a_file_that_is_no_dxf_fails(tmp_path: Path, plain: NetworkDrawing) -> None:
    source = tmp_path / "in.dxf"
    source.write_bytes(b"\x00\x01 not a drawing")
    with pytest.raises(ExportFailure) as failure:
        EzdxfModelWriter().write_to(source, tmp_path / "out.dxf", inputs_of(plain, model()))
    assert failure.value.code == "READ_FAILED"
