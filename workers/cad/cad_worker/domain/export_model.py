"""What the API asks the worker to write into a copy of the original drawing (ADR-097). Pure.

Mirror of `DrawingExportModelSchema` (`packages/shared/src/asbuilt/drawing-export.schemas.ts`):
places are project-CRS metres, an entity of the original is named by its handle, everything the
model does not name stays as it is in the file. The API decided what is written and where; this
module holds the parsed model and the presentation rules that need no DXF library (sizes in text
heights, readable angles, the count of a spare text, the layers a certificate clears).
"""

from __future__ import annotations

import json
import math
import re
from collections.abc import Iterable, Sequence
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, ValidationError
from pydantic.alias_generators import to_camel

from cad_worker.domain.asbuilt_drawing import MAX_ABS_COORDINATE, ExportStats
from cad_worker.domain.corrections import (
    MAX_HANDLE_LENGTH,
    FrozenCorrection,
    layer_aliases,
)
from cad_worker.domain.design import FeatureType, Xy

MAX_ITEMS = 100_000  # technical cap of each list
MAX_LINE_POINTS = 100_000

Look = Literal["strong", "faint", "plan", "cancelled", "removed"]
MarkKind = Literal["cancelled", "ring", "connector", "dug_end", "removed"]
# What the original has no layer for: drawn on a layer of the export, dashed (contract
# DRAWING_EXPORT_LAYERS).
OWN_LAYER_LOOKS: frozenset[Look] = frozenset({"plan", "cancelled", "removed"})

# ---------- presentation (not business rules) ----------

FAINT_TRANSPARENCY = 0.65  # 0 = opaque: light on white, still readable on black

# Sizes in heights of the drawing's own texts, so they fit any scale and unit.
STROKE = 0.12  # width of a mark; also of a line with nothing in the drawing to be like
CROSS_HALF = 1.9  # ✕, a little larger than a box
BAR_HALF = 1.0  # the T bar of a رينج, to each side of its single
TICK_HALF = 0.6
DOT_RADIUS = 0.45
SYMBOL_SIZE = 2.0  # the worker's own symbols
DASH, DASH_GAP = 1.2, 0.8
LINE_STEP = 1.6  # from one stacked text line to the next
ROUTE_TEXT_GAP = 0.5  # between a route and the text over it
SYMBOL_HALF = 2.0  # a symbol nothing says the size of
BESIDE_GAP = 0.6


class ExportModelError(ValueError):
    """The frozen model cannot be drawn: unknown format, or not as the contract says."""


Coord = Annotated[float, Field(ge=-MAX_ABS_COORDINATE, le=MAX_ABS_COORDINATE, allow_inf_nan=False)]
Place = tuple[Coord, Coord]
Angle = Annotated[float, Field(allow_inf_nan=False)]
# `FIX-<correction id>` has 40 characters; the contract allows 64.
Handle = Annotated[str, Field(min_length=1, max_length=MAX_HANDLE_LENGTH)]
Layer = Annotated[str, Field(max_length=255)]
Handles = Annotated[tuple[Handle, ...], Field(max_length=MAX_ITEMS)]
Count = Annotated[int, Field(ge=0)]


class _Part(BaseModel):
    model_config = ConfigDict(frozen=True, strict=True, alias_generator=to_camel)


class ExportLine(_Part):
    element_id: UUID
    layer: Layer
    like: Handle | None
    points: Annotated[tuple[Place, ...], Field(min_length=2, max_length=MAX_LINE_POINTS)]
    look: Look


class CopyOf(_Part):
    handles: Annotated[tuple[Handle, ...], Field(min_length=1)]
    at: Place


class ExportSymbol(_Part):
    element_id: UUID
    type: FeatureType
    layer: Layer
    copy_of: CopyOf | None
    at: Place
    look: Look


class ExportMark(_Part):
    element_id: UUID
    kind: MarkKind
    layer: Layer
    like: Handle | None
    at: Place
    angle_rad: Angle
    look: Look


class ExportText(_Part):
    element_id: UUID
    lines: Annotated[
        tuple[Annotated[str, Field(min_length=1, max_length=250)], ...], Field(min_length=1)
    ]
    replaces: tuple[Handle, ...]
    like: Handle | None
    layer: Layer
    at: Place
    angle_rad: Angle
    beside: bool
    look: Look


class SpareCount(_Part):
    handle: Handle
    was: int
    now: int


class ModelStats(_Part):
    design_features: Count
    edited_features: Count
    added_features: Count


class ExportModel(_Part):
    format: Literal[1]
    kind: Literal["asbuilt", "certificate"]
    crs_epsg: int
    clear_layers: Annotated[tuple[Layer, ...], Field(max_length=MAX_ITEMS)]
    keep: Handles
    remove: Handles
    faint: Handles
    counts: Annotated[tuple[SpareCount, ...], Field(max_length=MAX_ITEMS)]
    lines: Annotated[tuple[ExportLine, ...], Field(max_length=MAX_ITEMS)]
    symbols: Annotated[tuple[ExportSymbol, ...], Field(max_length=MAX_ITEMS)]
    marks: Annotated[tuple[ExportMark, ...], Field(max_length=MAX_ITEMS)]
    texts: Annotated[tuple[ExportText, ...], Field(max_length=MAX_ITEMS)]
    stats: ModelStats

    @property
    def export_stats(self) -> ExportStats:
        s = self.stats
        return ExportStats(s.design_features, s.edited_features, s.added_features)


def parse_export_model(raw: object, crs_epsg: int) -> ExportModel:
    """The frozen `asbuilt_exports.model`, in the CRS of its revision. Raises ExportModelError."""
    try:
        model = ExportModel.model_validate_json(json.dumps(raw))
    except ValidationError as exc:
        first = exc.errors(include_url=False, include_input=False)[0]
        place = ".".join(str(part) for part in first["loc"])
        raise ExportModelError(f"{exc.error_count()} error(s); {place}: {first['msg']}") from exc
    if model.crs_epsg != crs_epsg:
        raise ExportModelError(f"model in EPSG:{model.crs_epsg}, revision in EPSG:{crs_epsg}")
    return model


# ---------- rules without a DXF library ----------


def readable_deg(degrees: float) -> float:
    """The same line of writing, never upside down: within (-90, 90]."""
    turned = math.fmod(degrees, 180.0)
    if turned <= -90.0:
        return turned + 180.0
    return turned - 180.0 if turned > 90.0 else turned


def with_count(text: str, was: int, now: int) -> str | None:
    """«SP5(7/3.5)» with its count changed; every other character stays. None when the text does
    not say `was` (as the reading: a count right after «SP»)."""
    changed, found = re.subn(
        rf"(SP\s*)0*{was}(?![0-9.])",
        lambda m: f"{m[1]}{now}",
        text,
        count=1,
        flags=re.IGNORECASE | re.ASCII,
    )
    return changed if found else None


def cleared_layers(
    model: ExportModel, rules: object, corrections: Iterable[FrozenCorrection]
) -> frozenset[str]:
    """The layers whose content goes. A layer that a correction added like one of them, or one of
    them renamed, means the same (ADR-050) unless the mapping has a rule of its own for it."""
    named = frozenset(model.clear_layers)
    ruled = {
        rule.get("layer")
        for rule in (rules if isinstance(rules, list) else [])
        if isinstance(rule, dict) and rule.get("source") == "layer"
    }
    return named | {
        layer
        for layer, like in layer_aliases(corrections).items()
        if like in named and layer not in ruled
    }


def middle_height(heights: Sequence[float]) -> float | None:
    """The median text height; None without a usable one."""
    usable = sorted(h for h in heights if math.isfinite(h) and h > 0)
    return usable[len(usable) // 2] if usable else None


def line_places(own: Sequence[Xy], down: Xy, height: float, count: int) -> list[Xy]:
    """Where `count` text lines go. `own`: the places of the texts they stand for, in their order;
    `down`: the direction (unit) of the next line of writing.

    With as many places as lines each line takes its own; else they are stacked from the first,
    as far apart as the design wrote the first two (a route has one over it and one under it)."""
    if len(own) == count:
        return list(own)
    x, y = own[0]
    step = LINE_STEP * height
    if len(own) > 1:
        apart = (own[1][0] - x) * down[0] + (own[1][1] - y) * down[1]
        if step < apart <= 2 * step:
            step = apart
    return [(x + down[0] * step * i, y + down[1] * step * i) for i in range(count)]
