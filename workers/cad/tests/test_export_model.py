"""The drawing model of the API (ADR-097), parsed; and its rules that need no DXF library."""

from __future__ import annotations

import uuid
from typing import Any

import pytest

from cad_worker.domain.corrections import parse_corrections
from cad_worker.domain.export_model import (
    ExportModelError,
    cleared_layers,
    line_places,
    middle_height,
    parse_export_model,
    readable_deg,
    with_count,
)
from tests.support.network_drawing import EPSG, RULES, at, element, model

ID = "6d1f3f5e-54b2-4e0c-9d1e-0f0a7f3f4b11"


def line(**over: Any) -> dict[str, Any]:
    points = [at(0, 0), at(1, 1)]
    return {
        "elementId": element(), "layer": "DUCT", "like": None, "points": points, "look": "strong",
        **over,
    }  # fmt: skip


def test_a_model_is_read_as_the_contract_says() -> None:
    symbol = {
        "elementId": ID, "type": "cabinet", "layer": "BOX", "at": at(1, 2), "look": "plan",
        "copyOf": {"handles": ["1A", f"FIX-{ID}"], "at": at(0, 0)},
    }  # fmt: skip
    parsed = parse_export_model(model(lines=[line()], symbols=[symbol], remove=["1A"]), EPSG)
    assert parsed.lines[0].points == (at(0, 0), at(1, 1))
    assert parsed.symbols[0].copy_of is not None
    # The handle of an added item has 40 characters.
    assert parsed.symbols[0].copy_of.handles == ("1A", f"FIX-{ID}")
    assert parsed.export_stats.to_json() == {
        "designFeatures": 3, "editedFeatures": 1, "addedFeatures": 0,
    }  # fmt: skip


@pytest.mark.parametrize(
    "wanted",
    [
        None,
        [],
        {},
        model(format=2),
        model(format="1"),
        model(kind="invoice"),
        model(crsEpsg=32635),
        model(lines=[line(points=[at(0, 0)])]),
        model(lines=[line(points=[at(0, 0), [1e12, 0]])]),
        model(lines=[line(look="bold")]),
        model(lines=[line(elementId="x")]),
        model(texts=[{"elementId": ID}]),
        {k: v for k, v in model().items() if k != "marks"},
    ],
)
def test_anything_else_is_refused(wanted: object) -> None:
    with pytest.raises(ExportModelError):
        parse_export_model(wanted, EPSG)


@pytest.mark.parametrize(
    ("written", "read"),
    [(0, 0), (90, 90), (-90, 90), (91, -89), (180, 0), (225, 45), (-135, 45), (359, -1), (269, 89)],
)
def test_writing_is_never_upside_down(written: float, read: float) -> None:
    assert readable_deg(written) == pytest.approx(read)


@pytest.mark.parametrize(
    ("text", "was", "now", "out"),
    [
        ("SP5(7/3.5)", 5, 4, "SP4(7/3.5)"),
        ("sp 7 (7/3.5)", 7, 10, "sp 10 (7/3.5)"),
        ("SP 48", 48, 36, "SP 36"),
        ("{\\fArial|b0;SP5(7/3.5)}", 5, 0, "{\\fArial|b0;SP0(7/3.5)}"),
        ("SP05", 5, 4, "SP4"),
        ("SP5(7/3.5)", 7, 4, None),  # the 7 of the duct size is no count
        ("SP15(7/3.5)", 1, 4, None),
        ("7way 7/3.5", 7, 4, None),
    ],
)
def test_only_the_count_of_a_spare_text_changes(
    text: str, was: int, now: int, out: str | None
) -> None:
    assert with_count(text, was, now) == out


def test_a_layer_named_like_a_cleared_one_is_cleared_with_it() -> None:
    wanted = parse_export_model(model(clearLayers=["DUCT", "BOX"]), EPSG)
    corrections = parse_corrections(
        [
            {"id": str(uuid.uuid4()), "correction": c}
            for c in (
                {"kind": "add_layer", "layer": "DUCT B", "like": "DUCT"},
                {"kind": "rename_layer", "from": "DUCT B", "to": "DUCT C"},
                {"kind": "add_layer", "layer": "PEN", "like": None},
                {"kind": "add_layer", "layer": "ROAD B", "like": "ROADS"},
                # It has a rule of its own: a background, whatever it was added like.
                {"kind": "add_layer", "layer": "ROADS", "like": "DUCT"},
            )
        ]
    )
    assert cleared_layers(wanted, RULES, corrections) == {"DUCT", "BOX", "DUCT B", "DUCT C"}
    assert cleared_layers(wanted, None, ()) == {"DUCT", "BOX"}


def test_lines_take_the_places_of_the_texts_they_stand_for() -> None:
    down = (0.0, -1.0)
    two = [(0.0, 10.0), (3.0, 8.0)]
    assert line_places(two, down, 1.0, 2) == two  # each its own
    assert line_places(two[:1], down, 1.0, 1) == two[:1]
    first, below = line_places(two[:1], down, 1.0, 2)
    assert first == (0.0, 10.0) and below == pytest.approx((0.0, 8.4))
    # As far apart as the design wrote its two, one over the route and one under it.
    assert line_places(two, down, 1.0, 3) == [(0.0, 10.0), (0.0, 8.0), (0.0, 6.0)]
    # Side by side, or far from each other: the usual step.
    assert line_places([(0.0, 0.0), (9.0, 0.0)], down, 1.0, 1) == [(0.0, 0.0)]
    second = line_places([(0.0, 0.0), (9.0, 0.0)], down, 1.0, 3)[1]
    assert second == pytest.approx((0.0, -1.6))


def test_middle_height_ignores_what_is_no_text() -> None:
    assert middle_height([0.0, 3.0, 1.0, 2.0]) == 2.0
    assert middle_height([0.0, float("nan")]) is None
