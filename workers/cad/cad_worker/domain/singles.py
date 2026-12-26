"""The singles (1way routes) of a Secondary: their connectors and where each starts. Pure; metres.

Without connector marks (ADR-041): each end of a single lying within `CONNECTOR_TOUCH_M` of a route
of another known `ways` is a connector (`touching_ends`). Drawn symbols are not used.

With a `connector_mark` rule (ADR-097) the drawn marks say where each single starts
(`read_single_starts`, mirror of `SINGLE_STARTS`; `packages/geo/src/box-paths.ts` follows it back to
the cabinet). First its START END:
- the end that is not at its box (or ring), whichever way the line is drawn. A box takes one single
  and a single one box, nearest pairs first, within `BOX_REACH_M`; a single drawn from one box to
  the next goes after those with one box only, so it gets the box they leave;
- with no box at either end, the end the marks explain best: on a bundle, at the cabinet, on
  another single (the order of the paths; ties: the line's first point).
Then what is at that end, first match wins:
- on a bundle (`CONNECTOR_TOUCH_M`): `bundle_end` when that bundle ends there, `mark` when a mark is
  there, `cabinet` when the line starts at the cabinet itself; else unclear, never guessed;
- `cabinet`: at the cabinet's symbol, with no mark;
- `single`: on another single, which leads back to its own start. Singles that only lean on each
  other lead nowhere: all of them are unclear.
A bundle ENDS where it reaches neither the cabinet nor another bundle: its other end is where it
starts, and a single there needs a mark. Connector and bundle-end marks are one mapping target, so
which of the two is drawn does not change the answer.
"""

from __future__ import annotations

import math
from collections import defaultdict, deque
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Literal

from shapely.geometry import LineString, Point, Polygon

from cad_worker.domain.design import DesignFeatureDraft, FeatureKey, Xy
from cad_worker.domain.design_build import MappingRules
from cad_worker.domain.drawing_checks import ROUTE_NODE_ITEM_M
from cad_worker.domain.nearest import Nearest, tie_ranks

SingleStart = Literal["mark", "bundle_end", "single", "cabinet"]

# Technical tolerances, set on the Al-Fath Secondary (200 singles, 37 bundles, 150 connector and 39
# bundle-end marks), not business rules.
# A single's end lies on a bundle or on another single. The ends on a bundle are 0-0.22 m from it
# and those on a single 0-0.13 m; the next nearest are 1.04-1.05 m from a bundle (five singles drawn
# up to the edge of a bundle-end symbol, not to the bundle).
CONNECTOR_TOUCH_M = 0.5
# Every box centre is 1.28-1.76 m from the end of its single.
BOX_REACH_M = 2.5
# A mark, or the end of the bundle, is at the start of a single. A connector mark is 0-0.89 m from
# the start it belongs to and 2.70 m or more from any other start; two marks are never nearer than
# 3.36 m, so 1 m reaches one mark only. A single at a bundle's end is 0-0.22 m from that end, any
# other start on a bundle 2.47 m or more.
START_PLACE_M = 1.0
# A cabinet is reached within ROUTE_NODE_ITEM_M of what its symbol draws (ADR-082), or within this
# of its point when the drawn area is not kept (`cabinetPointM` of the paths).
CABINET_POINT_M = 8.0

# How well a start explains an end of a single with no box; the paths prefer them in this order.
_RANK: Mapping[SingleStart | None, int] = {
    "mark": 0,
    "bundle_end": 0,
    "cabinet": 1,
    "single": 2,
    None: 3,
}
_Hits = list[list[tuple[float, int]]]


@dataclass(frozen=True, slots=True)
class StartReading:
    start: SingleStart | None  # None: the marks do not say (SINGLE_START_UNCLEAR)
    place: Xy  # the start end of the line

    @property
    def connectors(self) -> int:
        """One connector joins the single to the bundle it starts on."""
        return 1 if self.start in ("mark", "bundle_end") else 0


def one_way_routes(
    features: Sequence[DesignFeatureDraft], rules: MappingRules
) -> list[DesignFeatureDraft]:
    return [f for f in features if f.is_route and rules.ways.get(f.layer) == 1]


def touching_ends(
    singles: Sequence[DesignFeatureDraft],
    features: Sequence[DesignFeatureDraft],
    rules: MappingRules,
) -> dict[FeatureKey, int]:
    """ADR-041, no marks mapped: 1way route -> ends lying on a bundle (0, 1 or 2)."""
    hits = _hits(_lines(_bundles(features, rules)), _ends(singles), CONNECTOR_TOUCH_M)
    return {f.key: bool(hits[2 * n]) + bool(hits[2 * n + 1]) for n, f in enumerate(singles)}


def read_single_starts(
    features: Sequence[DesignFeatureDraft], rules: MappingRules, marks: Sequence[Xy]
) -> dict[FeatureKey, StartReading]:
    """ADR-097, marks mapped: where every 1way route starts (module doc)."""
    singles = one_way_routes(features, rules)
    ends = _ends(singles)
    kinds, leans = _explain(ends, singles, _bundles(features, rules), features, marks)
    at_box = _box_ends(singles, [f for f in features if f.feature_type in ("box", "ring")])
    starts: list[int] = []
    for n in range(len(singles)):
        first, last = 2 * n, 2 * n + 1
        if n in at_box:
            starts.append(last if at_box[n] == 0 else first)
        else:
            starts.append(last if _RANK[kinds[last]] < _RANK[kinds[first]] else first)
    led = _led_back([kinds[e] for e in starts], [leans[e] for e in starts])
    return {
        f.key: StartReading(kinds[e] if led[n] else None, ends[e])
        for n, (f, e) in enumerate(zip(singles, starts, strict=True))
    }


def _bundles(
    features: Sequence[DesignFeatureDraft], rules: MappingRules
) -> list[DesignFeatureDraft]:
    """Routes of another known ways than 1."""
    return [f for f in features if f.is_route and rules.ways.get(f.layer) not in (None, 1)]


def _ends(routes: Sequence[DesignFeatureDraft]) -> list[Xy]:
    """First and last point of every route: route n has the ends 2n and 2n + 1."""
    return [p for f in routes for p in (f.coords[0], f.coords[-1])]


def _lines(routes: Sequence[DesignFeatureDraft]) -> Nearest:
    return Nearest(
        [LineString(f.coords) for f in routes], tie_ranks([f.source_handle for f in routes])
    )


def _hits(near: Nearest, places: Sequence[Xy], reach_m: float) -> _Hits:
    return near.nearest(places, [reach_m] * len(places))


def _box_ends(
    singles: Sequence[DesignFeatureDraft], boxes: Sequence[DesignFeatureDraft]
) -> dict[int, int]:
    """Single -> its end (0 first, 1 last) at its box; singles with no box are left out."""
    points = Nearest(
        [Point(b.coords[0]) for b in boxes], tie_ranks([b.source_handle for b in boxes])
    )
    near = _hits(points, _ends(singles), BOX_REACH_M)
    pairs: list[tuple[bool, float, str, str, int, int, int]] = []
    for n, f in enumerate(singles):
        first, last = near[2 * n], near[2 * n + 1]
        between = bool(first) and bool(last) and first[0][1] != last[0][1]
        for end, hits in enumerate((first, last)):
            for d, b in hits:
                pairs.append((between, d, boxes[b].source_handle, f.source_handle, n, end, b))
    pairs.sort()
    out: dict[int, int] = {}
    taken: set[int] = set()
    for *_, n, end, b in pairs:
        if n not in out and b not in taken:
            out[n] = end
            taken.add(b)
    return out


def _explain(
    places: Sequence[Xy],
    singles: Sequence[DesignFeatureDraft],
    bundles: Sequence[DesignFeatureDraft],
    features: Sequence[DesignFeatureDraft],
    marks: Sequence[Xy],
) -> tuple[list[SingleStart | None], list[list[int]]]:
    """What is at every end of every single, and the other singles it lies on."""
    cabinets = [f for f in features if f.feature_type == "cabinet"]
    bundle_lines, bundle_ends = _lines(bundles), _ends(bundles)
    touched = _hits(bundle_lines, bundle_ends, CONNECTOR_TOUCH_M)
    ending = [
        cabinet is None and all(b == e // 2 for _, b in touched[e])
        for e, cabinet in enumerate(_at_cabinets(bundle_ends, cabinets))
    ]
    on_bundle = _hits(bundle_lines, places, CONNECTOR_TOUCH_M)
    on_single = _hits(_lines(singles), places, CONNECTOR_TOUCH_M)
    marked = _hits(Nearest([Point(m) for m in marks], range(len(marks))), places, START_PLACE_M)
    kinds: list[SingleStart | None] = []
    leans: list[list[int]] = []
    for e, (place, cabinet) in enumerate(zip(places, _at_cabinets(places, cabinets), strict=True)):
        # The ends, of the bundles this end lies on, that are at this very place.
        here = [
            end
            for _, b in on_bundle[e]
            for end in (2 * b, 2 * b + 1)
            if math.dist(place, bundle_ends[end]) <= START_PLACE_M
        ]
        others = [n for _, n in on_single[e] if n != e // 2]
        kind: SingleStart | None = None
        if on_bundle[e]:
            if any(ending[end] for end in here):
                kind = "bundle_end"
            elif marked[e]:
                kind = "mark"
            # Near the point of a cabinet whose drawn area is not kept, a bundle passing by looks
            # the same as one starting there: only the bundle's own start tells them apart.
            elif cabinet == "symbol" or (cabinet == "point" and here):
                kind = "cabinet"
        elif cabinet is not None and not marked[e]:
            kind = "cabinet"
        elif others:
            kind = "single"
        kinds.append(kind)
        leans.append(others)
    return kinds, leans


def _at_cabinets(
    places: Sequence[Xy], cabinets: Sequence[DesignFeatureDraft]
) -> list[Literal["symbol", "point"] | None]:
    """Whether each place reaches a cabinet: what its symbol draws, or its point (no drawn area)."""
    drawn = [Polygon(c.area) for c in cabinets if c.area is not None]
    bare = [Point(c.coords[0]) for c in cabinets if c.area is None]
    symbols = _hits(Nearest(drawn, range(len(drawn))), places, ROUTE_NODE_ITEM_M)
    points = _hits(Nearest(bare, range(len(bare))), places, CABINET_POINT_M)
    return ["symbol" if s else "point" if p else None for s, p in zip(symbols, points, strict=True)]


def _led_back(kinds: Sequence[SingleStart | None], leans: Sequence[Sequence[int]]) -> list[bool]:
    """False for the singles that only lean on each other. One leaning on a single whose own start
    is unclear is fine: the drawing is wrong at that other start, once."""
    leaning: dict[int, list[int]] = defaultdict(list)
    for n, others in enumerate(leans):
        for other in others:
            leaning[other].append(n)
    out = [kind != "single" for kind in kinds]
    queue = deque(n for n, led in enumerate(out) if led)
    while queue:
        for n in leaning[queue.popleft()]:
            if not out[n]:
                out[n] = True
                queue.append(n)
    return out
