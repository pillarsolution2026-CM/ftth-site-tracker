"""Frames, leaders and circles share the fate of what they are drawn around (ADR-097), on a
synthetic drawing: as drawn, and turned, scaled and in millimetres."""

from __future__ import annotations

import math
import uuid
from pathlib import Path
from typing import Any

import pytest
from ezdxf.document import Drawing
from ezdxf.enums import TextEntityAlignment

from cad_worker.domain.export_model import FAINT_TRANSPARENCY
from tests.support.network_drawing import (
    NETWORK,
    TEXT_M,
    TURNED,
    NetworkDrawing,
    at,
    content,
    element,
    found,
    model,
    named,
    network_drawing,
    read_clean,
    written,
)

CLEARED = [*NETWORK, "CAB", "CAB INFO", "ZONES"]
CELLS = ((-2.5, -2.5), (2.5, -2.5), (2.5, 2.5), (-2.5, 2.5))
Point = tuple[float, float]


class Surrounded:
    """The network drawing with a frame round the two texts of each box, a leader to its symbol,
    and a cabinet whose name stands in a circle of two half circles and a line."""

    def __init__(self, metres_per_unit: float, placement: object) -> None:
        self.base: NetworkDrawing = network_drawing(metres_per_unit, placement)
        self.unit = 1.0 / self.base.placer.unit_m
        zero, one = self.at(0, 0), self.at(1, 0)
        self.turn = math.degrees(math.atan2(one[1] - zero[1], one[0] - zero[0]))
        doc = self.base.doc
        for layer in ("AROUND", "CAB", "CAB INFO", "ZONES"):
            doc.layers.add(layer, color=2)
        cells = doc.blocks.new("CELLS", base_point=(1, 1))  # not drawn about its base point
        for a, b in zip(CELLS, (*CELLS[1:], CELLS[0]), strict=True):
            cells.add_line((a[0] + 1, a[1] + 1), (b[0] + 1, b[1] + 1), dxfattribs={"layer": "0"})
        cells.add_line((-1.5, 1.5), (3.5, 1.5), dxfattribs={"layer": "AROUND"})
        arrow = doc.blocks.new("ARROW")
        arrow.add_line((-3, 2), (-9, 2), dxfattribs={"layer": "AROUND"})
        arrow.add_line((-3, 2), (-0.8, 0.8), dxfattribs={"layer": "AROUND"})
        arrow.add_solid([(-0.8, 0.8), (-1.2, 1.3), (-1.4, 0.9)], dxfattribs={"layer": "AROUND"})
        for box, (x, y) in {"b1": (40, 30), "b2": (200, 14)}.items():
            self.insert(f"{box}-frame", "CELLS", x + 4, y + 0.8)
            self.insert(f"{box}-leader", "ARROW", x, y)
        doc.blocks.new("CABSYM").add_circle((0, 0), 1.5, dxfattribs={"layer": "0"})
        self.insert("cab", "CABSYM", -10, 0, layer="CAB")
        self.text("cab-name", "C1", -10, -6 + 0.6, layer="CAB INFO")
        self.text("cab-size", "24", -10, -6 - 1.6, layer="CAB INFO")
        self.line("cab-top", (-7.4, -6), (-12.6, -6), layer="CAB INFO", bulge=1.0)
        self.line("cab-foot", (-12.6, -6), (-7.4, -6), layer="CAB INFO", bulge=1.0)
        self.line("cab-middle", (-12.55, -6), (-7.45, -6), layer="CAB INFO")

    def __getitem__(self, name: str) -> str:
        return self.base[name]

    def at(self, x: float, y: float) -> Point:
        return self.base.placer.to_drawing(at(x, y))

    def _name(self, name: str, entity: Any) -> None:
        self.base.names[name] = str(entity.dxf.handle)

    def insert(self, name: str, block: str, x: float, y: float, layer: str = "AROUND") -> None:
        look = {"layer": layer, "rotation": self.turn}
        scale = {key: self.unit for key in ("xscale", "yscale", "zscale")}
        msp = self.base.doc.modelspace()
        self._name(name, msp.add_blockref(block, self.at(x, y), dxfattribs={**look, **scale}))

    def line(
        self, name: str, *points: Point, layer: str = "AROUND", bulge: float = 0.0,
        close: bool = False,
    ) -> None:  # fmt: skip
        path = [(*self.at(*p), bulge) for p in points]
        msp = self.base.doc.modelspace()
        line = msp.add_lwpolyline(path, format="xyb", close=close, dxfattribs={"layer": layer})
        self._name(name, line)

    def text(self, name: str, words: str, x: float, y: float, layer: str = "LABELS") -> None:
        attribs = {"layer": layer, "rotation": self.turn}
        text = self.base.doc.modelspace().add_text(
            words, height=TEXT_M * self.unit, dxfattribs=attribs
        )
        text.set_placement(self.at(x, y), align=TextEntityAlignment.CENTER)
        self._name(name, text)

    def write(
        self, tmp_path: Path, corrections: object = (), **parts: object
    ) -> tuple[Drawing, dict[str, str]]:
        """The written file, and what became of every named entity."""
        before = content(read_clean(self.base.save(tmp_path / "before.dxf").read_bytes()))
        doc, output = written(tmp_path, self.base, model(**parts), corrections)
        assert output.warnings == ()
        after = content(doc)
        fates: dict[str, str] = {}
        for name, handle in self.base.names.items():
            if handle not in after:
                fates[name] = "gone"
            elif after[handle] == before[handle]:
                fates[name] = "as it was"
            else:
                look = named(doc, handle).transparency
                faint = look == pytest.approx(FAINT_TRANSPARENCY, abs=0.01)
                fates[name] = "faint" if faint else "changed"
        return doc, fates


@pytest.fixture(
    params=[
        pytest.param((1.0, None), id="metres"),
        pytest.param((0.001, TURNED), id="turned-scaled-mm"),
    ]
)
def drawing(request: pytest.FixtureRequest) -> Surrounded:
    return Surrounded(*request.param)


@pytest.fixture
def plain() -> Surrounded:
    return Surrounded(1.0, None)


def of(drawing: Surrounded, *names: str) -> list[str]:
    return [drawing[name] for name in names]


def certificate(drawing: Surrounded, keep: list[str], remove: list[str]) -> dict[str, Any]:
    return {
        "kind": "certificate", "clearLayers": CLEARED,
        "keep": of(drawing, *keep), "remove": of(drawing, *remove),
    }  # fmt: skip


B1, B2 = ["b1", "b1-type", "b1-length"], ["b2", "b2-type", "b2-length"]
CAB = ["cab", "cab-name", "cab-size"]


def symbol(drawing: Surrounded, look: str, x: float, y: float) -> dict[str, Any]:
    """Box b1, copied to (x, y)."""
    layer = "BOX" if look == "strong" else f"ASBUILT_{look.upper()}"
    return {
        "elementId": element(), "type": "box", "layer": layer, "look": look, "at": at(x, y),
        "copyOf": {"handles": [drawing["b1"]], "at": at(40, 30)},
    }  # fmt: skip


def words(replaces: list[str], *lines: str) -> dict[str, Any]:
    return {
        "elementId": element(), "lines": list(lines), "replaces": replaces, "like": None,
        "layer": "LABELS", "at": at(40, 30), "angleRad": 0, "beside": True, "look": "strong",
    }  # fmt: skip


# ---------- a certificate ----------


def test_the_frames_and_leaders_of_the_other_boxes_go(tmp_path: Path, drawing: Surrounded) -> None:
    _, fates = drawing.write(tmp_path, **certificate(drawing, [*B1, *CAB], B2))
    assert (fates["b2-frame"], fates["b2-leader"]) == ("gone", "gone")
    assert (fates["b1-frame"], fates["b1-leader"]) == ("as it was", "as it was")
    # On the cleared layer of the cabinets: its circle and the line in it.
    assert {fates[f"cab-{part}"] for part in ("top", "foot", "middle")} == {"as it was"}


def test_the_circle_of_another_cabinet_goes_with_its_layer(
    tmp_path: Path, drawing: Surrounded
) -> None:
    _, fates = drawing.write(tmp_path, **certificate(drawing, B1, [*B2, *CAB]))
    assert {fates[f"cab-{part}"] for part in ("top", "foot", "middle")} == {"gone"}


def test_the_frame_round_a_text_written_again_stays(tmp_path: Path, drawing: Surrounded) -> None:
    parts = certificate(drawing, ["b1"], [*B1[1:], *B2])
    texts = [words(of(drawing, "b1-type", "b1-length"), "ABF 4 Core *495")]
    _, fates = drawing.write(tmp_path, **parts, texts=texts)
    assert (fates["b1-type"], fates["b1-frame"], fates["b1-leader"]) == (
        "gone", "as it was", "as it was",
    )  # fmt: skip


def test_the_civil_part_leaves_the_frame_and_makes_the_leader_of_a_faint_box_faint(
    tmp_path: Path, drawing: Surrounded
) -> None:
    doc, fates = drawing.write(
        tmp_path, **certificate(drawing, B1, B2), faint=[drawing["b1"]]
    )  # fmt: skip
    assert (fates["b1-frame"], fates["b1-leader"]) == ("as it was", "faint")
    leader = named(doc, drawing["b1-leader"])
    assert leader.dxf.name != "ARROW"  # its own transparent copy
    assert not any(e.dxf.hasattr("transparency") for e in doc.blocks.get("ARROW"))


def test_a_frame_round_texts_of_two_boxes_stays_while_one_does(
    tmp_path: Path, drawing: Surrounded
) -> None:
    drawing.text("kept-text", "K", 101, 60)
    drawing.text("gone-text", "G", 103, 60)
    drawing.line("shared", (99, 58), (105, 58), (105, 62), (99, 62), close=True)
    parts = certificate(drawing, [*B1, "kept-text"], [*B2, "gone-text"])
    _, fates = drawing.write(tmp_path, **parts)
    assert fates["shared"] == "as it was"


def test_a_frame_of_a_text_the_reading_linked_to_nothing_is_not_left_empty(
    tmp_path: Path, drawing: Surrounded
) -> None:
    drawing.text("unlinked", "U", 102, 60)
    drawing.line("its-frame", (99, 58), (105, 58), (105, 62), (99, 62), close=True)
    _, fates = drawing.write(tmp_path, **certificate(drawing, B1, B2))
    assert (fates["unlinked"], fates["its-frame"]) == ("gone", "gone")


def test_a_sheet_border_and_what_is_round_nothing_stay(tmp_path: Path, drawing: Surrounded) -> None:
    drawing.line("border", (-30, -30), (260, -30), (260, 90), (-30, 90), close=True)
    drawing.line("lone", (99, 58), (105, 58), (105, 62), (99, 62), close=True)
    drawing.line("far-leader", (196, 20), (192, 24), (186, 24))
    _, fates = drawing.write(tmp_path, **certificate(drawing, [], [*B1, *B2, *CAB]))
    assert {fates[n] for n in ("border", "lone", "far-leader")} == {"as it was"}
    assert {fates[n] for n in ("b1-frame", "b1-leader", "b2-frame")} == {"gone"}


def test_a_background_layer_and_one_without_a_rule_are_never_touched(
    tmp_path: Path, drawing: Surrounded
) -> None:
    corners = ((201.5, 12.3), (206.5, 12.3), (206.5, 17.3), (201.5, 17.3))
    drawing.line("house", *corners, layer="ROADS", close=True)
    drawing.line("unmapped", *corners, layer="FRAMES", close=True)
    _, fates = drawing.write(tmp_path, **certificate(drawing, B1, B2))
    assert (fates["house"], fates["unmapped"]) == ("as it was", "as it was")


def test_connector_marks_and_zones_are_cleared_whatever_they_touch(
    tmp_path: Path, drawing: Surrounded
) -> None:
    drawing.insert("mark", "DOT", 40, 30, layer="CONN")
    drawing.line("zone", (35, 25), (50, 25), (50, 38), (35, 38), layer="ZONES", close=True)
    _, fates = drawing.write(tmp_path, **certificate(drawing, B1, B2))
    assert (fates["mark"], fates["zone"]) == ("gone", "gone")


def test_a_leader_entity_and_a_text_in_a_frame_that_goes(tmp_path: Path, plain: Surrounded) -> None:
    msp = plain.base.doc.modelspace()
    points = [plain.at(200.8, 14.8), plain.at(204, 20), plain.at(208, 20)]
    leader = msp.add_leader(points, dxfattribs={"layer": "AROUND"})
    plain.base.names["leader"] = str(leader.dxf.handle)
    plain.text("note", "N", 205.5, 14, layer="AROUND")
    _, fates = plain.write(tmp_path, **certificate(plain, B1, B2))
    assert (fates["leader"], fates["note"]) == ("gone", "gone")


# ---------- the whole As-Built drawing ----------


def test_the_frame_and_leader_of_a_cancelled_box_are_faint_with_it(
    tmp_path: Path, drawing: Surrounded
) -> None:
    _, fates = drawing.write(tmp_path, faint=of(drawing, *B1))
    assert {fates[n] for n in (*B1, "b1-frame", "b1-leader")} == {"faint"}
    # What is executed as designed is not named at all: nothing round it changes.
    assert {fates[n] for n in (*B2, "b2-frame", "b2-leader", "cab-top")} == {"as it was"}


def test_a_moved_box_leaves_no_frame_and_a_faint_leader(
    tmp_path: Path, drawing: Surrounded
) -> None:
    symbols = [symbol(drawing, "plan", 40, 30), symbol(drawing, "strong", 60, 40)]
    _, fates = drawing.write(tmp_path, remove=of(drawing, *B1), symbols=symbols)
    assert (fates["b1-frame"], fates["b1-leader"]) == ("gone", "faint")


def test_a_box_moved_in_a_certificate_leaves_nothing(tmp_path: Path, drawing: Surrounded) -> None:
    parts = certificate(drawing, [], [*B1, *B2])
    _, fates = drawing.write(tmp_path, **parts, symbols=[symbol(drawing, "strong", 60, 40)])
    assert (fates["b1-frame"], fates["b1-leader"]) == ("gone", "gone")


def test_a_frame_of_a_faint_and_an_executed_text_stays(tmp_path: Path, drawing: Surrounded) -> None:
    """The executed one is not named by the model: it is on a layer of the network, it stays."""
    _, fates = drawing.write(tmp_path, faint=of(drawing, "b1-length"))
    assert (fates["b1-length"], fates["b1-frame"]) == ("faint", "as it was")


# ---------- layers of the corrections ----------


def test_a_layer_added_like_an_ignored_one_is_ignored_too(
    tmp_path: Path, plain: Surrounded
) -> None:
    corrections = [
        {"id": str(uuid.uuid4()), "correction": body}
        for body in (
            {"kind": "add_layer", "layer": "AROUND B", "like": "AROUND"},
            {"kind": "move_layer", "handle": plain["b2-frame"], "toLayer": "AROUND B"},
            {"kind": "rename_layer", "from": "AROUND", "to": "AROUND C"},
        )
    ]
    doc, fates = plain.write(tmp_path, corrections, **certificate(plain, B1, B2))
    assert (fates["b2-frame"], fates["b2-leader"]) == ("gone", "gone")
    assert {e.dxf.handle for e in found(doc, '*[layer=="AROUND C"]')} == {
        plain["b1-frame"], plain["b1-leader"],
    }  # fmt: skip
