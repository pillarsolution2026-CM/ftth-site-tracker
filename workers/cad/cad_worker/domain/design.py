"""Design feature value objects (ADR-017). Pure: no I/O, coordinates in metres (revision CRS).

Mirror of `packages/shared/src/design/feature-types.ts`.
"""

from __future__ import annotations

import itertools
import math
from collections.abc import Mapping
from dataclasses import dataclass, field
from decimal import ROUND_HALF_UP, Decimal
from typing import Literal

FeatureType = Literal["route", "box", "hhi", "joint", "mh", "cabinet", "ring"]
FEATURE_TYPES: tuple[FeatureType, ...] = ("route", "box", "hhi", "joint", "mh", "cabinet", "ring")
POINT_FEATURE_TYPES: frozenset[str] = frozenset({"box", "hhi", "joint", "mh", "cabinet", "ring"})
CABINET_ROLES: frozenset[str] = frozenset({"main", "sub"})
ITEM_STATUSES: frozenset[str] = frozenset({"new", "existing"})
MAX_KIND_LENGTH = 64
SourceKind = Literal["curve", "insert", "text"]
Xy = tuple[float, float]
# Unique within a revision (`design_features_handle_key`), stable while the drawing is unchanged.
FeatureKey = tuple[SourceKind, str]

_MILLIMETRE = Decimal("0.001")


def metres3(value: float) -> Decimal:
    """Metres as an exact decimal with 3 places (numeric(…, 3) columns), half away from zero.

    Built from the float's exact binary value, so no `str(float)` formatting decides a digit.
    """
    return Decimal(value).quantize(_MILLIMETRE, rounding=ROUND_HALF_UP) + 0  # +0 drops "-0.000"


def polyline_length(coords: tuple[Xy, ...]) -> float:
    return sum(math.dist(a, b) for a, b in itertools.pairwise(coords))


@dataclass(frozen=True, slots=True)
class DesignFeatureDraft:
    """One feature built from one drawing entity (curve, insert or text)."""

    feature_type: FeatureType
    layer: str
    block_name: str | None
    source_kind: SourceKind
    source_handle: str
    # Routes: the polyline; points: a single position. Metres in the revision CRS.
    coords: tuple[Xy, ...]
    attrs: Mapping[str, object] = field(default_factory=dict)
    code: str | None = None
    # ADR-082: a point item's drawn rectangle (corners, metres in the revision CRS): a route end
    # within ROUTE_NODE_ITEM_M of it ends at the item. None for routes and items without one.
    area: tuple[Xy, ...] | None = None

    @property
    def key(self) -> FeatureKey:
        return (self.source_kind, self.source_handle)

    @property
    def is_route(self) -> bool:
        return self.feature_type == "route"


def item_distance(p: Xy, item: DesignFeatureDraft) -> float:
    """How far a point is from a point item (ADR-082): from its drawn rectangle when it keeps
    one, else from its position."""
    if item.area is not None:
        return distance_to_area(p, item.area)
    return math.dist(p, item.coords[0])


def distance_to_area(p: Xy, ring: tuple[Xy, ...]) -> float:
    """Distance from a point to a closed polygon given by its corners: 0 inside or on it."""
    inside = False
    for (ax, ay), (bx, by) in zip(ring, (*ring[1:], ring[0]), strict=True):
        if (ay > p[1]) != (by > p[1]) and p[0] < (bx - ax) * (p[1] - ay) / (by - ay) + ax:
            inside = not inside
    if inside:
        return 0.0
    return min(_segment_distance(p, a, b) for a, b in zip(ring, (*ring[1:], ring[0]), strict=True))


def _segment_distance(p: Xy, a: Xy, b: Xy) -> float:
    dx, dy = b[0] - a[0], b[1] - a[1]
    length_sq = dx * dx + dy * dy
    if length_sq == 0:
        return math.dist(p, a)
    t = max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length_sq))
    return math.dist(p, (a[0] + t * dx, a[1] + t * dy))
