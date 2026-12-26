"""The companions of the elements in a document (ADR-097): which entities the export model does not
name may go with an element, and what is drawn of the elements themselves. The judging is pure
(`domain/companions.py`).

A companion is on a layer the mapping ignores, or on a cleared layer of the network; never on a
background layer, on one without a rule, among the connector marks (the model draws them again) or
the zones. A text of its own only goes along on an ignored layer: a text of the network that the
model does not name goes with its layer, wherever it stands.
"""

from __future__ import annotations

from collections.abc import Callable, Iterable
from typing import Any

from ezdxf import bbox
from ezdxf.entities import factory
from ezdxf.math import Matrix44, Vec3

from cad_worker.adapters.ezdxf_canvas import Canvas
from cad_worker.adapters.ezdxf_shapes import ExplosionBudget, drawn_paths
from cad_worker.domain.companions import Around, Fate, Paths, companion_fates, handle_fates
from cad_worker.domain.design import FEATURE_TYPES, POINT_FEATURE_TYPES, Xy
from cad_worker.domain.design_build import MappingRules
from cad_worker.domain.export_model import ExportModel

_TEXTS = ("TEXT", "MTEXT", "ATTRIB")
_ELEMENTS = frozenset({*FEATURE_TYPES, "label"})
_NEVER = frozenset({"connector_mark", "zone", "background"})


def find_companions(
    canvas: Canvas, model: ExportModel, clear: frozenset[str], rules: MappingRules, height: float
) -> list[tuple[Any, Fate]]:
    """The entities that share the fate of an element, each with it. `clear`: the cleared layers;
    `height`: of the drawing's own texts."""
    search = _Search(canvas, model, clear, rules)
    entities = canvas.entities()
    items = [(e, item) for e in entities if (item := search.candidate(e)) is not None]
    if not items:
        return []
    texts, symbols = search.elements(entities)
    fates = companion_fates([item for _, item in items], texts, symbols, height)
    return [(e, fate) for (e, _), fate in zip(items, fates, strict=True) if fate is not None]


class _Search:
    def __init__(
        self, canvas: Canvas, model: ExportModel, clear: frozenset[str], rules: MappingRules
    ) -> None:
        self._clear = clear
        self._rules = rules
        self._lines = _Lines(canvas.doc)
        named = {
            *model.keep, *model.remove, *model.faint, *(c.handle for c in model.counts),
            *(h for t in model.texts for h in t.replaces),
            *(h for s in model.symbols if s.copy_of is not None for h in s.copy_of.handles),
            *(line.like for line in model.lines), *(mark.like for mark in model.marks),
            *(text.like for text in model.texts),
        }  # fmt: skip
        self._named = {id(e) for handle in named if handle for e in canvas.find(handle)}
        self._fates = {
            id(e): fate for handle, fate in handle_fates(model).items() for e in canvas.find(handle)
        }

    def _target(self, entity: Any) -> str | None:
        """What the mapping says of the entity: the rule of its block, its text or its layer."""
        layer = str(entity.dxf.layer)
        if entity.dxftype() == "INSERT":
            return self._rules.insert_target(layer, str(entity.dxf.name))
        if entity.dxftype() == "TEXT":
            of_text = self._rules.text_rule(layer, str(entity.dxf.get("text", "")))
            if of_text is not None:
                return of_text
        return self._rules.layers.get(layer)

    def candidate(self, entity: Any) -> Around | None:
        layer, target = str(entity.dxf.layer), self._target(entity)
        if id(entity) in self._named:
            return None
        ignored = target == "ignore" and self._rules.layers.get(layer) == "ignore"
        if not ignored and (layer not in self._clear or target in _NEVER):
            return None
        if entity.dxftype() in _TEXTS:
            middle = _middle(entity) if ignored else None
            return None if middle is None else Around(layer, ((middle,),), rides=True)
        paths = self._lines.of(entity)
        return Around(layer, paths) if paths else None

    def _fate(self, entity: Any) -> Fate:
        """One the model does not name goes with its layer, or stays: it is as designed."""
        default = Fate.GONE if str(entity.dxf.layer) in self._clear else Fate.STAYS
        return self._fates.get(id(entity), default)

    def elements(
        self, entities: Iterable[Any]
    ) -> tuple[list[tuple[Xy, Fate]], list[tuple[Paths, Fate]]]:
        """The middle of every text of the network and the lines of every symbol."""
        texts: list[tuple[Xy, Fate]] = []
        symbols: list[tuple[Paths, Fate]] = []
        for entity in entities:
            for text in getattr(entity, "attribs", ()):
                if id(text) in self._fates and (middle := _middle(text)) is not None:
                    texts.append((middle, self._fates[id(text)]))
            target = self._target(entity)
            if entity.dxftype() in _TEXTS:
                known = target in _ELEMENTS or id(entity) in self._fates
                if known and (middle := _middle(entity)) is not None:
                    texts.append((middle, self._fate(entity)))
            elif target in POINT_FEATURE_TYPES and (paths := self._lines.of(entity)):
                symbols.append((paths, self._fate(entity)))
        return texts, symbols


class _Lines:
    """What an entity draws; a block is exploded once and placed for each of its inserts."""

    def __init__(self, doc: Any) -> None:
        self._doc = doc
        self._budget = ExplosionBudget()
        self._blocks: dict[str, tuple[Paths, Matrix44] | None] = {}

    def of(self, entity: Any) -> Paths | None:
        if entity.dxftype() != "INSERT" or entity.mcount > 1:
            return drawn_paths(entity, self._budget)
        block = self._block(str(entity.dxf.name))
        if block is None:
            return None
        paths, to_block = block
        try:
            place = to_block @ entity.matrix44()
        except Exception:  # a scale of zero, a broken direction
            return None
        return tuple(_placed(place, path) for path in paths)

    def _block(self, name: str) -> tuple[Paths, Matrix44] | None:
        if name not in self._blocks:
            self._blocks[name] = _guarded(lambda: self._explode(name))
        return self._blocks[name]

    def _explode(self, name: str) -> tuple[Paths, Matrix44] | None:
        plain: Any = factory.new("INSERT", dxfattribs={"name": name}, doc=self._doc)
        paths = drawn_paths(plain, self._budget)
        if paths is None:
            return None
        to_block = plain.matrix44()
        to_block.inverse()
        return paths, to_block


def _placed(place: Matrix44, path: Iterable[Xy]) -> tuple[Xy, ...]:
    return tuple((p.x, p.y) for p in place.transform_vertices([Vec3(x, y) for x, y in path]))


def _guarded[T](work: Callable[[], T | None]) -> T | None:
    try:
        return work()
    except Exception:  # an entity ezdxf only carries along
        return None


def _middle(text: Any) -> Xy | None:
    box = _guarded(lambda: bbox.extents((text,), fast=True))
    if box is None or not box.has_data:
        return None
    return (float(box.center.x), float(box.center.y))
