"""What is drawn around an element shares its fate (ADR-097). Pure; shapely, drawing units.

A design draws more round an element than the reading knows: the frame round a box's texts, the
leader that points at it, the circle round a cabinet's name. The export model does not name them, so
they are judged here by what they go with: the texts their outline encloses, the symbols one of
their vertices touches. The strongest fate wins; what goes with nothing has none (`None`).

An outline is a closed line of the entity itself (a block of lines too), or an open curve that goes
most of the way round (half a circle, closed by its chord; never a bent leader), or what several
entities of one layer close together (a frame drawn line by line). What lies wholly in the outline
of a companion goes with it: the line between two half circles, a note in a frame. Nothing longer
than `COMPANION_MAX` text heights is a companion, nor is an outline of that size: a sheet border, a
zone.
"""

from __future__ import annotations

import enum
import math
from collections import defaultdict
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from itertools import pairwise
from typing import Any

import numpy as np
import shapely
from shapely import STRtree
from shapely.geometry import LineString, MultiLineString, MultiPoint, Point, Polygon

from cad_worker.domain.design import Xy
from cad_worker.domain.export_model import ExportModel, Look

Paths = tuple[tuple[Xy, ...], ...]

# Presentation, not business rules; in heights of the drawing's own texts.
COMPANION_MAX = 25.0  # the longer side of the largest frame or leader
TOUCH = 0.5  # an arrow tip this near a symbol points at it
JOIN = 0.05  # corners this near are one
# 4 pi area / perimeter^2 of a curve closed by its chord: half a circle 0.75, three sides of a
# frame about the same; two legs can never pass 0.61 (the triangle of three equal sides).
ROUND = 0.65


class Fate(enum.IntEnum):
    """What becomes of an entity of the original; the strongest is the largest."""

    GONE = 0
    FAINT = 1
    STAYS = 2


@dataclass(frozen=True, slots=True)
class Around:
    """One entity that may go with an element: the lines it draws."""

    layer: str
    paths: Paths
    rides: bool = False  # a text: goes with the frame it is in, frames and touches nothing


def fate_of(look: Look) -> Fate:
    return Fate.STAYS if look == "strong" else Fate.FAINT


def handle_fates(model: ExportModel) -> dict[str, Fate]:
    """What the model does with each entity it names. A text written again in its place counts as
    staying, a symbol drawn transparent where it was as faint, whatever becomes of the entity."""
    out = dict.fromkeys((*model.keep, *(c.handle for c in model.counts)), Fate.STAYS)
    out.update(dict.fromkeys(model.faint, Fate.FAINT))
    out.update(dict.fromkeys(model.remove, Fate.GONE))
    replaced: dict[str, Fate] = {}
    for text in model.texts:
        for handle in text.replaces:
            replaced[handle] = max(fate_of(text.look), replaced.get(handle, Fate.GONE))
    out.update(replaced)
    for symbol in model.symbols:
        source = symbol.copy_of
        if source is not None and math.dist(source.at, symbol.at) < 0.01:  # metres
            for handle in source.handles:
                if handle in out:
                    out[handle] = max(fate_of(symbol.look), out[handle])
    return out


def companion_fates(
    around: Sequence[Around],
    texts: Sequence[tuple[Xy, Fate]],
    symbols: Sequence[tuple[Paths, Fate]],
    height: float,
) -> list[Fate | None]:
    """The fate of each of `around`. `texts`: the middle of every text of an element; `symbols`:
    the lines of every symbol; `height`: of the drawing's own texts."""
    if not (math.isfinite(height) and height > 0):
        return [None] * len(around)
    return _Judge(around, height).judge(texts, symbols)


class _Judge:
    def __init__(self, around: Sequence[Around], height: float) -> None:
        self._around = around
        self._limit = COMPANION_MAX * height
        self._touch = TOUCH * height
        self._join = JOIN * height
        self._fates: list[Fate | None] = [None] * len(around)
        self._points: dict[int, MultiPoint] = {}
        for i, item in enumerate(around):
            points = [p for path in item.paths for p in path]
            if points and _finite(points) and _size(points) <= self._limit:
                self._points[i] = MultiPoint(points)
        self._outlines: dict[int, Any | None] = {}
        # What draws lines; a text only rides along.
        self._lines = {
            i: MultiLineString([path for path in around[i].paths if len(path) > 1])
            for i in self._points
            if not around[i].rides
        }

    def judge(
        self, texts: Sequence[tuple[Xy, Fate]], symbols: Sequence[tuple[Paths, Fate]]
    ) -> list[Fate | None]:
        middles = [(Point(at), fate) for at, fate in texts if _finite([at])]
        framing = list(self._lines)
        # An outline takes time to make: only of what has a text within its bounds.
        near = _strongest(_pairs([self._bounds(i) for i in framing], middles, "intersects"))
        own = [i for n in near if self._outline(i := framing[n]) is not None]
        held = _strongest(_pairs([self._outline(i) for i in own], middles, "intersects"))
        for n, fate in held.items():
            self._give(own[n], fate)
        outlines = self._line_by_line(set(framing) - set(own), middles)
        self._touching(symbols)
        self._inside(outlines)
        return self._fates

    def _bounds(self, i: int) -> Any:
        return self._points[i].envelope

    def _give(self, i: int, fate: Fate) -> None:
        had = self._fates[i]
        self._fates[i] = fate if had is None else max(had, fate)

    def _outline(self, i: int) -> Any | None:
        """The area the entity closes by itself."""
        if i not in self._outlines:
            self._outlines[i] = self._closed_by(i)
        return self._outlines[i]

    def _closed_by(self, i: int) -> Any | None:
        lines = list(self._lines[i].geoms)
        for path in self._around[i].paths:
            if len(path) > 2 and math.dist(path[0], path[-1]) > self._join:
                ring = Polygon(path)
                if 4 * math.pi * ring.area >= ROUND * ring.length**2:
                    lines.append(LineString((path[-1], path[0])))
        faces = self._faces(lines)
        return shapely.unary_union(faces) if faces else None

    def _faces(self, lines: Sequence[Any]) -> list[Any]:
        if not lines:
            return []
        noded = shapely.unary_union(MultiLineString(_parts(lines)), grid_size=self._join)
        return list(shapely.get_parts(shapely.polygonize([noded])))

    def _line_by_line(
        self,
        loose: set[int],
        middles: Sequence[tuple[Point, Fate]],
    ) -> list[tuple[Any, Fate]]:
        """Frames that several entities of one layer draw together; their outlines."""
        outlines: list[tuple[Any, Fate]] = []
        layers: dict[str, list[int]] = defaultdict(list)
        for i in sorted(loose):
            layers[self._around[i].layer].append(i)
        for members in layers.values():
            faces = [
                face
                for face in self._faces([self._lines[i] for i in members])
                if _size(face.exterior.coords) <= self._limit
            ]
            framed = _strongest(_pairs(faces, middles, "intersects"))
            if not framed:
                continue
            lines = STRtree([self._lines[i] for i in members])
            for n, fate in framed.items():
                outlines.append((faces[n], fate))
                border = faces[n].boundary.buffer(2 * self._join)
                for m in lines.query(border, predicate="intersects").tolist():
                    i = members[m]
                    # Along the frame, not only up to it.
                    if self._lines[i].intersection(border).length > self._touch:
                        self._give(i, fate)
        return outlines

    def _touching(self, symbols: Sequence[tuple[Paths, Fate]]) -> None:
        drawn = [
            (MultiPoint(points).convex_hull, fate)
            for paths, fate in symbols
            if (points := [p for path in paths for p in path]) and _finite(points)
        ]
        if not drawn or not self._lines:
            return
        members = list(self._lines)
        tree = STRtree([shape for shape, _ in drawn])
        vertices = [self._points[i] for i in members]
        found = tree.query(vertices, predicate="dwithin", distance=self._touch)
        for m, s in found.T.tolist():
            self._give(members[m], drawn[s][1])

    def _inside(self, drawn_together: Sequence[tuple[Any, Fate]]) -> None:
        """What lies wholly in the outline of a companion goes with it."""
        left = [i for i in self._points if self._fates[i] is None]
        framing = [i for i in self._lines if self._fates[i] is not None]
        areas = list(drawn_together)
        for n in self._held([self._bounds(i) for i in framing], left):
            i = framing[n]
            outline, fate = self._outline(i), self._fates[i]
            if outline is not None and fate is not None:
                areas.append((outline, fate))
        for n, held in self._held([outline for outline, _ in areas], left).items():
            for i in held:
                self._give(i, areas[n][1])

    def _held(self, areas: Sequence[Any], items: Sequence[int]) -> dict[int, list[int]]:
        """Which of `items` lie wholly in each area (up to a touch outside it)."""
        out: dict[int, list[int]] = defaultdict(list)
        if areas and items:
            tree = STRtree(shapely.buffer(list(areas), self._touch))
            found = tree.query([self._points[i] for i in items], predicate="within")
            for m, area in found.T.tolist():
                out[area].append(items[m])
        return out


def _pairs(
    areas: Sequence[Any], items: Sequence[tuple[Any, Fate]], predicate: Any
) -> Iterable[tuple[int, Fate]]:
    """(area, fate) for every item in it."""
    if not areas or not items:
        return []
    found = STRtree(areas).query([shape for shape, _ in items], predicate=predicate)
    return [(area, items[item][1]) for item, area in found.T.tolist()]


def _strongest(pairs: Iterable[tuple[int, Fate]]) -> Mapping[int, Fate]:
    out: dict[int, Fate] = {}
    for key, fate in pairs:
        out[key] = max(fate, out.get(key, Fate.GONE))
    return out


def _parts(lines: Sequence[Any]) -> list[tuple[Xy, ...]]:
    """Every piece between two vertices: a line that crosses itself is noded like any other."""
    return [
        (a, b)
        for line in lines
        for part in shapely.get_parts(line).tolist()
        for a, b in pairwise(part.coords)
        if a != b
    ]


def _finite(points: Sequence[Xy]) -> bool:
    return bool(np.isfinite(np.asarray(points, dtype=np.float64)).all())


def _size(points: Iterable[Xy]) -> float:
    xy = np.asarray(list(points), dtype=np.float64)
    return float((xy.max(axis=0) - xy.min(axis=0)).max())
