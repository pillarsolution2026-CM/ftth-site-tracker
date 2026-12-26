"""Ports (protocols) implemented by adapters."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import AbstractContextManager
from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path
from typing import Any, Literal, Protocol
from uuid import UUID

from cad_worker.adapters.job_message import (
    CadBuildRevisionJob,
    CadExportAsBuiltJob,
    CadImportJob,
    CadRenderViewJob,
    DurableJob,
)
from cad_worker.domain.asbuilt_drawing import (
    AsBuiltDrawing,
    AsBuiltFeatureIn,
    DesignFeatureIn,
    ExportStats,
)
from cad_worker.domain.crs_detect import CrsDetection
from cad_worker.domain.design_build import BackgroundSelection, DrawingData
from cad_worker.domain.extents import Extents
from cad_worker.domain.model import (
    CadWarning,
    CurveRow,
    DrawingMeta,
    Feature,
    InsertRow,
    LayerRow,
    TextRow,
)
from cad_worker.domain.revision_match import BaseFeature

FailureCode = Literal[
    "FILE_MISSING",
    "CONVERTER_FAILED",
    "DXF_UNREADABLE",
    "TIMEOUT",
    "MAX_ATTEMPTS_EXCEEDED",
    "INTERNAL",
]


class ImportFailure(Exception):
    """A handled failure: the file is marked `failed` with this code (no automatic retry)."""

    def __init__(self, code: FailureCode, message: str, log: str = "") -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.log = log


@dataclass(frozen=True, slots=True)
class ConversionResult:
    dxf_path: Path
    converter: Literal["libredwg", "oda"]
    version: str | None
    log: str


class ConverterPort(Protocol):
    def convert(self, dwg_path: Path, out_dir: Path) -> ConversionResult:
        """Raises ImportFailure(CONVERTER_FAILED | TIMEOUT)."""
        ...


class ObjectStorage(Protocol):
    def download(self, key: str, dest: Path) -> None:
        """Stream an object to `dest`. Raises FileNotFoundError when the key does not exist."""
        ...

    def upload(self, src: Path, key: str) -> None: ...


class DeletableStorage(ObjectStorage, Protocol):
    def delete(self, key: str) -> None:
        """Remove an object; a missing key is not an error."""
        ...


class DrawingSource(Protocol):
    meta: DrawingMeta

    def features(self) -> Iterator[Feature]: ...


class DrawingReader(Protocol):
    def open(self, path: Path) -> DrawingSource:
        """Raises ImportFailure(DXF_UNREADABLE)."""
        ...


@dataclass(frozen=True, slots=True)
class ExtractionResult:
    layers: list[LayerRow]
    insert_count: int
    text_count: int
    curve_count: int
    extents: Extents | None
    warnings: list[CadWarning]
    log: str
    dxf_version: str | None
    ins_units: int | None
    converter: Literal["libredwg", "oda", "none"]
    converter_version: str | None
    converted_storage_key: str | None
    crs_detection: CrsDetection


class ResultSink(Protocol):
    @property
    def project_epsg(self) -> int | None:
        """`projects.crs_epsg`, read in the import transaction (input of the CRS detection)."""
        ...

    def add(self, row: InsertRow | TextRow | CurveRow) -> None: ...

    def commit(self, result: ExtractionResult) -> None:
        """Flush, write layers, file metadata and `crs_detection`, append `cad_file.processed`,
        commit."""
        ...


class CadRepository(Protocol):
    def start_processing(self, job: CadImportJob, worker_id: str) -> bool:
        """False when the job is not the file's current job (superseded or duplicate)."""
        ...

    def open_result(self, job: CadImportJob) -> AbstractContextManager[ResultSink | None]:
        """One transaction; yields None when the job is no longer current."""
        ...

    def fail(self, job: CadImportJob, code: FailureCode, message: str, log: str = "") -> bool:
        """Mark failed + event, guarded by `current_job_id`. False when superseded."""
        ...


class BrokerUnavailableError(Exception):
    """The queue could not be reached (network, timeout, restart). The consumer retries."""


class JobBroker(Protocol):
    """Reliable-queue operations of ADR-013. Items are the raw JSON strings."""

    def claim(self, timeout_s: int) -> str | None: ...

    def ack(self, raw: str) -> None: ...

    def dead_letter(self, raw: str) -> None: ...

    def put_result(self, job_id: str, result: dict[str, Any]) -> None: ...

    def heartbeat(self) -> None: ...

    def recover(self, *, include_own: bool) -> list[RecoveredJob]:
        """Requeue (attempt + 1) orphaned jobs; return those that ran out of attempts."""
        ...

    def ack_orphan(self, recovered: RecoveredJob) -> None: ...


@dataclass(frozen=True, slots=True)
class RecoveredJob:
    """A job found in a dead worker's list that has run out of attempts."""

    raw: str
    owner: str
    job: DurableJob


# ---------- design revisions (Phase 1b, ADR-017) ----------

RevisionFailureCode = Literal[
    "MAPPING_INVALID",
    "CAD_FILE_NOT_PROCESSED",
    "TILES_FAILED",
    "MAX_ATTEMPTS_EXCEEDED",
    "INTERNAL",
]


class TileLimitError(Exception):
    """The revision would need more tiles or bytes than the tile writer allows."""


class BuildFailure(Exception):
    """A handled build failure: the revision is marked `failed` with this code (no retry)."""

    def __init__(self, code: RevisionFailureCode, message: str, log: str = "") -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.log = log


@dataclass(frozen=True, slots=True)
class RevisionInputs:
    """The frozen inputs of a revision, read under the row lock."""

    revision_id: UUID
    project_id: UUID
    cad_file_id: UUID
    base_revision_id: UUID | None
    rules: object
    crs_epsg: int
    drawing_unit: str
    metres_per_unit: Decimal
    placement: object = None  # frozen PlacementSchema JSON; None = as drawn (ADR-035)
    # Frozen FrozenDrawingCorrectionSchema[] JSON, in the order to apply (ADR-038); None = none.
    corrections: object = None
    # `design_revisions.drawing_kind` (ADR-040): which reading and checks apply (ADR-041).
    drawing_kind: str = "general"
    # Frozen FrozenBoxTypesSchema JSON (ADR-043, Secondary); None = no choice frozen.
    box_types: object = None


@dataclass(frozen=True, slots=True)
class FeatureRow:
    """A design feature ready to be written (ids assigned, metres, revision CRS)."""

    feature_id: UUID
    feature_type: str
    code: str | None
    layer: str
    block_name: str | None
    source_kind: str
    source_handle: str
    # Routes: the polyline; points: one position (the adapter writes WKT with the revision SRID).
    coords: tuple[tuple[float, float], ...]
    attrs: dict[str, object]
    # ADR-082: a point item's drawn rectangle (corners); None without one.
    area: tuple[tuple[float, float], ...] | None = None


@dataclass(frozen=True, slots=True)
class TextLinkRow:
    text_handle: str
    layer: str
    text: str | None
    raw_text: str
    readable: bool
    position: tuple[float, float]
    height_m: float
    kind: str
    status: str
    feature_id: UUID | None
    distance_m: Decimal | None
    confidence: Decimal


@dataclass(frozen=True, slots=True)
class DiffRow:
    feature_id: UUID
    feature_type: str
    change: str
    code: str | None
    previous_code: str | None
    distance_m: Decimal | None
    candidate_ids: tuple[UUID, ...]


@dataclass(frozen=True, slots=True)
class RevisionRows:
    new_feature_ids: tuple[tuple[UUID, str], ...]  # (id, feature_type) inserted into `features`
    features: tuple[FeatureRow, ...]
    text_links: tuple[TextLinkRow, ...]
    diff: tuple[DiffRow, ...]


@dataclass(frozen=True, slots=True)
class TileStats:
    tiles: int
    bytes: int


@dataclass(frozen=True, slots=True)
class BuildSummary:
    counts: dict[str, object]
    text_link_counts: dict[str, int]
    diff_counts: dict[str, int]
    tiles_storage_key: str | None
    warnings: list[dict[str, object]]
    log: str
    # `design_revisions.box_shapes` (BoxShapeGallerySchema, ADR-043): roles-mode Secondary only.
    box_shapes: dict[str, object] | None = None


class RevisionBuild(Protocol):
    """One open transaction on a locked `building` revision (guarded by `current_job_id`)."""

    inputs: RevisionInputs

    def load_drawing(
        self, curve_layers: frozenset[str], curve_handles: frozenset[str] = frozenset()
    ) -> DrawingData:
        """Rows of the revision's CAD file (drawing units). Raises
        BuildFailure(CAD_FILE_NOT_PROCESSED). Only curves on `curve_layers` or with one of
        `curve_handles` (named by drawing corrections) are read."""
        ...

    def load_base(self) -> tuple[BaseFeature, ...]:
        """The base revision's features in this revision's CRS (empty without a base)."""
        ...

    def load_shape_previews(self) -> dict[str, dict[str, object]]:
        """Insert shape signature -> preview of the revision's CAD file (`cad_file_shapes`)."""
        ...

    def write(self, rows: RevisionRows) -> Decimal:
        """Insert features, design features, text links and diff; return Σ route `length_m`."""
        ...

    def render_tiles(self, dest: Path, background: BackgroundSelection) -> TileStats:
        """Write the PMTiles archive of the (uncommitted) revision to `dest`."""
        ...

    def finish(self, summary: BuildSummary) -> None:
        """Set `draft`, counts, box shapes, tiles key, append `design_revision.built`, commit."""
        ...


class RevisionRepository(Protocol):
    def start_build(self, job: CadBuildRevisionJob, worker_id: str) -> bool:
        """`queued` -> `building` + event; False when the job is not current (superseded)."""
        ...

    def open_build(self, job: CadBuildRevisionJob) -> AbstractContextManager[RevisionBuild | None]:
        """Lock the revision and clear previous partial rows; None when superseded."""
        ...

    def fail(
        self, job: CadBuildRevisionJob, code: RevisionFailureCode, message: str, log: str = ""
    ) -> bool:
        """Mark `failed` + event, guarded by `current_job_id`. False when superseded."""
        ...


# ---------- As-Built DXF export (Phase 4, ADR-030) ----------

ExportFailureCode = Literal[
    "REVISION_NOT_PUBLISHED",
    "GEOMETRY_INVALID",
    # ADR-097, the drawing model written into the original: the model (or the corrections or
    # placement frozen with its revision) is not as the contract says; the original is not in the
    # storage; it cannot be read; the time or memory limit.
    "MODEL_INVALID",
    "FILE_MISSING",
    "READ_FAILED",
    "TIMEOUT",
    "TOO_LARGE",
    "STORAGE_FAILED",
    "MAX_ATTEMPTS_EXCEEDED",
    "INTERNAL",
]


class ExportFailure(Exception):
    """A handled export failure: the row is marked `failed` with this code (no retry)."""

    def __init__(self, code: ExportFailureCode, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass(frozen=True, slots=True)
class ExportInputs:
    """The export row and its revision, read under the export row lock."""

    export_id: UUID
    project_id: UUID
    revision_id: UUID
    revision_status: str
    crs_epsg: int
    # ADR-097: the drawing model to write into the revision's own drawing; None: an older job,
    # drawn from the design and the approved As-Built rows.
    model_export: ModelExportInputs | None = None


@dataclass(frozen=True, slots=True)
class ModelExportInputs:
    """The model and what its revision froze (JSON as stored); none of it changes any more."""

    model: object
    crs_epsg: int
    metres_per_unit: float
    placement: object
    rules: object
    corrections: object
    dxf_key: str | None  # the converted original, else the original when it is a DXF


@dataclass(frozen=True, slots=True)
class ModelExportOutput:
    stats: ExportStats
    warnings: tuple[dict[str, object], ...]


class ModelExportWriter(Protocol):
    def write_to(self, dxf: Path, out: Path, inputs: ModelExportInputs) -> ModelExportOutput:
        """Write a copy of `dxf` with the model in it to `out`. Raises ExportFailure
        (MODEL_INVALID | READ_FAILED | TIMEOUT | TOO_LARGE | INTERNAL)."""
        ...


@dataclass(frozen=True, slots=True)
class ExportResult:
    storage_key: str
    size_bytes: int
    sha256: str
    stats: ExportStats
    warnings: tuple[dict[str, object], ...]


class DxfWriter(Protocol):
    def is_valid_layer_name(self, name: str) -> bool: ...

    def write(self, drawing: AsBuiltDrawing) -> bytes:
        """DXF R2018 bytes (UTF-8), units metres."""
        ...


class AsBuiltExportSession(Protocol):
    """One open transaction holding the lock on a `processing` export row (current job)."""

    inputs: ExportInputs

    def load_design(self) -> tuple[DesignFeatureIn, ...]:
        """Design features of the export's revision, in the revision CRS."""
        ...

    def load_asbuilt(self) -> tuple[AsBuiltFeatureIn, ...]:
        """Approved As-Built rows of the project with a geometry or a label, revision CRS."""
        ...

    def finish(self, result: ExportResult) -> None:
        """Set `done` with key, size, sha256, stats; append `asbuilt_export.done`; commit."""
        ...


class AsBuiltExportRepository(Protocol):
    def start_export(self, job: CadExportAsBuiltJob, worker_id: str) -> bool:
        """`queued` -> `processing`; False when the job is not current or the row is final."""
        ...

    def open_export(
        self, job: CadExportAsBuiltJob
    ) -> AbstractContextManager[AsBuiltExportSession | None]:
        """Lock the export row; None when superseded."""
        ...

    def fail(self, job: CadExportAsBuiltJob, code: ExportFailureCode, message: str) -> bool:
        """Mark `failed` + event, guarded by `current_job_id`. False when superseded."""
        ...


# ---------- drawing view (ADR-039) ----------

ViewFailureCode = Literal[
    "FILE_NOT_PROCESSED",
    "FILE_MISSING",
    "READ_FAILED",
    "TOO_LARGE",
    "TIMEOUT",
    "STORAGE_FAILED",
    "MAX_ATTEMPTS_EXCEEDED",
    "INTERNAL",
]


class ViewFailure(Exception):
    """A handled render failure: `view_status = 'failed'` with this code (no retry)."""

    def __init__(self, code: ViewFailureCode, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass(frozen=True, slots=True)
class ViewInputs:
    """The CAD file row read when the job is claimed."""

    cad_file_id: UUID
    project_id: UUID
    status: str
    format: str
    storage_key: str
    converted_storage_key: str | None
    extents: Extents | None

    @property
    def dxf_key(self) -> str | None:
        """The DXF to draw: the converted DXF, else the original when it is a DXF."""
        if self.converted_storage_key:
            return self.converted_storage_key
        return self.storage_key if self.format == "dxf" else None


@dataclass(frozen=True, slots=True)
class ViewResult:
    storage_key: str
    size_bytes: int
    stats: dict[str, object]


@dataclass(frozen=True, slots=True)
class RenderOutput:
    size_bytes: int  # the gzip file
    json_bytes: int  # uncompressed
    stats: dict[str, object]


class ViewRenderer(Protocol):
    def render_to(
        self, dxf: Path, out: Path, cad_file_id: str, extents: Extents | None
    ) -> RenderOutput:
        """Write the gzip JSON view of `dxf` to `out`. Raises ViewFailure(READ_FAILED |
        TOO_LARGE | TIMEOUT | INTERNAL)."""
        ...


class DrawingViewRepository(Protocol):
    def start_view(self, job: CadRenderViewJob) -> ViewInputs | None:
        """The file row when `view_job_id` is this job and `view_status = 'queued'`, else None
        (superseded or already finished)."""
        ...

    def finish(self, job: CadRenderViewJob, result: ViewResult) -> bool:
        """In one short transaction (lock and statement timeouts): lock the row, re-check that
        the job is current and `queued`, set `ready` with key, size and time, append
        `cad_file.view_rendered`. False when superseded (nothing written)."""
        ...

    def fail(self, job: CadRenderViewJob, code: ViewFailureCode, message: str) -> bool:
        """Mark `failed` + event, guarded by `view_job_id`. False when superseded."""
        ...
