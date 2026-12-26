"""ADR-097: where every single (1way) of a Secondary starts, from the drawn connector marks.

One 12way bundle runs 100 m from the cabinet's symbol to its end; boxes stand above it. Marks are
blocks on layer CONN or lines and circles on it, or block END on any layer.
"""

from __future__ import annotations

import time
import uuid
from collections.abc import Mapping, Sequence
from dataclasses import replace

import pytest

from cad_worker.application.build_revision import compose_design
from cad_worker.domain.corrections import apply_corrections, dismissed_places, parse_corrections
from cad_worker.domain.design_build import DrawingData, SourceCurve, SourceInsert, build_features
from cad_worker.domain.placement import make_placer, parse_placement, unit_placer
from cad_worker.domain.role_reading import reading_totals
from cad_worker.domain.text_roles import DrawingKind
from tests.support.reading_scenes import (
    SECONDARY_RULES,
    compose,
    insert,
    line,
    problems_of,
    read,
    rules_of,
    secondary_drawing,
)

Xy = tuple[float, float]
MARK_LAYER: dict[str, object] = {"source": "layer", "layer": "CONN", "target": "connector_mark"}
MARK_BLOCK: dict[str, object] = {"source": "block", "block": "END", "target": "connector_mark"}
MARKED = [*SECONDARY_RULES, MARK_LAYER, MARK_BLOCK]

BUNDLE = line("R12", "12way", (0, 0), (100, 0))
CABINET = replace(insert("CAB", "sub", (-3, 0)), area=((-6, -3), (0, -3), (0, 3), (-6, 3)))


def single(handle: str, start: Xy, box: Xy, reverse: bool = False) -> SourceCurve:
    """A 1way from its start to 1.3 m under its box."""
    points = (start, (box[0], box[1] - 1.3))
    return line(handle, "1way", *(reversed(points) if reverse else points))


def scene(
    singles: Sequence[SourceCurve],
    boxes: Sequence[Xy],
    marks: Sequence[SourceInsert | SourceCurve] = (),
    *,
    bundles: Sequence[SourceCurve] = (BUNDLE,),
    cabinet: SourceInsert = CABINET,
) -> DrawingData:
    return DrawingData(
        (*bundles, *singles, *(m for m in marks if isinstance(m, SourceCurve))),
        (
            cabinet,
            *(insert(f"B{n}", "BOX", xy) for n, xy in enumerate(boxes)),
            *(m for m in marks if isinstance(m, SourceInsert)),
        ),
        (),
    )


def starts(
    drawing: DrawingData, rules: Sequence[Mapping[str, object]] = MARKED
) -> dict[str, object]:
    reading, features = read(drawing, rules, "secondary")
    return {
        f.source_handle: reading.reading_of(f.key).get("start", "absent")
        for f in features
        if f.is_route and f.layer == "1way"
    }


def unclear(drawing: DrawingData) -> list[tuple[object, ...]]:
    found = problems_of(compose(drawing, MARKED, "secondary")).get("SINGLE_START_UNCLEAR", [])
    return [(p["handle"], p["x"], p["y"], p["layer"], p["params"]) for p in found]


# ---------- the four starts ----------


@pytest.mark.parametrize("reverse", [False, True])
def test_every_kind_of_start_whichever_way_the_line_is_drawn(reverse: bool) -> None:
    drawing = scene(
        [
            single("MARK", (40, 0), (40, 20), reverse),
            single("END", (100, 0), (110, 20), reverse),
            single("SHARED", (40, 10), (60, 20), reverse),
            single("DIRECT", (-3, 3), (-3, 20), reverse),
            single("UNCLEAR", (70, 0), (80, 20), reverse),
        ],
        [(40, 20), (110, 20), (60, 20), (-3, 20), (80, 20)],
        [insert("M1", "CONN", (40, 0))],
    )
    assert starts(drawing) == {
        "MARK": "mark",
        "END": "bundle_end",
        "SHARED": "single",
        "DIRECT": "cabinet",
        "UNCLEAR": None,
    }
    # The place is the start, on the bundle: never the end at the box.
    assert unclear(drawing) == [("UNCLEAR", 70, 0, "1way", {"featureHandle": "UNCLEAR"})]


@pytest.mark.parametrize(
    "mark",
    [
        insert("M", "CONN", (40.5, 0)),
        insert("M", "anywhere", (40.5, 0), "END"),
        line("M", "CONN", (40.5, -0.3), (40.5, 0.3)),
        SourceCurve("M", "CONN", ((40.2, 0), (40.5, 0.3), (40.8, 0), (40.5, -0.3)), True, "CIRCLE"),
        line("M", "CONN", (40.2, -0.3), (40.8, 0.3), (40.8, -0.3), (40.2, 0.3)),
    ],
    ids=["block on the layer", "block rule", "line", "circle", "polyline"],
)
def test_a_mark_is_a_block_or_whatever_is_drawn_on_its_layer(
    mark: SourceInsert | SourceCurve,
) -> None:
    drawing = scene([single("S", (40, 0), (40, 20))], [(40, 20)], [mark])
    assert starts(drawing) == {"S": "mark"}
    # Never a feature, never background, never a problem of its own.
    built = build_features(drawing, rules_of(MARKED), unit_placer(1.0))
    assert "M" not in {f.source_handle for f in built.features}
    assert built.background.curve_layers == frozenset() == built.background.insert_handles
    assert built.connector_marks == ((40.5, 0),)
    marked, bare = (
        problems_of(compose(d, MARKED, "secondary"))
        for d in (drawing, scene([single("S", (40, 0), (40, 20))], [(40, 20)]))
    )
    assert set(bare) - set(marked) == {"SINGLE_START_UNCLEAR"} and set(marked) <= set(bare)


def test_a_mark_away_from_the_start_is_not_its_mark() -> None:
    drawing = scene(
        [single("NEAR", (40, 0), (40, 20)), single("FAR", (60, 0), (60, 20))],
        [(40, 20), (60, 20)],
        [insert("M1", "CONN", (41, 0)), insert("M2", "CONN", (61.01, 0))],
    )
    assert starts(drawing) == {"NEAR": "mark", "FAR": None}


def test_a_start_off_the_bundle_is_unclear_even_beside_a_mark() -> None:
    """The five of the Al-Fath Secondary: drawn up to the edge of the bundle-end symbol."""
    drawing = scene(
        [single("ON", (40, 0.5), (40, 20)), single("OFF", (101.05, 0), (110, 20))],
        [(40, 20), (110, 20)],
        [insert("M1", "CONN", (40, 0)), insert("M2", "CONN", (100.5, 0))],
    )
    assert starts(drawing) == {"ON": "mark", "OFF": None}
    assert unclear(drawing) == [("OFF", 101.05, 0, "1way", {"featureHandle": "OFF"})]


# ---------- ends of bundles ----------


def test_where_a_bundle_leaves_another_or_the_cabinet_is_not_its_end() -> None:
    branch = line("R12B", "12way", (50, 0), (50, -40))
    drawing = scene(
        [
            single("ORIGIN", (50, 0), (50, 20)),
            single("BRANCH-END", (50, -40), (60, -20)),
            single("END", (100, 0), (100, 20)),
        ],
        [(50, 20), (60, -20), (100, 20)],
        bundles=[BUNDLE, branch],
    )
    assert starts(drawing) == {"ORIGIN": None, "BRANCH-END": "bundle_end", "END": "bundle_end"}


def test_a_bundle_end_needs_no_mark_and_keeps_its_name_with_one() -> None:
    drop = [single("END", (100, 0), (100, 20))]
    assert starts(scene(drop, [(100, 20)])) == {"END": "bundle_end"}
    marked = scene(drop, [(100, 20)], [insert("M", "layer 0", (100, 0), "END")])
    assert starts(marked) == {"END": "bundle_end"}


# ---------- the cabinet ----------


def test_a_single_from_the_cabinet_beside_the_bundle_is_direct_unless_marked() -> None:
    drop = [single("S", (0.5, 0), (5, 20))]
    assert starts(scene(drop, [(5, 20)])) == {"S": "cabinet"}
    assert starts(scene(drop, [(5, 20)], [insert("M", "CONN", (0.5, 0))])) == {"S": "mark"}


def test_a_cabinet_with_no_drawn_area_is_reached_near_its_point() -> None:
    """Such a drawing does not say how far the symbol goes: on a bundle passing near the point only
    the bundle's own start is the cabinet, the rest is not guessed."""
    bare = replace(CABINET, area=None)
    singles = [
        single("AT", (0, 0.2), (0, 20)),
        single("PASSING", (4, 0), (10, 20)),
        single("DIRECT", (-3, 6), (-3, 30)),
        single("FAR", (-12, 0), (-20, 30)),
    ]
    boxes = [(0.0, 20.0), (10.0, 20.0), (-3.0, 30.0), (-20.0, 30.0)]
    assert starts(scene(singles, boxes, cabinet=bare)) == {
        "AT": "cabinet",
        "PASSING": None,
        "DIRECT": "cabinet",
        "FAR": None,
    }


# ---------- singles on singles ----------


def test_singles_that_only_lean_on_each_other_are_all_unclear() -> None:
    drawing = scene(
        [single("A", (30, 40), (30, 60)), single("B", (30.2, 40), (40, 60))],
        [(30, 60), (40, 60)],
    )
    assert starts(drawing) == {"A": None, "B": None}
    assert [p[0] for p in unclear(drawing)] == ["A", "B"]


def test_two_singles_from_one_point_of_a_third_share_its_way() -> None:
    drawing = scene(
        [
            single("ROOT", (40, 0), (40, 40)),
            single("A", (40, 20), (30, 40)),
            single("B", (40, 20), (50, 40)),
        ],
        [(40, 40), (30, 40), (50, 40)],
        [insert("M", "CONN", (40, 0))],
    )
    assert starts(drawing) == {"ROOT": "mark", "A": "single", "B": "single"}


def test_only_the_single_with_the_wrong_start_is_reported() -> None:
    drawing = scene(
        [single("ROOT", (40, 0), (40, 40)), single("A", (40, 20), (30, 40))],
        [(40, 40), (30, 40)],
    )
    assert starts(drawing) == {"ROOT": None, "A": "single"}
    assert [p[0] for p in unclear(drawing)] == ["ROOT"]


def test_two_singles_at_one_unmarked_point_of_a_bundle_are_not_sharing() -> None:
    drawing = scene(
        [single("A", (40, 0), (30, 20)), single("B", (40, 0), (50, 20))], [(30, 20), (50, 20)]
    )
    assert starts(drawing) == {"A": None, "B": None}


@pytest.mark.parametrize("names", [("S1", "S2"), ("S2", "S1")])
def test_a_single_from_one_box_to_the_next_starts_at_the_box_it_leaves(
    names: tuple[str, str],
) -> None:
    first, second = names
    chain = line(second, "1way", (40, 18.7), (60, 18.7))
    drawing = scene(
        [single(first, (40, 0), (40, 20)), chain],
        [(40, 20), (60, 20)],
        [insert("M", "CONN", (40, 0))],
    )
    assert starts(drawing) == {first: "mark", second: "single"}


# ---------- no box, a ring ----------


@pytest.mark.parametrize("reverse", [False, True])
def test_a_single_with_no_box_starts_at_the_end_the_marks_explain(reverse: bool) -> None:
    points: tuple[Xy, Xy] = ((40, 0), (40, 20))
    stub = line("S", "1way", *(reversed(points) if reverse else points))
    assert starts(scene([stub], [], [insert("M", "CONN", (40, 0))])) == {"S": "mark"}


def test_a_ring_is_the_far_end_like_a_box() -> None:
    rules: list[dict[str, object]] = [
        *MARKED,
        {"source": "layer", "layer": "RING", "target": "ring"},
    ]
    # The ring stands on the bundle's end too: without it that end would explain the line.
    drawing = scene([line("S", "1way", (100, 0), (40, 0))], [], [insert("M", "CONN", (40, 0))])
    with_ring = replace(drawing, inserts=(*drawing.inserts, insert("RI", "RING", (100, 0))))
    assert starts(drawing, rules) == {"S": "bundle_end"}
    assert starts(with_ring, rules) == {"S": "mark"}


# ---------- connectors, and mappings without marks ----------


def test_connectors_are_the_singles_that_start_on_a_bundle_at_a_mark_or_its_end() -> None:
    drawing = scene(
        [
            single("MARK", (40, 0), (40, 20)),
            single("END", (100, 0), (110, 20)),
            single("SHARED", (40, 10), (60, 20)),
            single("DIRECT", (-3, 3), (-3, 20)),
            single("UNCLEAR", (70, 0), (80, 20)),
        ],
        [(40, 20), (110, 20), (60, 20), (-3, 20), (80, 20)],
        [insert("M1", "CONN", (40, 0))],
    )

    def connectors(rules: Sequence[Mapping[str, object]]) -> tuple[dict[str, object], object]:
        reading, features = read(drawing, rules, "secondary")
        each = {f.source_handle: reading.reading_of(f.key).get("connectors") for f in features}
        return {k: v for k, v in each.items() if v}, reading_totals(reading, features)["connectors"]

    assert connectors(MARKED) == ({"MARK": 1, "END": 1}, [{"ductSize": None, "count": 2}])
    # Without the marks: every end on a bundle, as ADR-041.
    assert connectors(SECONDARY_RULES) == (
        {"MARK": 1, "END": 1, "UNCLEAR": 1},
        [{"ductSize": None, "count": 3}],
    )


def test_a_mapping_without_a_mark_rule_reads_exactly_as_before() -> None:
    drawing = secondary_drawing()
    marks = (insert("M1", "CONN", (50, 0)), insert("M2", "CONN", (52, 0)))
    drawn = replace(drawing, inserts=(*drawing.inserts, *marks))
    ignored = [*SECONDARY_RULES, {**MARK_LAYER, "target": "ignore"}]
    before = compose(drawing, SECONDARY_RULES, "secondary")
    for rules in (SECONDARY_RULES, ignored):
        build = compose(drawn, rules, "secondary")
        assert set(starts(drawn, rules).values()) == {"absent"}
        assert (build.problems, build.reading_totals) == (before.problems, before.reading_totals)
        assert [f.attrs for f in build.rows.features] == [f.attrs for f in before.rows.features]
    # Mapped, only the start is new: two marked drops, no problem.
    marked = compose(drawn, MARKED, "secondary")
    assert (marked.problems, marked.reading_totals) == (before.problems, before.reading_totals)
    assert starts(drawn) == {"D1": "mark", "D2": "mark"}


def test_a_mark_rule_with_nothing_drawn_on_it_still_reads_the_starts() -> None:
    assert starts(secondary_drawing()) == {"D1": None, "D2": None}


@pytest.mark.parametrize(("kind", "rules"), [("general", MARKED), ("secondary", [MARK_LAYER])])
def test_starts_are_read_in_a_secondary_read_by_meaning_only(
    kind: DrawingKind, rules: list[dict[str, object]]
) -> None:
    routes = [r for r in SECONDARY_RULES if r["target"] == "route"]
    mapping = rules if rules is MARKED else [*routes, *rules]
    drawing = scene([single("S", (40, 0), (40, 20))], [(40, 20)])
    build = compose(drawing, mapping, kind)
    assert "SINGLE_START_UNCLEAR" not in problems_of(build)
    for f in build.rows.features:
        reading = f.attrs.get("reading")
        assert reading is None or (isinstance(reading, dict) and "start" not in reading)


# ---------- placement and corrections ----------


def test_marks_are_placed_like_everything_else() -> None:
    drawing = scene([single("S", (4000, 0), (4000, 2000))], [(4000, 2000)], bundles=[])
    drawing = replace(
        drawing,
        curves=(
            line("R12", "12way", (0, 0), (10000, 0)),
            line("S", "1way", (4000, 0), (4000, 1870)),
            line("M", "CONN", (4050, -30), (4050, 30)),
        ),
    )
    place = make_placer(
        parse_placement(None),
        32636,
        0.01,  # drawn in centimetres
    )
    build = compose_design(drawing, rules_of(MARKED), place, (), uuid.uuid4, "secondary")
    reading = {f.source_handle: f.attrs.get("reading") for f in build.rows.features}["S"]
    assert isinstance(reading, dict) and reading["start"] == "mark"


def _corrected(drawing: DrawingData, *corrections: Mapping[str, object]) -> dict[str, object]:
    frozen = parse_corrections(
        [{"id": str(uuid.UUID(int=n + 1)), "correction": c} for n, c in enumerate(corrections)]
    )
    rules = rules_of(MARKED)
    fixed = apply_corrections(
        drawing,
        frozen,
        metres_per_unit=1.0,
        move_targets=rules.layers_with("route", "box", "cabinet", "label"),
    )
    build = compose_design(
        fixed,
        rules,
        unit_placer(1.0),
        (),
        uuid.uuid4,
        "secondary",
        dismissed=dismissed_places(frozen),
    )
    [start] = [
        f.attrs["reading"]["start"]  # type: ignore[index]
        for f in build.rows.features
        if f.source_handle == "S"
    ]
    return {"start": start, "unclear": len(problems_of(build).get("SINGLE_START_UNCLEAR", []))}


def test_the_pm_adds_copies_or_erases_a_mark_or_dismisses_the_place() -> None:
    bare = scene([single("S", (40, 0), (40, 20))], [(40, 20)], [insert("M", "CONN", (70, 0))])
    assert _corrected(bare) == {"start": None, "unclear": 1}
    added = {"kind": "add_item", "layer": "CONN", "x": 40, "y": 0}
    assert _corrected(bare, added) == {"start": "mark", "unclear": 0}
    copied = {"kind": "copy_item", "handle": "M", "dx": -30, "dy": 0}
    assert _corrected(bare, copied) == {"start": "mark", "unclear": 0}
    # Dismissed as misread (ADR-046): no problem, and still no start made up.
    dismissed = {
        "kind": "dismiss_problem",
        "code": "SINGLE_START_UNCLEAR",
        "handle": "S",
        "reason": "checked",
    }
    assert _corrected(bare, dismissed) == {"start": None, "unclear": 0}
    marked = scene([single("S", (40, 0), (40, 20))], [(40, 20)], [insert("M", "CONN", (40, 0))])
    erased = {"kind": "erase_item", "handle": "M"}
    assert _corrected(marked, erased) == {"start": None, "unclear": 1}


# ---------- bounds ----------


def test_stacked_singles_boxes_and_marks_are_read_in_a_few_seconds() -> None:
    n = 5000
    drawing = scene(
        [single(f"S{i:05d}", (40, 0), (40, 20)) for i in range(n)],
        [(40, 20)] * n,
        [insert(f"M{i:05d}", "CONN", (40, 0)) for i in range(n)],
        bundles=[line(f"R{i:05d}", "12way", (0, 0), (100, 0)) for i in range(n)],
    )
    begun = time.process_time()
    assert set(starts(drawing).values()) == {"mark"}
    assert time.process_time() - begun < 10
