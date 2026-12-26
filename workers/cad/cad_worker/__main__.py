"""Entry point: `python -m cad_worker [--health]`."""

from __future__ import annotations

import argparse
import json
import logging
import signal
import sys
from types import FrameType

from cad_worker.adapters.export_process import SubprocessModelWriter
from cad_worker.adapters.ezdxf_reader import EzdxfReader
from cad_worker.adapters.ezdxf_writer import EzdxfDxfWriter
from cad_worker.adapters.libredwg_converter import LibreDwgWasmConverter, default_script
from cad_worker.adapters.postgres_export_repo import PostgresExportRepository
from cad_worker.adapters.postgres_repo import PostgresCadRepository
from cad_worker.adapters.postgres_revision_repo import PostgresRevisionRepository
from cad_worker.adapters.postgres_view_repo import PostgresViewRepository
from cad_worker.adapters.queue import RedisJobBroker
from cad_worker.adapters.settings import Settings
from cad_worker.adapters.storage import build_storage
from cad_worker.adapters.view_process import SubprocessViewRenderer
from cad_worker.application.build_revision import BuildDeps
from cad_worker.application.consumer import Consumer
from cad_worker.application.export_asbuilt import ExportDeps
from cad_worker.application.health import check_health
from cad_worker.application.import_job import ImportDeps
from cad_worker.application.render_view import ViewDeps


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="cad_worker")
    parser.add_argument("--health", action="store_true", help="print health JSON and exit")
    args = parser.parse_args(argv)

    if args.health:
        print(json.dumps(check_health().to_dict()))
        return 0

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    settings = Settings()
    storage = build_storage(settings)
    deps = ImportDeps(
        repo=PostgresCadRepository(settings.database_url),
        storage=storage,
        converter=LibreDwgWasmConverter(
            default_script(),
            timeout_s=settings.converter_timeout_s,
            max_old_space_mb=settings.converter_max_old_space_mb,
        ),
        reader=EzdxfReader(),
    )
    build = BuildDeps(repo=PostgresRevisionRepository(settings.database_url), storage=storage)
    export = ExportDeps(
        repo=PostgresExportRepository(settings.database_url),
        storage=storage,
        writer=EzdxfDxfWriter(),
        model_writer=SubprocessModelWriter(
            timeout_s=settings.export_timeout_s, max_memory_mb=settings.export_max_memory_mb
        ),
    )
    view = ViewDeps(
        repo=PostgresViewRepository(settings.database_url),
        storage=storage,
        renderer=SubprocessViewRenderer(
            timeout_s=settings.view_timeout_s, max_memory_mb=settings.view_max_memory_mb
        ),
    )
    broker = RedisJobBroker.from_url(settings.redis_url, settings.worker_id)
    stop = False

    def _stop(_signum: int, _frame: FrameType | None) -> None:
        nonlocal stop
        stop = True

    signal.signal(signal.SIGTERM, _stop)
    signal.signal(signal.SIGINT, _stop)
    Consumer(broker, deps, settings.worker_id, build, export, view).run(lambda: stop)
    return 0


if __name__ == "__main__":
    sys.exit(main())
