"""A small synthetic network drawing for the As-Built export (ADR-097): neutral names, places given
in project metres and drawn through a placement, so the same drawing exists turned, scaled and in
millimetres. `names` maps a short name to the handle in the file."""

from __future__ import annotations

import io
import math
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from ezdxf import recover
from ezdxf.document import Drawing
from ezdxf.enums import TextEntityAlignment
from ezdxf.filemanagement import new as new_dxf
from ezdxf.lldxf.tagwriter import TagCollector

from cad_worker.adapters.export_process import EzdxfModelWriter
from cad_worker.application.ports import ModelExportInputs, ModelExportOutput
from cad_worker.domain.placement import Placer, make_placer, parse_placement

EPSG = 32636
X0, Y0 = 325_000.0, 3_340_000.0
TEXT_M = 1.0  # text height, metres
RULES: list[dict[str, object]] = [
    {"source": "layer", "layer": "DUCT", "target": "route", "ways": 7},
    {"source": "layer", "layer": "SINGLE", "target": "route", "ways": 1},
    {"source": "layer", "layer": "BOX", "target": "box"},
    {"source": "layer", "layer": "LABELS", "target": "label"},
    {"source": "layer", "layer": "CONN", "target": "connector_mark"},
    {"source": "layer", "layer": "ROADS", "target": "background"},
    # Frames and leaders the reading has no use for; the cabinets and what is written of them.
    {"source": "layer", "layer": "AROUND", "target": "ignore"},
    {"source": "layer", "layer": "CAB", "target": "cabinet", "role": "sub"},
    {"source": "layer", "layer": "CAB INFO", "target": "label"},
    {"source": "layer", "layer": "ZONES", "target": "zone"},
]
NETWORK = ["DUCT", "SINGLE", "BOX", "LABELS", "CONN"]
# Turned 30 degrees and drawn 2 % too big about a pivot, in millimetres.
TURNED = {
    "sourceCrs": "project",
    "points": [],
    "adjust": {"dx": 12.0, "dy": -7.0, "rotationDeg": 30.0, "scale": 1.02,
               "pivot": {"x": X0, "y": Y0}},
}  # fmt: skip


def at(x: float, y: float) -> tuple[float, float]:
    return (X0 + x, Y0 + y)


@dataclass
class NetworkDrawing:
    doc: Drawing
    placer: Placer
    metres_per_unit: float
    placement: object
    names: dict[str, str] = field(default_factory=dict)

    def __getitem__(self, name: str) -> str:
        return self.names[name]

    def save(self, path: Path) -> Path:
        self.doc.saveas(path)
        return path


def network_drawing(metres_per_unit: float = 1.0, placement: object = None) -> NetworkDrawing:
    doc = new_dxf("R2018", setup=False)
    doc.header["$INSUNITS"] = 6
    placer = make_placer(parse_placement(placement), EPSG, metres_per_unit)
    out = NetworkDrawing(doc, placer, metres_per_unit, placement)
    unit = 1.0 / placer.unit_m
    here = at(0, 0)
    ahead = placer.to_drawing((here[0] + 1, here[1]))
    start = placer.to_drawing(here)
    turn = math.degrees(math.atan2(ahead[1] - start[1], ahead[0] - start[0]))
    msp = doc.modelspace()

    def name(key: str, entity: Any) -> Any:
        out.names[key] = entity.dxf.handle
        return entity

    def d(x: float, y: float) -> tuple[float, float]:
        return placer.to_drawing(at(x, y))

    for layer, color in (
        *(("ROADS", 1), ("DUCT", 1), ("SINGLE", 5), ("BOX", 7)),
        *(("LABELS", 3), ("CONN", 1), ("FRAMES", 6)),
    ):
        doc.layers.add(layer, color=color)
    doc.layers.get("ROADS").transparency = 0.7
    doc.layers.get("DUCT").dxf.lineweight = 35
    doc.styles.add("PLAIN", font="times.ttf")

    dot = doc.blocks.new("DOT")
    hatch = dot.add_hatch(color=1, dxfattribs={"layer": "0"})
    hatch.paths.add_edge_path().add_arc((0, 0), 0.2)
    box = doc.blocks.new("BOXSYM")
    half = [(-0.8, -0.8), (0.8, -0.8), (0.8, 0.8), (-0.8, 0.8)]
    box.add_lwpolyline(half, close=True, dxfattribs={"layer": "BOX", "color": 1})
    box.add_line((-0.8, -0.8), (0.8, 0.8), dxfattribs={"layer": "0"})
    box.add_blockref("DOT", (0, 0), dxfattribs={"layer": "0"})
    box.add_attdef("NUM", (1, 1), dxfattribs={"layer": "LABELS", "height": 0.5})

    msp.add_lwpolyline([d(-50, 20), d(250, 20)], dxfattribs={"layer": "ROADS"})
    msp.add_lwpolyline([d(-50, 28), d(100, 28), d(250, 40)], dxfattribs={"layer": "ROADS"})
    msp.add_circle(d(30, 60), 5 * unit, dxfattribs={"layer": "ROADS"})
    msp.add_text("ROAD 1", height=2 * unit, dxfattribs={"layer": "ROADS", "insert": d(0, 23)})
    frame = [d(40, 34), d(44, 34), d(44, 38), d(40, 38)]
    name("frame", msp.add_lwpolyline(frame, close=True, dxfattribs={"layer": "FRAMES"}))

    def line(key: str, layer: str, *points: tuple[float, float]) -> None:
        attribs = {"layer": layer, "const_width": 0.1 * unit}
        name(key, msp.add_lwpolyline([d(*p) for p in points], dxfattribs=attribs))

    def text(key: str, layer: str, words: str, x: float, y: float) -> None:
        attribs = {"layer": layer, "style": "PLAIN", "rotation": turn}
        entity = msp.add_text(words, height=TEXT_M * unit, dxfattribs=attribs)
        entity.set_placement(d(x, y), align=TextEntityAlignment.CENTER)
        name(key, entity)

    line("duct", "DUCT", (0, 0), (100, 0), (200, 0))
    line("s1", "SINGLE", (40, 0), (40, 28))
    line("s2", "SINGLE", (200, 0), (200, 12))
    text("duct-type", "LABELS", "7way 7/3.5", 100, 0.6)
    text("duct-length", "LABELS", "200.0M", 100, -1.4)
    text("spare", "LABELS", "SP5(7/3.5)", 205, 3)
    for key, x, y, number in (("b1", 40.0, 30.0, "1"), ("b2", 200.0, 14.0, "2")):
        size = {"xscale": unit, "yscale": unit, "zscale": unit, "rotation": turn, "layer": "BOX"}
        insert = name(key, msp.add_blockref("BOXSYM", d(x, y), dxfattribs=size))
        number_text = insert.add_attrib("NUM", number, d(x + 1, y + 1))
        number_text.dxf.height, number_text.dxf.layer = 0.5 * unit, "LABELS"
        name(f"{key}-num", number_text)
        text(f"{key}-type", "LABELS", "F4C", x + 4, y + 2)
        text(f"{key}-length", "LABELS", "495M", x + 4, y - 1)
        name(f"c{key[1]}", msp.add_blockref("DOT", d(x, 0), dxfattribs={"layer": "CONN"}))
    mtext = msp.add_mtext(
        "{\\fTimes New Roman|b0;SP3(7/3.5)}", dxfattribs={"layer": "LABELS", "insert": d(5, 5)}
    )
    mtext.dxf.char_height, mtext.dxf.width = TEXT_M * unit, 4 * unit
    mtext.dxf.rotation = turn
    name("spare-m", mtext)
    return out


def model(**parts: object) -> dict[str, object]:
    """A drawing model of the API with only these parts."""
    empty: dict[str, object] = {
        key: []
        for key in (
            *("clearLayers", "keep", "remove", "faint", "counts"),
            *("lines", "symbols", "marks", "texts"),
        )
    }
    stats = {"designFeatures": 3, "editedFeatures": 1, "addedFeatures": 0}
    return {
        "format": 1, "kind": "asbuilt", "crsEpsg": EPSG, **empty, "stats": stats, **parts,
    }  # fmt: skip


def element() -> str:
    return str(uuid.uuid4())


def inputs_of(
    drawing: NetworkDrawing, wanted: object, corrections: object = ()
) -> ModelExportInputs:
    return ModelExportInputs(
        model=wanted,
        crs_epsg=EPSG,
        metres_per_unit=drawing.metres_per_unit,
        placement=drawing.placement,
        rules=RULES,
        corrections=list(corrections) if isinstance(corrections, tuple | list) else corrections,
        dxf_key=None,
    )


def written(
    tmp_path: Path, drawing: NetworkDrawing, wanted: object, corrections: object = ()
) -> tuple[Drawing, ModelExportOutput]:
    """The model written into the drawing and the file read again, without one audit finding."""
    source, out = drawing.save(tmp_path / "original.dxf"), tmp_path / "out.dxf"
    output = EzdxfModelWriter().write_to(source, out, inputs_of(drawing, wanted, corrections))
    return read_clean(out.read_bytes()), output


def read_clean(data: bytes) -> Drawing:
    doc, auditor = recover.read(io.BytesIO(data))
    assert not auditor.has_errors, [e.message for e in auditor.errors]
    assert not auditor.has_fixes, [f.message for f in auditor.fixes]
    return doc


def found(doc: Drawing, query: str = "*") -> list[Any]:
    """Entities of the model space (ezdxf has no types for what they carry)."""
    return list(doc.modelspace().query(query))


def named(doc: Drawing, handle: str) -> Any:
    return doc.entitydb[handle]


def content(doc: Drawing) -> dict[str, list[tuple[int, object]]]:
    """Every entity of the model space and of the blocks, tag by tag, by its handle."""
    out: dict[str, list[tuple[int, object]]] = {}
    for layout in (doc.modelspace(), *(b for b in doc.blocks if not b.name.startswith("*"))):
        for entity in layout:
            for part in (entity, *getattr(entity, "attribs", ())):
                tags = TagCollector.dxftags(part, dxfversion="AC1032")
                out[str(part.dxf.handle)] = [(t.code, _plain(t.value)) for t in tags]
    return out


def _plain(value: Any) -> object:
    """Coordinates to a hundredth of a millimetre: a file writes 16 digits."""
    if isinstance(value, float):
        return round(value, 5)
    if isinstance(value, str | int | bytes):
        return value
    return tuple(round(float(v), 5) for v in value)
