"""Zone cabinet of Secondary elements (ADR-063 part 4): `attrs.zoneCabinet`."""

from __future__ import annotations

from cad_worker.domain.design import DesignFeatureDraft
from cad_worker.domain.design_build import DrawingData, SourceCurve, SourceInsert, SourceText
from cad_worker.domain.role_reading import ZONE_CABINET_ATTR_KEY, Reading
from tests.support.reading_scenes import (
    GENERAL_RULES,
    SECONDARY_RULES,
    compose,
    general_drawing,
    insert,
    line,
    read,
    secondary_drawing,
    text,
)

Xy = tuple[float, float]

RULES: list[dict[str, object]] = [
    *SECONDARY_RULES,
    {"source": "layer", "layer": "HH", "target": "hhi"},
    {"source": "layer", "layer": "JNT", "target": "joint"},
]


def square(handle: str, x0: float, y0: float, x1: float, y1: float) -> SourceCurve:
    return line(handle, "ZOUN", (x0, y0), (x1, y0), (x1, y1), (x0, y1), (x0, y0))


def cabinet(handle: str, name: str, xy: Xy) -> tuple[SourceInsert, SourceText]:
    return insert(handle, "sub", xy, "sub"), text(f"{handle}-N", "CABINA", name, (xy[0], xy[1] + 1))


def scene(
    zones: tuple[SourceCurve, ...],
    cabinets: tuple[tuple[str, str, Xy], ...],
    points: tuple[SourceInsert, ...] = (),
    routes: tuple[SourceCurve, ...] = (),
) -> DrawingData:
    made = [cabinet(*c) for c in cabinets]
    return DrawingData(
        (*zones, *routes),
        (*(i for i, _ in made), *points),
        tuple(t for _, t in made),
    )


def zone_cabinets(drawing: DrawingData) -> dict[str, str | None]:
    reading, features = read(drawing, RULES, "secondary")
    return by_handle(reading, features)


def by_handle(reading: Reading, features: list[DesignFeatureDraft]) -> dict[str, str | None]:
    return {
        f.source_handle: reading.zone_cabinets[f.key]
        for f in features
        if f.key in reading.zone_cabinets
    }


# Zone A: 0..100 x 0..100 (cabinet 1-1); zone B: 101..301 x 0..100 (cabinet 2-2); 1 m apart.
A = square("ZA", 0, 0, 100, 100)
B = square("ZB", 101, 0, 301, 100)
CABS: tuple[tuple[str, str, Xy], ...] = (("CA", "1-1", (10, 10)), ("CB", "2-2", (291, 10)))


def test_point_in_a_zone_and_outside_every_zone() -> None:
    points = (
        insert("H1", "HH", (50, 50)),
        insert("J1", "JNT", (200, 50)),
        insert("H2", "HH", (500, 500)),
    )
    got = zone_cabinets(scene((A, B), CABS, points))
    assert got == {"H1": "1-1", "J1": "2-2", "H2": None}


def test_point_in_nested_zones_takes_the_smallest() -> None:
    inner = square("ZI", 40, 40, 60, 60)
    cabs = (*CABS, ("CI", "3-3", (45, 45)))
    got = zone_cabinets(scene((A, inner), cabs, (insert("H1", "HH", (50, 50)),)))
    assert got == {"H1": "3-3"}
    got = zone_cabinets(scene((A, inner), cabs, (insert("H2", "HH", (20, 80)),)))
    assert got == {"H2": "1-1"}


def test_zone_without_an_owning_cabinet_is_no_zone() -> None:
    lonely = square("ZL", 500, 0, 600, 100)
    got = zone_cabinets(
        scene(
            (A, lonely),
            CABS[:1],
            (insert("H1", "HH", (550, 50)),),
            (line("R1", "12way", (510, 50), (590, 50)),),
        )
    )
    assert got == {"H1": None, "R1": None}


def test_zone_holding_two_cabinets_of_different_names_is_not_guessed() -> None:
    cabs = (CABS[0], ("CX", "4-4", (20, 20)))
    got = zone_cabinets(scene((A,), cabs, (insert("H1", "HH", (50, 50)),)))
    assert got == {"H1": None}
    cabs = (CABS[0], ("CX", "1-1", (20, 20)))  # a copy of the same cabinet: one owner
    got = zone_cabinets(scene((A,), cabs, (insert("H1", "HH", (50, 50)),)))
    assert got == {"H1": "1-1"}


def test_inner_face_without_a_cabinet_owns_nothing() -> None:
    inner = square("ZI", 40, 40, 60, 60)  # no cabinet in it: a face of its own, not part of A
    points = (insert("H1", "HH", (50, 50)), insert("H2", "HH", (20, 80)))
    got = zone_cabinets(scene((A, inner), CABS[:1], points))
    assert got == {"H1": None, "H2": "1-1"}


def test_adjacent_squares_sharing_one_side_are_two_zones() -> None:
    left = square("ZL", 0, 0, 100, 100)
    right = square("ZR", 100, 0, 200, 100)  # its left side is ZL's right side
    cabs = (("CL", "1-1", (10, 10)), ("CR", "2-2", (190, 10)))
    points = (insert("H1", "HH", (50, 50)), insert("H2", "HH", (150, 50)))
    routes = (line("R1", "12way", (30, 50), (130, 50)),)  # 70 m left, 30 m right
    got = zone_cabinets(scene((left, right), cabs, points, routes))
    assert got == {"H1": "1-1", "H2": "2-2", "R1": "1-1"}


def test_one_outline_cut_by_a_shared_border_line() -> None:
    outline = square("ZO", 0, 0, 200, 100)
    border = line("ZM", "ZOUN", (100, 0), (100, 100))  # ends on the outline's sides
    cabs = (("CL", "1-1", (10, 10)), ("CR", "2-2", (190, 10)))
    got = zone_cabinets(scene((outline, border), cabs, (insert("H2", "HH", (150, 50)),)))
    assert got == {"H2": "2-2"}


def test_a_small_gap_is_closed_by_the_snap() -> None:
    # Three sides and a fourth that stops 0.03 m short of the start (ZONE_TOUCH_M = 0.05).
    open_a = line("ZA", "ZOUN", (0, 0), (100, 0), (100, 100), (0, 100), (0, 0.03))
    got = zone_cabinets(scene((open_a,), CABS[:1], (insert("H1", "HH", (50, 50)),)))
    assert got == {"H1": "1-1"}
    # A border line that stops 0.04 m short of the outline still cuts it in two.
    outline = square("ZO", 0, 0, 200, 100)
    border = line("ZM", "ZOUN", (100, 0.04), (100, 99.96))
    cabs = (("CL", "1-1", (10, 10)), ("CR", "2-2", (190, 10)))
    got = zone_cabinets(scene((outline, border), cabs, (insert("H2", "HH", (150, 50)),)))
    assert got == {"H2": "2-2"}
    # A wider gap stays open: no face, no zone.
    open_b = line("ZA", "ZOUN", (0, 0), (100, 0), (100, 100), (0, 100), (0, 1))
    got = zone_cabinets(scene((open_b,), CABS[:1], (insert("H1", "HH", (50, 50)),)))
    assert got == {"H1": None}


def test_route_mostly_in_one_zone() -> None:
    routes = (line("R1", "12way", (20, 50), (131, 50)),)  # 80 m in A, 30 m in B
    assert zone_cabinets(scene((A, B), CABS, routes=routes)) == {"R1": "1-1"}
    routes = (line("R2", "12way", (90, 50), (201, 50)),)  # 10 m in A, 100 m in B
    assert zone_cabinets(scene((A, B), CABS, routes=routes)) == {"R2": "2-2"}


def test_route_split_equally_goes_to_the_smaller_zone() -> None:
    routes = (line("R1", "12way", (50, 50), (151, 50)),)  # 50 m in A (1e4 m2), 50 m in B (2e4 m2)
    assert zone_cabinets(scene((A, B), CABS, routes=routes)) == {"R1": "1-1"}


def test_route_split_equally_between_equal_zones_goes_to_the_smaller_handle() -> None:
    b = square("ZB", 101, 0, 201, 100)  # same area as A
    cabs = (CABS[0], ("CB", "2-2", (191, 10)))
    routes = (line("R1", "12way", (50, 50), (151, 50)),)
    assert zone_cabinets(scene((b, A), cabs, routes=routes)) == {"R1": "1-1"}


def test_route_outside_or_only_touching_a_corner_is_null() -> None:
    routes = (
        line("R1", "12way", (400, 50), (500, 50)),
        line("R2", "12way", (0, 200), (0, 100), (50, 100)),  # 50 m along A's top edge
    )
    got = zone_cabinets(scene((A,), CABS[:1], routes=routes))
    assert got["R1"] is None
    # R2 runs along A's boundary: the hull holds that part, so it counts as inside A.
    assert got["R2"] == "1-1"
    corner = (line("R3", "12way", (100, 200), (100, 100), (200, 100)),)  # zero length inside
    assert zone_cabinets(scene((A,), CABS[:1], routes=corner)) == {"R3": None}


def test_boxes_and_cabinets_get_no_key_and_others_do() -> None:
    build = compose(secondary_drawing(), SECONDARY_RULES, "secondary")
    attrs = {f.source_handle: f.attrs for f in build.rows.features}
    for handle in ("B1", "B2", "CAB"):
        assert ZONE_CABINET_ATTR_KEY not in attrs[handle]
    for handle in ("R12", "D1", "D2"):
        assert attrs[handle][ZONE_CABINET_ATTR_KEY] == "1-3"


def test_outside_every_zone_writes_an_explicit_null() -> None:
    drawing = secondary_drawing()
    far = DrawingData(
        (*drawing.curves, line("FAR", "12way", (1000, 1000), (1100, 1000))),
        drawing.inserts,
        drawing.texts,
    )
    attrs = {
        f.source_handle: f.attrs for f in compose(far, SECONDARY_RULES, "secondary").rows.features
    }
    assert ZONE_CABINET_ATTR_KEY in attrs["FAR"] and attrs["FAR"][ZONE_CABINET_ATTR_KEY] is None


def test_general_drawing_gets_no_key() -> None:
    reading, _ = read(general_drawing(), GENERAL_RULES, "general")
    assert reading.zone_cabinets == {}
    build = compose(general_drawing(), GENERAL_RULES, "general")
    assert all(ZONE_CABINET_ATTR_KEY not in f.attrs for f in build.rows.features)


def test_legacy_reading_mode_gets_no_key() -> None:
    legacy = [r for r in SECONDARY_RULES if "textRoles" not in r and r["target"] != "zone"]
    build = compose(secondary_drawing(), legacy, "secondary")
    assert all(ZONE_CABINET_ATTR_KEY not in f.attrs for f in build.rows.features)
