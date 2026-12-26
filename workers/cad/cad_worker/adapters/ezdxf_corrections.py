"""The frozen drawing corrections (ADR-038 …), drawn into the DXF document itself (ADR-097).

The build applies them to the rows it reads (`domain/corrections.py`); a file written from the
original must show the same corrected drawing, and the export model may name what they added
(`FIX-<correction id>`). Same order, same coordinates (drawing units), same meaning.

Drawn: everything that changes what an element is or where it is, layers, attributes and styles.
Not drawn, each counted in the warning `CORRECTION_NOT_DRAWN`: the notes, tables, shapes, groups,
draw orders and text formats of the drawing page (ADR-051/055: annotations no element is read
from), and a correction whose entity is not in the file.
"""

from __future__ import annotations

import dataclasses
import math
from collections.abc import Mapping, Sequence
from typing import Any, cast

from ezdxf.math import Matrix44, Vec3

from cad_worker.adapters.ezdxf_canvas import (
    BYLAYER,
    LINEWEIGHT_BYLAYER,
    Canvas,
    copy_of,
    nearest_aci,
)
from cad_worker.adapters.ezdxf_curves import CURVE_TYPES, curve_from_entity
from cad_worker.adapters.ezdxf_shapes import InsertShapes, drawn_centre
from cad_worker.domain.asbuilt_drawing import mtext_part, sanitize_text
from cad_worker.domain.corrections import (
    AddCurve,
    AddItem,
    AddLayer,
    AddText,
    CopyItem,
    CorrectionInvalidError,
    DeleteLayer,
    DismissProblem,
    EraseItem,
    FrozenCorrection,
    MergeLayer,
    MergeRoutes,
    MirrorItem,
    MoveItem,
    MoveLayer,
    RenameLayer,
    RotateItem,
    ScaleItem,
    SetAttribute,
    SetCurve,
    SetStyle,
    SetText,
    merge_curves,
    parse_corrections,
)
from cad_worker.domain.design import Xy
from cad_worker.domain.design_build import SourceCurve
from cad_worker.domain.drawing_checks import ROUTE_END_TOUCH_M
from cad_worker.domain.export_model import middle_height
from cad_worker.domain.flatten import FLATTEN_TOLERANCE
from cad_worker.domain.model import CurveRow

NOT_DRAWN = "CORRECTION_NOT_DRAWN"
# A point item of a layer whose symbol is not known (`add_item`): a small square.
ITEM_BLOCK = "FTTH_ITEM"
# AutoCAD's line weights, 1/100 mm.
LINEWEIGHTS = (
    *(0, 5, 9, 13, 15, 18, 20, 25, 30, 35, 40, 50),
    *(53, 60, 70, 80, 90, 100, 106, 120, 140, 158, 200, 211),
)
_TEXTS = ("TEXT", "MTEXT", "ATTRIB")
# Copied onto the polyline a curve becomes when its points are given again.
_CURVE_LOOK = ("layer", "color", "true_color", "linetype", "ltscale", "lineweight", "transparency")


class _NotDrawnError(Exception):
    """This correction leaves the document as it is."""


def draw_corrections(
    canvas: Canvas, raw: object, metres_per_unit: float
) -> tuple[FrozenCorrection, ...]:
    """Applies the revision's `corrections` in order. `metres_per_unit`: after placement, as the
    build. Raises CorrectionInvalidError when they are not as the contract says."""
    corrections = parse_corrections(raw)
    bodies = [cast(Mapping[str, Any], entry["correction"]) for entry in cast(list[Any], raw or [])]
    drawer = _Drawer(canvas, ROUTE_END_TOUCH_M / metres_per_unit)
    for frozen, body in zip(corrections, bodies, strict=True):
        try:
            drawer.draw(frozen, body)
        except (_NotDrawnError, CorrectionInvalidError):
            canvas.warnings.add(NOT_DRAWN, kind=str(body["kind"]))
        except Exception as exc:  # an entity ezdxf can carry but not change
            canvas.warnings.add(NOT_DRAWN, kind=f"{body['kind']} ({type(exc).__name__})")
    return corrections


class _Drawer:
    def __init__(self, canvas: Canvas, touch: float) -> None:
        self._c = canvas
        self._touch = touch
        self._block_of: dict[str, str] = {}  # insert -> its block before a style was given

    def draw(self, frozen: FrozenCorrection, body: Mapping[str, Any]) -> None:
        c = frozen.correction
        fix = frozen.fix_handle
        canvas = self._c
        if isinstance(c, DismissProblem):
            return  # says something about the reading, not about the drawing
        if isinstance(c, AddLayer):
            canvas.layer(c.layer, c.like)
        elif isinstance(c, RenameLayer | MergeLayer):
            to = canvas.layer(c.to_layer, c.from_layer)
            for entity in self._on_layer(c.from_layer):
                entity.dxf.layer = to
        elif isinstance(c, DeleteLayer):
            for entity in self._on_layer(c.layer):
                canvas.erase(entity)
        elif isinstance(c, AddText):
            self._add_text(c, fix)
        elif isinstance(c, AddItem):
            self._add_item(c, fix)
        elif isinstance(c, AddCurve):
            look = {"layer": canvas.layer(c.layer)}
            canvas.add(self._curve(body, c.points, c.closed, look, 0.0), fix)
        elif isinstance(c, MergeRoutes):
            self._merge(c)
        else:
            handle = getattr(c, "handle", None)
            named = canvas.find(handle) if isinstance(handle, str) else []
            if not named:
                raise _NotDrawnError
            for entity in named:
                self._change(c, entity, fix, body)

    def _on_layer(self, layer: str) -> list[Any]:
        return [e for e in self._c.entities() if e.dxf.layer == layer]

    def _change(self, c: object, entity: Any, fix: str, body: Mapping[str, Any]) -> None:
        canvas = self._c
        if isinstance(c, MoveLayer):
            entity.dxf.layer = canvas.layer(c.to_layer)
        elif isinstance(c, SetText):
            set_text(canvas, entity, c.text)
        elif isinstance(c, EraseItem):
            canvas.erase(entity)
        elif isinstance(c, MoveItem):
            entity.translate(c.dx, c.dy, 0)
        elif isinstance(c, CopyItem):
            copy = copy_of(entity)
            copy.translate(c.dx, c.dy, 0)
            if c.to_layer is not None:
                copy.dxf.layer = canvas.layer(c.to_layer)
            canvas.add(copy, fix)
        elif isinstance(c, RotateItem):
            _about(entity, (c.x, c.y), Matrix44.z_rotate(math.radians(c.angle)))
        elif isinstance(c, ScaleItem):
            _about(entity, (c.x, c.y), Matrix44.scale(c.factor, c.factor, c.factor))
        elif isinstance(c, MirrorItem):
            _mirror(entity, c)
        elif isinstance(c, SetCurve):
            if entity.dxftype() not in CURVE_TYPES:
                raise _NotDrawnError
            self._redraw(c.handle, entity, self._curve_like(entity, body, c.points, c.closed))
        elif isinstance(c, SetAttribute):
            self._set_attribute(entity, c)
        elif isinstance(c, SetStyle):
            self._set_style(entity, c)
        else:
            raise _NotDrawnError

    # ---------- texts and items ----------

    def _add_text(self, c: AddText, fix: str) -> None:
        canvas = self._c
        height = c.height
        if height is None:  # as the build: the layer's own height, else one drawing unit
            height = middle_height([text_height(e) for e in self._on_layer(c.layer)]) or 1.0
        attribs = {
            "layer": canvas.layer(c.layer),
            "insert": (c.x, c.y),
            "style": canvas.font_style("", c.text),
        }
        text = canvas.msp.add_text(sanitize_text(c.text), height=height, dxfattribs=attribs)
        canvas.add(text, fix)

    def _add_item(self, c: AddItem, fix: str) -> None:
        """Drawn as the others of its layer when they all are one block, with the middle of the
        symbol at the point (as inserts are read, ADR-032)."""
        canvas = self._c
        layer = canvas.layer(c.layer)
        inserts = [e for e in self._on_layer(c.layer) if e.dxftype() == "INSERT"]
        if len({str(e.dxf.name) for e in inserts}) == 1:
            centre = drawn_centre(inserts[0], InsertShapes().budget)[0]
            if centre is not None:
                item = copy_of(inserts[0])
                item.delete_all_attribs()  # the values are the other's
                item.translate(c.x - centre[0], c.y - centre[1], 0)
                canvas.add(item, fix)
                return
        blocks = canvas.doc.blocks
        if ITEM_BLOCK not in blocks:
            square = [(-0.5, -0.5), (0.5, -0.5), (0.5, 0.5), (-0.5, 0.5)]
            blocks.new(ITEM_BLOCK).add_lwpolyline(square, close=True, dxfattribs={"layer": "0"})
        size = 2 * (middle_height([text_height(e) for e in canvas.entities()]) or 1.0)
        attribs = {"layer": layer, "xscale": size, "yscale": size, "zscale": size}
        canvas.add(canvas.msp.add_blockref(ITEM_BLOCK, (c.x, c.y), dxfattribs=attribs), fix)

    def _set_attribute(self, entity: Any, c: SetAttribute) -> None:
        for attribute in getattr(entity, "attribs", ()):
            raw = str(attribute.dxf.get("text", ""))
            if c.from_value in (raw, self._c.readable(raw, str(attribute.dxf.style))):
                set_text(self._c, attribute, c.to_value)
                return
        raise _NotDrawnError

    # ---------- curves ----------

    def _curve(
        self,
        body: Mapping[str, Any],
        points: Sequence[Xy],
        closed: bool,
        look: Mapping[str, object],
        width: float,
    ) -> Any:
        """A true circle or arc (ADR-061), real vertices with bulges (ADR-062), or the points."""
        msp, attribs = self._c.msp, dict(look)
        arc, vertices = body.get("arc"), body.get("vertices")
        if arc is not None:
            centre, radius = (arc["x"], arc["y"]), arc["r"]
            if arc["end"] - arc["start"] >= 360:
                return msp.add_circle(centre, radius, dxfattribs=attribs)
            return msp.add_arc(centre, radius, arc["start"], arc["end"], dxfattribs=attribs)
        if width > 0:
            attribs["const_width"] = width
        if vertices is not None:
            return msp.add_lwpolyline(vertices, format="xyb", close=closed, dxfattribs=attribs)
        return msp.add_lwpolyline(points, format="xy", close=closed, dxfattribs=attribs)

    def _curve_like(
        self, entity: Any, body: Mapping[str, Any], points: Sequence[Xy], closed: bool
    ) -> Any:
        look = {k: entity.dxf.get(k) for k in _CURVE_LOOK if entity.dxf.hasattr(k)}
        width = self._c.pen(entity, str(entity.dxf.layer)).width or 0.0
        return self._curve(body, points, closed, look, width)

    def _redraw(self, handle: str, entity: Any, new: Any) -> None:
        self._c.erase(entity)
        self._c.add(new)
        self._c.rename(handle, new)

    def _merge(self, c: MergeRoutes) -> None:
        pieces: dict[str, Any] = {}
        rows: list[SourceCurve] = []
        for handle in c.handles:
            for entity in self._c.find(handle)[:1]:
                row = curve_from_entity(entity, FLATTEN_TOLERANCE)
                if isinstance(row, CurveRow):
                    pieces[handle] = entity
                    points = tuple((p[0], p[1]) for p in row.points)
                    rows.append(
                        SourceCurve(handle, row.layer, points, row.is_closed, row.entity_type)
                    )
        if len(rows) != len(c.handles):
            raise _NotDrawnError
        merged = merge_curves(rows, self._touch, "merge_routes")
        key = pieces.pop(merged.handle)
        self._redraw(merged.handle, key, self._curve_like(key, {}, merged.points, False))
        for entity in pieces.values():
            self._c.erase(entity)

    # ---------- styles ----------

    def _set_style(self, entity: Any, c: SetStyle) -> None:
        """The style of the page is of the whole item: an insert gets a copy of its block with
        it, as the parts of a block seldom follow the insert's own colour."""
        canvas = self._c
        self._style(entity, c)
        if entity.dxftype() != "INSERT":
            return
        own = self._block_of.setdefault(str(entity.dxf.handle), str(entity.dxf.name))
        given = dataclasses.replace(c, handle="")
        name = own
        if (c.color, c.linetype, c.lineweight) != (None, None, None):
            name = canvas.block_with(own, repr(given), lambda part: self._style(part, c, own=True))
        canvas.use_block(entity, name)

    def _style(self, entity: Any, c: SetStyle, *, own: bool = False) -> None:
        """null = by layer; a part of a block (`own`) keeps what it has."""
        dxf = entity.dxf
        if c.color is not None:
            rgb = int(c.color[1:], 16)  # #rrggbb
            dxf.color, dxf.true_color = nearest_aci(rgb), rgb
        elif not own:
            dxf.color = BYLAYER
            dxf.discard("true_color")
        if c.linetype is not None:
            dxf.linetype = self._linetype(c.linetype)
        elif not own:
            dxf.linetype = "BYLAYER"
        if c.lineweight is not None:
            hundredths = c.lineweight * 100
            dxf.lineweight = min(LINEWEIGHTS, key=lambda w: abs(w - hundredths))
        elif not own:
            dxf.lineweight = LINEWEIGHT_BYLAYER

    def _linetype(self, name: str) -> str:
        if name == "continuous":
            return "Continuous"
        h = middle_height([text_height(e) for e in self._c.entities()]) or 1.0
        strokes = {
            "dashed": (h, -0.6 * h),
            "dotted": (0.0, -0.5 * h),
            "center": (2 * h, -0.5 * h, 0.5 * h, -0.5 * h),
        }[name]
        return self._c.linetype(f"FTTH_{name.upper()}", strokes)


def text_height(entity: Any) -> float:
    """0 for what is no text."""
    kind = entity.dxftype()
    if kind == "MTEXT":
        return float(entity.dxf.get("char_height", 0.0))
    return float(entity.dxf.get("height", 0.0)) if kind in ("TEXT", "ATTRIB") else 0.0


def set_text(canvas: Canvas, entity: Any, text: str) -> None:
    """New words, inert (no formatting code can be written into them), in a font that has them."""
    kind = entity.dxftype()
    if kind not in _TEXTS:
        raise _NotDrawnError
    entity.dxf.style = canvas.font_style(str(entity.dxf.get("style", "Standard")), text)
    if kind == "MTEXT":
        entity.text = mtext_part(text)
        return
    entity.dxf.text = sanitize_text(text)
    if kind == "ATTRIB" and entity.has_embedded_mtext_entity:
        entity.set_mtext(entity.virtual_mtext_entity().set_text(mtext_part(text)))


def _about(entity: Any, centre: Xy, turn: Matrix44) -> None:
    x, y = centre
    entity.transform(Matrix44.translate(-x, -y, 0) @ turn @ Matrix44.translate(x, y, 0))


def _mirror(entity: Any, c: MirrorItem) -> None:
    along = Vec3(c.x2 - c.x1, c.y2 - c.y1).normalize()
    turn = Matrix44.z_rotate(-along.angle)
    back = Matrix44.z_rotate(along.angle)
    reflect = turn @ Matrix44.scale(1, -1, 1) @ back
    if entity.dxftype() not in _TEXTS:
        _about(entity, (c.x1, c.y1), reflect)
        return
    # A text goes to the other side and stays readable (MIRRTEXT 0, as on the page).
    place = Vec3(entity.dxf.insert)
    if entity.dxftype() != "MTEXT" and entity.dxf.hasattr("align_point"):
        place = Vec3(entity.dxf.align_point)
    place = entity.ocs().to_wcs(place) if entity.dxftype() != "MTEXT" else place
    start = Vec3(c.x1, c.y1)
    offset = Vec3(place.x, place.y) - start
    moved = start + 2 * along.dot(offset) * along - offset
    entity.translate(moved.x - place.x, moved.y - place.y, 0)
