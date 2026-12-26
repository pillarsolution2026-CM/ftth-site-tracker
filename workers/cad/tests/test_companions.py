"""What is drawn around an element shares its fate (ADR-097): the pure geometry of it."""

from __future__ import annotations

import math
import time
from itertools import pairwise

import pytest

from cad_worker.domain.companions import Around, Fate, companion_fates, handle_fates
from cad_worker.domain.design import Xy
from cad_worker.domain.export_model import parse_export_model
from tests.support.network_drawing import EPSG, at, element, model

GONE, FAINT, STAYS = Fate.GONE, Fate.FAINT, Fate.STAYS
SYMBOL = (((-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0), (-1.0, -1.0)),)


def rect(x: float, y: float, w: float, h: float) -> tuple[Xy, ...]:
    return ((x, y), (x + w, y), (x + w, y + h), (x, y + h), (x, y))


def around(*paths: tuple[Xy, ...], layer: str = "A", rides: bool = False) -> Around:
    return Around(layer, paths, rides)


def arc(start: float, end: float, r: float = 2.6) -> tuple[Xy, ...]:
    turns = [math.radians(start + (end - start) * i / 16) for i in range(17)]
    return tuple((r * math.cos(t), r * math.sin(t)) for t in turns)


def fates(
    items: list[Around],
    texts: list[tuple[Xy, Fate]] | None = None,
    symbols: list[tuple[tuple[tuple[Xy, ...], ...], Fate]] | None = None,
) -> list[Fate | None]:
    return companion_fates(items, texts or [], symbols or [], 1.0)


def test_a_frame_has_the_fate_of_the_text_in_it() -> None:
    frames = [around(rect(10 * i, 0, 3, 4)) for i in range(4)]
    texts = [((1.0, 1.0), GONE), ((11.0, 1.0), FAINT), ((21.0, 1.0), STAYS)]
    assert fates(frames, texts) == [GONE, FAINT, STAYS, None]


def test_the_strongest_of_several_fates_wins() -> None:
    frame = around(rect(0, 0, 3, 4))
    assert fates([frame], [((1, 1), GONE), ((1, 3), STAYS), ((2, 2), FAINT)]) == [STAYS]
    leader = around(((1.0, 1.0), (4.0, 4.0), (9.0, 4.0)))
    other = tuple(tuple((x + 10, y + 4) for x, y in path) for path in SYMBOL)
    assert fates([leader], symbols=[(SYMBOL, GONE), (other, FAINT)]) == [FAINT]


def test_a_frame_drawn_line_by_line_is_a_frame_too() -> None:
    corners = rect(0, 0, 3, 4)
    # A corner that does not quite meet, and a line to a cell under it.
    lines = [around((a, b)) for a, b in pairwise(corners)]
    lines[0] = around(((0.02, 0.0), (2.98, 0.01)))
    lone = around(((20.0, 0.0), (23.0, 0.0)))
    assert fates([*lines, lone], [((1.5, 2.0), GONE)]) == [GONE] * 4 + [None]


def test_two_half_circles_and_the_line_between_them_are_one_figure() -> None:
    upper, lower, between = (
        around(arc(0, 180)),
        around(arc(180, 360)),
        around(((-2.6, 0), (2.6, 0))),
    )
    assert fates([upper, lower, between], [((0, 1), STAYS), ((0, -1), STAYS)]) == [STAYS] * 3
    assert fates([upper, lower, between], [((0, 1), GONE), ((0, -1), GONE)]) == [GONE] * 3


def test_a_bent_leader_encloses_nothing() -> None:
    """The text under its line lies between its two ends, but nobody framed it."""
    leader = around(((0.0, 0.0), (4.0, 4.0), (9.0, 4.0)))
    assert fates([leader], [((4.5, 3.0), GONE)]) == [None]


def test_a_leader_goes_with_the_symbol_its_tip_touches() -> None:
    def leader(tip: Xy) -> Around:
        return around((tip, (4.0, 4.0), (9.0, 4.0)))

    assert fates([leader((1.0, 1.0))], symbols=[(SYMBOL, GONE)]) == [GONE]
    assert fates([leader((1.2, 1.3))], symbols=[(SYMBOL, FAINT)]) == [FAINT]  # nearly
    assert fates([leader((0.0, 0.0))], symbols=[(SYMBOL, STAYS)]) == [STAYS]  # into it
    assert fates([leader((2.5, 2.5))], symbols=[(SYMBOL, GONE)]) == [None]
    # A line that only passes over the symbol points at nothing.
    assert fates([around(((-5.0, 0.0), (5.0, 0.0)))], symbols=[(SYMBOL, GONE)]) == [None]


def test_a_sheet_border_or_a_zone_is_no_frame() -> None:
    border = around(rect(-100, -60, 300, 200))
    # The same zone drawn in short pieces: each is small, what they enclose is not.
    corners = rect(0, 0, 60, 60)
    pieces = [
        around(((ax + (bx - ax) * i / 6, ay + (by - ay) * i / 6),
                (ax + (bx - ax) * (i + 1) / 6, ay + (by - ay) * (i + 1) / 6)))
        for (ax, ay), (bx, by) in pairwise(corners)
        for i in range(6)
    ]  # fmt: skip
    assert set(fates([border, *pieces], [((30.0, 30.0), GONE)])) == {None}


def test_a_text_nobody_reads_goes_with_the_frame_it_is_in() -> None:
    frame, inside = around(rect(0, 0, 3, 4)), around(((1.0, 1.0),), rides=True)
    outside = around(((9.0, 1.0),), rides=True)
    assert fates([frame, inside, outside], [((1, 3), GONE)]) == [GONE, GONE, None]


def test_nothing_drawn_and_broken_places_are_left_alone() -> None:
    nan = float("nan")
    items = [around(), around(((nan, 0.0), (1.0, 1.0))), around(((0.0, 0.0),))]
    assert fates(items, [((0.0, 0.0), GONE), ((nan, 1.0), GONE)], [((), GONE)]) == [None] * 3


def test_far_from_the_origin_and_in_millimetres() -> None:
    x, y, k = 325_000_000.0, 3_340_000_000.0, 1000.0
    frame = Around("A", (tuple((x + a * k, y + b * k) for a, b in rect(0, 0, 3, 4)),))
    half = Around("A", (tuple((x + (20 + a) * k, y + b * k) for a, b in arc(0, 180)),))
    texts = [((x + k, y + k), GONE), ((x + 20 * k, y + k), FAINT)]
    assert companion_fates([frame, half], texts, [], k) == [GONE, FAINT]


def test_a_big_drawing_is_judged_in_seconds() -> None:
    items: list[Around] = []
    texts: list[tuple[Xy, Fate]] = []
    symbols: list[tuple[tuple[tuple[Xy, ...], ...], Fate]] = []
    for n in range(5000):
        x, y = 20.0 * (n % 100), 20.0 * (n // 100)
        fate = GONE if n % 2 else STAYS
        items.append(around(rect(x + 3, y, 3, 4)))
        items.append(around(((x + 1, y + 1), (x + 3, y + 6), (x + 9, y + 6)), layer="B"))
        items.extend(
            around((p, q), layer="C")
            for p, q in (((x, y + 9), (x + 3, y + 9)), ((x + 3, y + 9), (x + 3, y + 12)))
        )
        texts.append(((x + 4, y + 2), fate))
        symbols.append((tuple(tuple((a + x, b + y) for a, b in p) for p in SYMBOL), fate))
    started = time.monotonic()
    out = fates(items, texts, symbols)
    assert time.monotonic() - started < 60
    assert out[:8] == [STAYS, STAYS, None, None, GONE, GONE, None, None]


# ---------- what the model says of a handle ----------


def symbol(look: str, place: Xy, own: Xy, handle: str) -> dict[str, object]:
    return {
        "elementId": element(), "type": "box", "layer": "B", "look": look, "at": place,
        "copyOf": {"handles": [handle], "at": own},
    }  # fmt: skip


def replacing(handles: list[str], look: str = "strong") -> dict[str, object]:
    return {
        "elementId": element(), "lines": ["A"], "replaces": handles, "like": None, "layer": "T",
        "at": at(0, 0), "angleRad": 0, "beside": True, "look": look,
    }  # fmt: skip


def test_the_fate_of_every_handle_the_model_names() -> None:
    here, there = at(0, 0), at(9, 9)
    wanted = model(
        keep=["K", "KF"], faint=["F", "KF"], remove=["G", "R", "M", "P", "C"],
        counts=[{"handle": "N", "was": 1, "now": 0}],
        texts=[replacing(["R", "R2"]), replacing(["RF"], "faint")],
        symbols=[
            symbol("strong", there, here, "M"),
            symbol("plan", here, here, "P"), symbol("strong", there, here, "P"),
            symbol("cancelled", here, here, "C"),
            symbol("strong", there, here, "S"),
        ],
    )  # fmt: skip
    assert handle_fates(parse_export_model(wanted, EPSG)) == {
        "K": STAYS, "KF": FAINT, "F": FAINT, "G": GONE, "N": STAYS,
        # Written again in its place; moved away; drawn faint where it was.
        "R": STAYS, "R2": STAYS, "RF": FAINT, "M": GONE, "P": FAINT, "C": FAINT,
    }  # fmt: skip


@pytest.mark.parametrize("height", [0.0, float("nan"), -1.0])
def test_without_a_text_height_nothing_is_judged(height: float) -> None:
    frame = around(rect(0, 0, 3, 4))
    assert companion_fates([frame], [((1, 1), GONE)], [], height) == [None]
