"""Extraction value objects. Coordinates are drawing units (SRID 0); no I/O, no ezdxf."""

from __future__ import annotations

import math
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Literal

Xyz = tuple[float, float, float]

# HATCH = the hatch's outer boundary, closed (ADR-033).
CurveType = Literal["LINE", "LWPOLYLINE", "POLYLINE", "ARC", "CIRCLE", "SPLINE", "HATCH"]
SkipReason = Literal["unsupported", "degenerate", "proxy", "error"]
WarningCode = Literal[
    "DWG_CONVERTED",
    "DXF_RECOVERED",
    "UNSUPPORTED_ENTITY",
    "PROXY_ENTITY",
    "XREF_NOT_RESOLVED",
    "MISSING_FONT",
    "UNREADABLE_TEXT",
    "UNITS_UNSPECIFIED",
    "EMPTY_MODELSPACE",
    "CURVE_APPROXIMATED",
    # A block's base point lies far from what it draws (params: block); placed where it draws.
    "INSERT_BASE_FAR",
    # `$INSUNITS` declares a unit that disagrees with the CRS detected from the extents (ADR-018).
    "UNITS_CRS_MISMATCH",
]


@dataclass(frozen=True, slots=True)
class LayerDef:
    name: str
    aci_color: int
    true_color: int | None
    linetype: str | None
    is_on: bool
    is_frozen: bool
    is_locked: bool


@dataclass(frozen=True, slots=True)
class Attribute:
    tag: str
    raw_value: str
    value: str
    readable: bool


@dataclass(frozen=True, slots=True)
class InsertRow:
    handle: str
    layer: str
    block_name: str
    position: Xyz
    rotation: float
    scale: Xyz
    aci_color: int
    attributes: tuple[Attribute, ...] = ()
    # Centre of the drawn block, the symbol's position (ADR-032); None when nothing is drawn.
    centre: Xyz | None = None
    # (min x, min y, max x, max y) of what the block draws, attributes left out (ADR-082); None
    # when nothing is drawn, the symbol is too complex, or the box has no width or no height.
    drawn_box: tuple[float, float, float, float] | None = None
    # Shape of the drawn symbol (ADR-043, `domain/box_shapes.py`) and its normalized preview
    # (`BoxShapePreview` JSON, shared between inserts of one shape); None when not read.
    shape_signature: str | None = None
    shape_preview: Mapping[str, object] | None = field(default=None, compare=False)
    # The symbol used up its explosion budget (shape not read, insertion point as position).
    too_complex: bool = False
    # The block's base point lies far from what it draws (`base_point_is_far`): the symbol is
    # placed at `centre`, and the file warns INSERT_BASE_FAR so the owner can fix it in CAD.
    base_far: bool = False


# A base point this far from the drawn symbol is a CAD mistake, not a design choice: at least
# BASE_FAR_MIN drawing units and BASE_FAR_FACTOR times the symbol's size (a 17 m handhole drawn
# with its base point 5,000 km away; a normal block keeps it on or next to what it draws).
BASE_FAR_MIN = 50.0
BASE_FAR_FACTOR = 20.0


def base_point_is_far(position: Xyz, centre: Xyz, size: float) -> bool:
    distance = math.hypot(position[0] - centre[0], position[1] - centre[1])
    return distance > max(BASE_FAR_MIN, BASE_FAR_FACTOR * size)


@dataclass(frozen=True, slots=True)
class TextRow:
    handle: str
    kind: Literal["text", "mtext"]
    layer: str
    position: Xyz
    height: float
    rotation: float
    raw_text: str
    text: str
    readable: bool
    style: str | None
    font: str | None
    aci_color: int


@dataclass(frozen=True, slots=True)
class CurveRow:
    handle: str
    entity_type: CurveType
    layer: str
    points: tuple[Xyz, ...]
    is_closed: bool
    flatten_tolerance: float | None
    aci_color: int


@dataclass(frozen=True, slots=True)
class SkippedEntity:
    """A model-space entity that produced no row; it still counts in the layer statistics."""

    layer: str
    dxf_type: str
    reason: SkipReason
    handle: str = ""


Feature = InsertRow | TextRow | CurveRow | SkippedEntity


@dataclass(frozen=True, slots=True)
class DrawingMeta:
    dxf_version: str | None
    ins_units: int | None
    layers: tuple[LayerDef, ...]
    recover_fixes: int = 0
    recover_errors: int = 0
    xref_blocks: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class LayerRow:
    definition: LayerDef
    entity_counts: dict[str, int] = field(default_factory=dict)

    @property
    def entity_total(self) -> int:
        return sum(self.entity_counts.values())


@dataclass(frozen=True, slots=True)
class CadWarning:
    code: WarningCode
    count: int = 1
    params: dict[str, str | int | float] | None = None

    def to_json(self) -> dict[str, object]:
        out: dict[str, object] = {"code": self.code, "count": self.count}
        if self.params:
            out["params"] = self.params
        return out
