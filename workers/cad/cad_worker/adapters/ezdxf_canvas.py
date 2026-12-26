"""A drawing opened to be written into (ADR-097): what the corrections and the export model share.

`Canvas` finds entities by the handle the database knows them by (model space and the attributes of
its inserts; an entity made here, `FIX-<correction id>`, too), makes the layers, line types and
blocks that are missing, and says how an entity looks. The rest of the document is not touched: a
block definition is never edited, a changed copy of it is made for the insert that needs it.

ezdxf has no type information, hence `Any` for entities and documents.
"""

from __future__ import annotations

import math
from collections import Counter
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from typing import Any

from ezdxf import colors
from ezdxf.entities.copy import CopySettings, CopyStrategy
from ezdxf.lldxf.validator import is_valid_layer_name

from cad_worker.adapters.ezdxf_writer import TEXT_FONT, TEXT_STYLE
from cad_worker.domain.asbuilt_drawing import INVALID_LAYER_PREFIX, layer_name_problem
from cad_worker.domain.export_model import FAINT_TRANSPARENCY
from cad_worker.domain.text_decoder import TextDecoder

BYBLOCK, BYLAYER = 0, 256
LINEWEIGHT_BYLAYER, LINEWEIGHT_DEFAULT = -1, -3
NEW_LAYER_COLOR = 7
LINETYPE_THROUGH_VERTICES = 128  # LWPOLYLINE flag: dashes run on past the vertices
MAX_WARNING_ITEMS = 20

# A copy has a life of its own: no link to the dynamic block, field or program data of its source.
_COPY = CopyStrategy(CopySettings(copy_extension_dict=False, copy_appdata=False, copy_xdata=False))


@dataclass(frozen=True, slots=True)
class Pen:
    """How a line is drawn; the defaults are «as its layer»."""

    color: int = BYLAYER
    true_color: int | None = None
    linetype: str = "BYLAYER"
    ltscale: float = 1.0
    lineweight: int = LINEWEIGHT_BYLAYER
    width: float | None = None  # None: there is no entity to take it from

    def attribs(self) -> dict[str, object]:
        out: dict[str, object] = {
            "color": self.color,
            "linetype": self.linetype,
            "ltscale": self.ltscale,
            "lineweight": self.lineweight,
        }
        if self.true_color is not None:
            out["true_color"] = self.true_color
        return out


class Warnings:
    """Counted by code, with the first handles (or kinds of correction) it is about."""

    def __init__(self) -> None:
        self._count: Counter[str] = Counter()
        self._about: dict[tuple[str, str], list[str]] = {}

    def add(self, code: str, *, handle: str | None = None, kind: str | None = None) -> None:
        self._count[code] += 1
        for key, value in (("handles", handle), ("kinds", kind)):
            if value is None:
                continue
            kept = self._about.setdefault((code, key), [])
            if len(kept) < MAX_WARNING_ITEMS and value not in kept:
                kept.append(value)

    def to_json(self) -> tuple[dict[str, object], ...]:
        out: list[dict[str, object]] = []
        for code, count in sorted(self._count.items()):
            about = {key: kept for (of, key), kept in self._about.items() if of == code}
            out.append({"code": code, "count": count, **about})
        return tuple(out)


def copy_of(entity: Any) -> Any:
    """An unbound copy (`add` binds it). Raises an ezdxf error for a type it cannot copy."""
    copy = entity.copy(_COPY)
    if hasattr(copy, "remove_association"):  # a hatch of its own, not of the source's boundary
        copy.remove_association()
    return copy


class Canvas:
    def __init__(self, doc: Any) -> None:
        if doc.dxfversion < "AC1018":  # transparency and true colours need R2004
            doc.dxfversion = "R2018"
        self.doc = doc
        self.msp = doc.modelspace()
        self.warnings = Warnings()
        self._decoder = TextDecoder()
        self._items: dict[str, list[Any]] = {}
        self._parent: dict[str, Any] = {}  # handle of an attribute -> its insert
        self._layers: dict[str, str] = {}
        self._variants: dict[tuple[str, str | None], str] = {}
        for entity in self.msp:
            self._items[str(entity.dxf.handle)] = [entity]
            self._know_attributes(entity)

    def _know_attributes(self, entity: Any) -> None:
        for attribute in getattr(entity, "attribs", ()):
            handle = str(attribute.dxf.handle)
            self._items[handle] = [attribute]
            self._parent[handle] = entity

    # ---------- entities ----------

    def find(self, handle: str) -> list[Any]:
        """The entities a handle names now; [] when there is none (any more)."""
        return [e for e in self._items.get(handle, ()) if e.is_alive]

    def entities(self) -> list[Any]:
        """The model space now."""
        return [e for e in self.msp if e.is_alive]

    def add(self, entity: Any, handle: str | None = None) -> Any:
        """Puts a new entity (or a copy) into the model space, known as `handle`."""
        if entity.dxf.handle is None:
            self.msp.add_entity(entity)
        self._know_attributes(entity)
        if handle is not None:
            self._items.setdefault(handle, []).append(entity)
        return entity

    def rename(self, old: str, entity: Any) -> None:
        """`old` names `entity` from now on (a curve drawn again under its own handle)."""
        self._items[old] = [entity]

    def erase(self, entity: Any) -> None:
        if not entity.is_alive:
            return
        parent = self._parent.pop(str(entity.dxf.handle), None)
        if parent is not None and parent.is_alive:
            parent.attribs.remove(entity)
        entity.destroy()

    # ---------- layers, line types, styles ----------

    def layer(self, name: str, like: str | None = None) -> str:
        """The layer to draw on: the file's own, else a new one (a name AutoCAD would refuse
        becomes `INVALID_LAYER_<n>`, as in the other exports)."""
        table = self.doc.layers
        if name in table:
            return str(table.get(name).dxf.name)
        known = self._layers.get(name)
        if known is not None:
            return known
        safe = name
        if layer_name_problem(name, lambda n: bool(is_valid_layer_name(n))) is not None:
            safe = self._unused(INVALID_LAYER_PREFIX, table)
            self.warnings.add("INVALID_LAYER_NAME")
        source = table.get(like) if like is not None and like in table else None
        added = table.add(safe, color=NEW_LAYER_COLOR if source is None else abs(source.color))
        if source is not None:
            for key in ("true_color", "linetype", "lineweight"):
                if source.dxf.hasattr(key):
                    added.dxf.set(key, source.dxf.get(key))
        self._layers[name] = safe
        return safe

    @staticmethod
    def _unused(prefix: str, table: Any) -> str:
        n = 1
        while f"{prefix}{n}" in table:
            n += 1
        return f"{prefix}{n}"

    def linetype(self, name: str, strokes: Iterable[float]) -> str:
        """The line type `name` with these dashes (gaps negative) in drawing units, whatever the
        drawing's own $LTSCALE is; one of that name in the file is used as it is."""
        if name not in self.doc.linetypes:
            scale = float(self.doc.header.get("$LTSCALE", 1.0))
            unit = 1.0 / scale if math.isfinite(scale) and scale > 0 else 1.0
            parts = [s * unit for s in strokes]
            self.doc.linetypes.add(name, pattern=[sum(abs(p) for p in parts), *parts])
        return name

    def font_style(self, style: str, text: str) -> str:
        """`style`, unless its font cannot show `text`: the old Arabic SHX fonts draw Latin
        letters as Arabic ones, and an SHX font has no Unicode Arabic."""
        styles = self.doc.styles
        font = str(styles.get(style).dxf.get("font", "")) if style in styles else ""
        shx = not font.lower().endswith((".ttf", ".ttc", ".otf"))
        if style in styles and not (
            self._decoder.is_legacy_font(font) or (shx and not text.isascii())
        ):
            return style
        if TEXT_STYLE not in styles:
            styles.add(TEXT_STYLE, font=TEXT_FONT)
        return TEXT_STYLE

    def readable(self, text: str, style: str) -> str | None:
        """What an old text says, as the reader reads it."""
        styles = self.doc.styles
        font = str(styles.get(style).dxf.get("font", "")) if style in styles else None
        return self._decoder.decode(text, font).text

    # ---------- how an entity looks ----------

    def _of_layer(self, entity: Any, layer: str) -> dict[str, object]:
        """What the entity takes from `layer` («ByLayer»), as values of its own."""
        if layer not in self.doc.layers:
            return {}
        source = self.doc.layers.get(layer)
        out: dict[str, object] = {}
        if entity.dxf.get("color", BYLAYER) == BYLAYER and not entity.dxf.hasattr("true_color"):
            out["color"] = abs(int(source.color))
            if source.dxf.hasattr("true_color"):
                out["true_color"] = source.dxf.true_color
        if str(entity.dxf.get("linetype", "BYLAYER")).upper() == "BYLAYER":
            out["linetype"] = str(source.dxf.get("linetype", "Continuous"))
        if entity.dxf.get("lineweight", LINEWEIGHT_BYLAYER) == LINEWEIGHT_BYLAYER:
            out["lineweight"] = int(source.dxf.get("lineweight", LINEWEIGHT_DEFAULT))
        return out

    def move_to_layer(self, entity: Any, layer: str, *, keep_look: bool = False) -> None:
        """With `keep_look` it looks there as it did on its own layer, whatever the new one is."""
        own = str(entity.dxf.layer)
        if own.casefold() == layer.casefold():
            return
        if keep_look:
            if entity.dxftype() == "INSERT":
                self.use_block(entity, self._variant(str(entity.dxf.name), own))
            for key, value in self._of_layer(entity, own).items():
                entity.dxf.set(key, value)
        entity.dxf.layer = layer
        for attribute in getattr(entity, "attribs", ()):
            self.move_to_layer(attribute, layer, keep_look=keep_look)

    def pen(self, entity: Any | None, layer: str) -> Pen:
        """How a line on `layer` looks when it is drawn like `entity` is on its own layer."""
        if entity is None:
            return Pen()
        own = str(entity.dxf.layer)
        values = {key: entity.dxf.get(key) for key in ("color", "true_color", "linetype")}
        values["lineweight"] = entity.dxf.get("lineweight")
        if own.casefold() != layer.casefold():
            values.update(self._of_layer(entity, own))
        plain = Pen()
        return Pen(
            color=plain.color if values["color"] is None else int(values["color"]),
            true_color=values["true_color"],
            linetype=values["linetype"] or plain.linetype,
            ltscale=float(entity.dxf.get("ltscale", 1.0)),
            lineweight=plain.lineweight
            if values["lineweight"] is None
            else int(values["lineweight"]),
            width=_width(entity),
        )

    def fade(self, entity: Any) -> None:
        """Transparent. An insert's own transparency reaches only the parts of its block that say
        «ByBlock», which almost none do: it gets a copy of the block whose parts are transparent."""
        if entity.dxftype() == "INSERT":
            self.use_block(entity, self._variant(str(entity.dxf.name), None))
            for attribute in entity.attribs:
                attribute.transparency = FAINT_TRANSPARENCY
        entity.transparency = FAINT_TRANSPARENCY

    # ---------- changed copies of blocks ----------

    @staticmethod
    def use_block(insert: Any, name: str) -> None:
        """The insert shows block `name`: no longer a state of the dynamic block it came from."""
        if insert.dxf.name != name:
            insert.dxf.name = name
            if insert.has_extension_dict:
                insert.get_extension_dict().discard("AcDbBlockRepresentation")

    def _variant(self, name: str, pin: str | None) -> str:
        """The name of a copy of block `name`, made once. `pin` None: every part transparent.
        Else every part goes to layer 0 (so it follows the layer of the insert) and keeps the look
        it has in an insert on layer `pin`."""

        def change(part: Any) -> None:
            if pin is None:
                self.fade(part)
                return
            layer = str(part.dxf.layer)
            shown = pin if layer == "0" else layer
            if part.dxftype() == "INSERT":
                self.use_block(part, self._variant(str(part.dxf.name), shown))
            for key, value in self._of_layer(part, shown).items():
                part.dxf.set(key, value)
            part.dxf.layer = "0"

        return self.block_with(name, "FAINT" if pin is None else f"ON {pin}", change)

    def block_with(self, name: str, key: str, change: Callable[[Any], None]) -> str:
        """The name of a copy of block `name` with `change` done to every part; made once per
        `key`. A block that cannot be copied stays as it is (warning `BLOCK_NOT_CHANGED`)."""
        known = self._variants.get((name.casefold(), key))
        if known is not None:
            return known
        blocks = self.doc.blocks
        source = blocks.get(name)
        copies: list[Any] = []
        try:
            if source is None or source.block.is_xref or source.block.is_xref_overlay:
                raise ValueError("not a block of this drawing")
            copies = [copy_of(part) for part in source.entities_in_redraw_order()]
        except Exception:  # every kind of entity ezdxf only carries along
            self.warnings.add("BLOCK_NOT_CHANGED")
            self._variants[(name.casefold(), key)] = name
            return name
        new = self._unused(f"{name.lstrip('*')[:200]}_ASBUILT_", blocks)
        self._variants[(name.casefold(), key)] = new
        target = blocks.new(new, base_point=source.base_point)
        target.block_record.dxf.units = source.block_record.dxf.get("units", 0)
        for part in copies:
            target.add_entity(part)
            change(part)
        return new

    # ---------- the end ----------

    def finish(self) -> None:
        """Takes what was erased out of the document, with every reference to it."""
        self.msp.purge()
        self.doc.entitydb.purge()
        database = self.doc.entitydb
        for entity in self.msp:
            if entity.dxftype() == "HATCH" and any(
                handle not in database
                for path in entity.paths
                for handle in path.source_boundary_objects
            ):
                entity.remove_association()
        try:
            self.msp.get_sortents_table(create=False).remove_invalid_handles()
        except Exception:  # no draw order table
            return


def _width(entity: Any) -> float:
    kind = entity.dxftype()
    if kind == "LWPOLYLINE":
        width = float(entity.dxf.get("const_width", 0.0))
        points = entity.get_points("se") if width == 0 and entity.has_width else ()
        return max([width, *(float(max(p)) for p in points)])
    if kind == "POLYLINE":
        return float(entity.dxf.get("default_start_width", 0.0))
    return 0.0


def nearest_aci(true_color: int) -> int:
    """The colour index a program without true colours shows for this one."""
    rgb = colors.int2rgb(true_color)

    def apart(index: int) -> int:
        return int(sum((a - b) ** 2 for a, b in zip(colors.aci2rgb(index), rgb, strict=True)))

    return min(range(1, 256), key=apart)
