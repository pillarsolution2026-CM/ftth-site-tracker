"""Writes the drawing model of the API into a copy of the original drawing (ADR-097).

What is copied (`like`, `copyOf`, `replaces`) is read from the drawing as it was: everything new is
drawn first, then the rest is made faint, and only then the original's own entities are taken out.
Everything the model does not name stays as it is, but for the companions of its elements: frames,
leaders and circles share the fate of what they are drawn around (`ezdxf_companions.py`). A handle
that is not in the file is a warning.

Places come in project-CRS metres and go back through the revision's placement to drawing units;
sizes are in heights of the drawing's own texts, so they fit any scale, rotation and unit.
"""

from __future__ import annotations

import dataclasses
import math
import re
from collections import defaultdict
from collections.abc import Iterable, Sequence
from typing import Any
from uuid import UUID

from ezdxf import bbox
from ezdxf.math import Vec3

from cad_worker.adapters.ezdxf_canvas import (
    LINETYPE_THROUGH_VERTICES,
    Canvas,
    Pen,
    copy_of,
)
from cad_worker.adapters.ezdxf_companions import find_companions
from cad_worker.adapters.ezdxf_corrections import text_height
from cad_worker.adapters.ezdxf_writer import define_symbols
from cad_worker.domain.asbuilt_drawing import (
    SYMBOL_BLOCKS,
    TEXT_HEIGHT_M,
    mtext_part,
    sanitize_text,
)
from cad_worker.domain.asbuilt_drawing import SYMBOL_SIZE_M as BLOCK_SIZE
from cad_worker.domain.companions import Fate
from cad_worker.domain.design import Xy
from cad_worker.domain.design_build import MappingRules
from cad_worker.domain.export_model import (
    BAR_HALF,
    BESIDE_GAP,
    CROSS_HALF,
    DASH,
    DASH_GAP,
    DOT_RADIUS,
    LINE_STEP,
    OWN_LAYER_LOOKS,
    ROUTE_TEXT_GAP,
    STROKE,
    SYMBOL_HALF,
    SYMBOL_SIZE,
    TICK_HALF,
    ExportLine,
    ExportMark,
    ExportModel,
    ExportModelError,
    ExportSymbol,
    ExportText,
    Look,
    line_places,
    middle_height,
    readable_deg,
    with_count,
)
from cad_worker.domain.placement import Placer

DASHED = "ASBUILT_DASHED"
_TEXTS = ("TEXT", "MTEXT", "ATTRIB")
# What a text of one line takes from the text it is written like.
_TEXT_LOOK = (
    *("layer", "color", "true_color", "linetype", "ltscale", "lineweight", "transparency"),
    *("style", "width", "oblique"),
)
_TEXT_PLACE = ("insert", "align_point", "rotation", "halign", "valign", "extrusion")
_TEXT_FLAGS = ("text_generation_flag",)
_ALIGNED, _FIT, _CENTRE = 3, 5, 1  # halign
# The formatting an MTEXT starts with (font, height, colour, alignment …) goes on for new words.
_MTEXT_START = re.compile(r"\{?((?:\\[ACcfFHQTWp][^;\\{}]*;|\\[LlOoKk])*)")


def write_model(
    canvas: Canvas, model: ExportModel, clear: Iterable[str], place: Placer, rules: MappingRules
) -> None:
    """`clear`: the layers whose content goes (`cleared_layers`); `rules`: the mapping of the
    revision, with the layers its corrections added."""
    _Writer(canvas, model, frozenset(clear), place, rules).write()


class _Writer:
    def __init__(
        self,
        canvas: Canvas,
        model: ExportModel,
        clear: frozenset[str],
        place: Placer,
        rules: MappingRules,
    ) -> None:
        self._c = canvas
        self._model = model
        self._clear = clear
        self._place = place
        self._missing: set[str] = set()
        self._original = canvas.entities()
        self._drawn: dict[UUID, list[Any]] = defaultdict(list)  # symbols in their new place
        self._height = self._text_height()
        # What is drawn around the elements shares their fate; nothing else that is unnamed does.
        self._companions = find_companions(canvas, model, clear, rules, self._height)

    def write(self) -> None:
        model, canvas = self._model, self._c
        doomed = self._doomed()
        for line in model.lines:
            self._line(line)
        for symbol in model.symbols:
            self._symbol(symbol)
        for mark in model.marks:
            self._mark(mark)
        for text in model.texts:
            self._text(text)
        for handle in model.faint:
            for entity in self._named(handle):
                canvas.fade(entity)
        for entity, fate in self._companions:
            if fate is Fate.FAINT:
                canvas.fade(entity)
        for count in model.counts:
            self._count(count.handle, count.was, count.now)
        for entity in doomed:
            canvas.erase(entity)

    # ---------- reading ----------

    def _named(self, handle: str) -> list[Any]:
        found = self._c.find(handle)
        if not found and handle not in self._missing:
            self._missing.add(handle)
            self._c.warnings.add("HANDLE_NOT_FOUND", handle=handle)
        return found

    def _one(self, handle: str | None) -> Any | None:
        return None if handle is None else next(iter(self._named(handle)), None)

    def _doomed(self) -> list[Any]:
        model = self._model
        keep = {id(e) for handle in model.keep for e in self._named(handle)}
        keep |= {id(e) for e, fate in self._companions if fate is not Fate.GONE}
        out = [e for e in self._original if e.dxf.layer in self._clear and id(e) not in keep]
        gone = (*model.remove, *(handle for text in model.texts for handle in text.replaces))
        out.extend(e for handle in dict.fromkeys(gone) for e in self._named(handle))
        out.extend(e for e, fate in self._companions if fate is Fate.GONE)
        return out

    def _text_height(self) -> float:
        """The height the drawing writes its network in, drawing units."""
        texts = self._model.texts
        named = {h for t in texts for h in t.replaces} | {t.like for t in texts if t.like}
        own = middle_height([text_height(e) for h in named for e in self._c.find(h)])
        return (
            own
            or middle_height([text_height(e) for e in self._original])
            or TEXT_HEIGHT_M / self._place.unit_m
        )

    # ---------- places ----------

    def _at(self, place: Xy) -> Xy:
        x, y = self._place.to_drawing(place)
        if not (math.isfinite(x) and math.isfinite(y)):
            raise ExportModelError("a place outside the drawing's coordinate system")
        return (x, y)

    def _deg(self, at: Xy, angle: float) -> float:
        """A direction of the project CRS, on the drawing."""
        x, y = self._at(at)
        ahead = self._at((at[0] + math.cos(angle), at[1] + math.sin(angle)))
        return math.degrees(math.atan2(ahead[1] - y, ahead[0] - x))

    # ---------- lines ----------

    def _pen(self, like: str | None, layer: str, look: Look) -> Pen:
        pen = self._c.pen(self._one(like), layer)
        if look not in OWN_LAYER_LOOKS:
            return pen
        h = self._height
        dashed = self._c.linetype(DASHED, (DASH * h, -DASH_GAP * h))
        return dataclasses.replace(pen, linetype=dashed, ltscale=1.0)

    def _polyline(self, points: Sequence[Xy], layer: str, pen: Pen, width: float) -> Any:
        attribs = {
            **pen.attribs(),
            "layer": layer,
            "const_width": width,
            "flags": LINETYPE_THROUGH_VERTICES,
        }
        return self._c.msp.add_lwpolyline(points, format="xy", dxfattribs=attribs)

    def _line(self, line: ExportLine) -> None:
        layer = self._c.layer(line.layer)
        pen = self._pen(line.like, layer, line.look)
        width = STROKE * self._height if pen.width is None else pen.width
        drawn = self._polyline([self._at(p) for p in line.points], layer, pen, width)
        if line.look != "strong":
            self._c.fade(drawn)

    # ---------- symbols ----------

    def _symbol(self, symbol: ExportSymbol) -> None:
        canvas = self._c
        layer = canvas.layer(symbol.layer)
        own_layer = symbol.look in OWN_LAYER_LOOKS
        source = symbol.copy_of
        at = self._at(symbol.at)
        drawn: list[Any] = []
        if source is not None:
            x, y = self._at(source.at)
            main: str | None = None
            for handle in source.handles:
                for entity in self._named(handle):
                    main = main or str(entity.dxf.layer)
                    try:
                        copy = copy_of(entity)
                        copy.translate(at[0] - x, at[1] - y, 0)
                    except Exception:  # an entity ezdxf only carries along
                        canvas.warnings.add("SYMBOL_NOT_COPIED", handle=handle)
                        continue
                    # What is drawn on another layer than the symbol's keeps that layer.
                    if own_layer or entity.dxf.layer == main:
                        canvas.move_to_layer(copy, layer, keep_look=True)
                    drawn.append(canvas.add(copy))
        if not drawn:
            block = SYMBOL_BLOCKS.get(symbol.type)
            if block is None:
                raise ExportModelError(f"a {symbol.type} is not a symbol")
            if block not in canvas.doc.blocks:
                define_symbols(canvas.doc, (block,))
            scale = SYMBOL_SIZE * self._height / BLOCK_SIZE
            attribs = {"layer": layer, "xscale": scale, "yscale": scale, "zscale": scale}
            drawn = [canvas.msp.add_blockref(block, at, dxfattribs=attribs)]
        if symbol.look != "strong":
            for entity in drawn:
                canvas.fade(entity)
        if symbol.look != "plan":  # its texts go beside where it is, not where it was
            self._drawn[symbol.element_id].extend(drawn)

    # ---------- marks ----------

    def _mark(self, mark: ExportMark) -> None:
        """A mark stays opaque on what is cancelled or removed: it is what says so."""
        h = self._height
        layer = self._c.layer(mark.layer)
        pen = self._c.pen(self._one(mark.like), layer)
        width = max(STROKE * h, pen.width or 0.0)
        x, y = self._at(mark.at)
        across = math.radians(self._deg(mark.at, mark.angle_rad) + 90.0)

        def bar(angle: float, half: float) -> Any:
            dx, dy = math.cos(angle) * half, math.sin(angle) * half
            return self._polyline([(x - dx, y - dy), (x + dx, y + dy)], layer, pen, width)

        drawn: list[Any]
        if mark.kind == "cancelled":
            drawn = [bar(math.radians(a), CROSS_HALF * h) for a in (45.0, 135.0)]
        elif mark.kind == "ring":
            drawn = [bar(across, BAR_HALF * h)]
        elif mark.kind == "dug_end":
            drawn = [bar(across, TICK_HALF * h)]
        elif mark.kind == "connector":
            drawn = [self._dot((x, y), DOT_RADIUS * h, layer, pen)]
        else:  # removed: «!», as on the screen
            top, foot = (x, y + 2 * CROSS_HALF * h), (x, y + 0.8 * CROSS_HALF * h)
            drawn = [
                self._polyline([foot, top], layer, pen, 2 * width),
                self._dot((x, y), 1.5 * width, layer, pen),
            ]
        if mark.look == "faint":
            for entity in drawn:
                self._c.fade(entity)

    def _dot(self, at: Xy, radius: float, layer: str, pen: Pen) -> Any:
        """A filled circle: two half circles as wide as they are far from the middle."""
        half = radius / 2
        attribs = {**pen.attribs(), "layer": layer, "const_width": radius}
        points = [(at[0] - half, at[1], 1.0), (at[0] + half, at[1], 1.0)]
        return self._c.msp.add_lwpolyline(points, format="xyb", close=True, dxfattribs=attribs)

    # ---------- texts ----------

    def _is_text(self, handle: str, entity: Any) -> bool:
        if entity.dxftype() in _TEXTS:
            return True
        self._c.warnings.add("NOT_A_TEXT", handle=handle)
        return False

    def _text(self, text: ExportText) -> None:
        own = [e for h in text.replaces for e in self._named(h) if self._is_text(h, e)]
        drawn = self._in_place(text, own) if own else self._new_text(text)
        own_layer = text.look in OWN_LAYER_LOOKS
        for entity in drawn:
            if own_layer:
                self._c.move_to_layer(entity, self._c.layer(text.layer), keep_look=True)
            if text.look != "strong":
                self._c.fade(entity)

    def _in_place(self, text: ExportText, own: Sequence[Any]) -> list[Any]:
        """The words change; the place, direction and look are the design's."""
        first = own[0]
        down = Vec3.from_deg_angle(_rotation(first) - 90.0)
        places = line_places(
            [_place(e) for e in own], (down.x, down.y), text_height(first), len(text.lines)
        )
        each = len(own) == len(text.lines)
        out: list[Any] = []
        for i, (words, (x, y)) in enumerate(zip(text.lines, places, strict=True)):
            source = own[i] if each else first
            at = _place(source)
            new = self._written_like(source, words)
            new.translate(x - at[0], y - at[1], 0)
            out.append(self._c.add(new))
        return out

    def _written_like(self, source: Any, words: str) -> Any:
        """An unbound text entity with these words where `source` is."""
        canvas = self._c
        style = canvas.font_style(str(source.dxf.get("style", "Standard")), words)
        if source.dxftype() == "MTEXT":
            new = copy_of(source)
            start = _MTEXT_START.match(source.text)
            new.text = (start[1] if start else "") + mtext_part(words)
            new.dxf.width = 0.0  # one line, however long
            new.dxf.style = style
            return new
        keys = (*_TEXT_LOOK, *_TEXT_PLACE, *_TEXT_FLAGS, "height")
        attribs = {key: source.dxf.get(key) for key in keys if source.dxf.hasattr(key)}
        if attribs.get("halign", 0) in (_ALIGNED, _FIT):
            # Stretched between two points: other words would come out in another size.
            attribs["rotation"] = _rotation(source)
            for key in ("halign", "valign", "align_point"):
                attribs.pop(key, None)
        new = canvas.msp.add_text(sanitize_text(words), dxfattribs={**attribs, "style": style})
        return new

    def _new_text(self, text: ExportText) -> list[Any]:
        """Beside a symbol, or along a route and over it, in the look of `like`."""
        h, look = self._look_of(text)
        n = len(text.lines)
        x, y = self._at(text.at)
        step = LINE_STEP * h
        if text.beside:
            deg = math.degrees(text.angle_rad)
            box = bbox.extents(self._drawn.get(text.element_id, ()), fast=True)
            half = box.size.x / 2 if box.has_data else SYMBOL_HALF * self._height
            out, up = half + BESIDE_GAP * h, (n - 1) * step / 2 - h / 2
        else:
            deg = readable_deg(self._deg(text.at, text.angle_rad))
            out, up = 0.0, ROUTE_TEXT_GAP * h + (n - 1) * step
        along, over = Vec3.from_deg_angle(deg), Vec3.from_deg_angle(deg + 90.0)
        drawn: list[Any] = []
        for i, words in enumerate(text.lines):
            at = Vec3(x, y) + along * out + over * (up - i * step)
            attribs = {
                **look,
                "style": self._c.font_style(str(look.get("style", "")), words),
                "insert": at,
                "rotation": deg,
            }
            if not text.beside:
                attribs |= {"halign": _CENTRE, "align_point": at}
            new = self._c.msp.add_text(sanitize_text(words), height=h, dxfattribs=attribs)
            drawn.append(self._c.add(new))
        return drawn

    def _look_of(self, text: ExportText) -> tuple[float, dict[str, Any]]:
        like = self._one(text.like)
        if like is None or not self._is_text(str(text.like), like):
            return self._height, {"layer": self._c.layer(text.layer)}
        look = {key: like.dxf.get(key) for key in _TEXT_LOOK if like.dxf.hasattr(key)}
        if like.dxftype() == "MTEXT":
            look.pop("width", None)  # of its frame, not of its letters
        return text_height(like) or self._height, look

    def _count(self, handle: str, was: int, now: int) -> None:
        for entity in self._named(handle):
            if not self._is_text(handle, entity):
                continue
            mtext = entity.dxftype() == "MTEXT"
            changed = with_count(str(entity.text if mtext else entity.dxf.text), was, now)
            if changed is None:
                self._c.warnings.add("COUNT_NOT_FOUND", handle=handle)
            elif mtext:
                entity.text = changed
            else:
                entity.dxf.text = changed
                if entity.dxftype() == "ATTRIB" and entity.has_embedded_mtext_entity:
                    inner = entity.virtual_mtext_entity()
                    inner.text = with_count(inner.text, was, now) or inner.text
                    entity.set_mtext(inner)


def _rotation(entity: Any) -> float:
    """The direction of writing, degrees."""
    if entity.dxftype() == "MTEXT":
        return float(entity.get_rotation())
    dxf = entity.dxf
    if dxf.get("halign", 0) in (_ALIGNED, _FIT) and dxf.hasattr("align_point"):
        return float((Vec3(dxf.align_point) - Vec3(dxf.insert)).angle_deg)
    return float(dxf.get("rotation", 0.0))


def _place(entity: Any) -> Xy:
    """The point that holds the text, in drawing units (WCS)."""
    dxf = entity.dxf
    point = Vec3(dxf.insert)
    if entity.dxftype() == "MTEXT":
        return (point.x, point.y)
    aligned = dxf.get("halign", 0) not in (0, _ALIGNED, _FIT) or dxf.get("valign", 0) != 0
    if aligned and dxf.hasattr("align_point"):
        point = Vec3(dxf.align_point)
    point = entity.ocs().to_wcs(point)
    return (point.x, point.y)
