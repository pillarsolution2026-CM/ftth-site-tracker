"""The nearest few geometries within a radius, bounded on hostile drawings. Pure; metres."""

from __future__ import annotations

from collections.abc import Sequence

import numpy as np
import shapely
from numpy.typing import NDArray
from shapely import STRtree
from shapely.geometry import LineString, Point, Polygon

from cad_worker.domain.design import Xy

# Technical bound (security review of ADR-041), not a business rule: a position weighs only its
# NEAREST_KEEP nearest geometries (ties by rank), so stacked entities cannot make a search
# quadratic.
NEAREST_KEEP = 16
_QUERY_CHUNK = 1024
# The search starts within this reach and widens it by _REACH_GROWTH per round.
_FIRST_REACH_M = 8.0
_REACH_GROWTH = 4.0


class Nearest:
    """Geometries with a tie rank; the nearest few within a radius."""

    def __init__(self, geoms: Sequence[Point | LineString | Polygon], ranks: Sequence[int]) -> None:
        # Of stacked copies of one geometry (same distance to every position) only the lowest
        # ranks can be among a position's nearest few: the others are left out of the tree.
        stacked: dict[bytes, list[int]] = {}
        for i, wkb in enumerate(shapely.to_wkb(list(geoms)).tolist()):
            stacked.setdefault(wkb, []).append(i)
        kept = sorted(
            i
            for same in stacked.values()
            for i in sorted(same, key=ranks.__getitem__)[:NEAREST_KEEP]
        )
        self.local: NDArray[np.intp] = np.asarray(kept, dtype=np.intp)
        self.geoms: NDArray[np.object_] = np.empty(len(kept), dtype=object)
        self.geoms[:] = [geoms[i] for i in kept]
        self.ranks: NDArray[np.int64] = np.asarray([ranks[i] for i in kept], dtype=np.int64)
        self.tree = STRtree(self.geoms)

    def nearest(
        self, positions: Sequence[Xy], radii: Sequence[float]
    ) -> list[list[tuple[float, int]]]:
        """Per position: (distance, index) of the NEAREST_KEEP nearest geometries within its radius,
        nearest first, ties by rank.

        Bulk queries in chunks, reach growing from `_FIRST_REACH_M` up to the radius: a position
        with enough geometries within its current reach has its nearest few among them (all the
        others are farther), so dense or stacked scenes are never searched to the full radius."""
        out: list[list[tuple[float, int]]] = [[] for _ in positions]
        if not positions:
            return out
        xy = np.asarray(positions, dtype=np.float64)
        radius = np.asarray(radii, dtype=np.float64)
        reach = np.minimum(radius, _FIRST_REACH_M)
        pending: NDArray[np.intp] = np.arange(len(positions))
        while len(pending):
            unfinished: list[NDArray[np.intp]] = []
            for start in range(0, len(pending), _QUERY_CHUNK):
                chunk = pending[start : start + _QUERY_CHUNK]
                unfinished.append(self._nearest_chunk(xy[chunk], radius, reach, chunk, out))
            pending = np.concatenate(unfinished)
            reach[pending] = np.minimum(reach[pending] * _REACH_GROWTH, radius[pending])
        return out

    def _nearest_chunk(
        self,
        xy: NDArray[np.float64],
        radius: NDArray[np.float64],
        reach: NDArray[np.float64],
        chunk: NDArray[np.intp],
        out: list[list[tuple[float, int]]],
    ) -> NDArray[np.intp]:
        """Fills `out` for the chunk's settled positions; returns the unsettled ones."""
        points = shapely.points(xy)
        left, right = self.tree.query(points, predicate="dwithin", distance=reach[chunk])
        found = np.bincount(left, minlength=len(chunk))
        settled = (found >= NEAREST_KEEP) | (reach[chunk] >= radius[chunk])
        mine = settled[left]
        left, right = left[mine], right[mine]
        if len(left):
            dists: NDArray[np.float64] = shapely.distance(points[left], self.geoms[right])
            order = np.lexsort((self.ranks[right], dists, left))
            left, right, dists = left[order], right[order], dists[order]
            # Rank within each position's run; keep the first few.
            firsts = np.flatnonzero(np.r_[True, left[1:] != left[:-1]])
            run_start = np.repeat(firsts, np.diff(np.r_[firsts, len(left)]))
            keep = np.arange(len(left)) - run_start < NEAREST_KEEP
            for i, j, d in zip(
                chunk[left[keep]].tolist(),
                self.local[right[keep]].tolist(),
                dists[keep].tolist(),
                strict=True,
            ):
                out[i].append((d, j))
        return chunk[~settled]


def tie_ranks(keys: Sequence[str]) -> list[int]:
    """Rank of each key in sorted order (ties between equal distances go to the smallest)."""
    ranks = [0] * len(keys)
    for rank, i in enumerate(sorted(range(len(keys)), key=keys.__getitem__)):
        ranks[i] = rank
    return ranks
