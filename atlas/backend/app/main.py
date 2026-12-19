"""FastAPI application entrypoint for ATLAS Visual Intelligence."""

from __future__ import annotations

import logging
import sys
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional

import fastapi
import torch
import ultralytics
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.config import Settings, get_settings
from app.schemas import ConfigResponse, HealthResponse
from app.vision.detector import discover_available_models
from app.vision.pipeline import VisionPipeline
from app.ws import TelemetryHub, router as ws_router


def _configure_logging(level: str) -> None:
    logging.basicConfig(
        level=getattr(logging, level.upper(), logging.INFO),
        format="%(asctime)s | %(levelname)-7s | %(name)s | %(message)s",
    )


def create_app(
    settings_override: Optional[Settings] = None,
    pipeline_override: Optional[VisionPipeline] = None,
) -> FastAPI:
    """Create and configure the FastAPI app (supports test dependency overrides)."""
    settings = settings_override or get_settings()
    _configure_logging(settings.log_level)
    logger = logging.getLogger("atlas.main")

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        pipeline = pipeline_override or VisionPipeline(settings=settings)
        executor = ThreadPoolExecutor(max_workers=2, thread_name_prefix="atlas-vision")
        app.state.settings = settings
        app.state.pipeline = pipeline
        app.state.executor = executor
        app.state.telemetry_hub = TelemetryHub()

        logger.info("Starting ATLAS Visual Intelligence backend...")
        pipeline.startup()
        try:
            yield
        finally:
            logger.info("Shutting down ATLAS Visual Intelligence backend...")
            executor.shutdown(wait=False, cancel_futures=True)

    app = FastAPI(
        title="ATLAS Visual Intelligence",
        version="1.1.0",
        lifespan=lifespan,
    )

    origins = settings.parsed_cors_origins()
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials=origins != ["*"],
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(ws_router)

    async def _health_payload() -> HealthResponse:
        pipeline: VisionPipeline = app.state.pipeline
        cuda_avail = torch.cuda.is_available()
        gpu_name: Optional[str] = None
        vram_total: Optional[float] = None
        vram_alloc: Optional[float] = None
        vram_res: Optional[float] = None

        if cuda_avail:
            gpu_name = torch.cuda.get_device_name(0)
            props = torch.cuda.get_device_properties(0)
            vram_total = round(props.total_memory / (1024 * 1024), 1)
            vram_alloc = round(torch.cuda.memory_allocated(0) / (1024 * 1024), 1)
            vram_res = round(torch.cuda.memory_reserved(0) / (1024 * 1024), 1)

        return HealthResponse(
            status="ok" if pipeline.detector.is_loaded else "initializing",
            device=pipeline.detector.device,
            cuda_available=cuda_avail,
            gpu_name=gpu_name,
            vram_total_mb=vram_total,
            vram_allocated_mb=vram_alloc,
            vram_reserved_mb=vram_res,
            fp16=pipeline.detector.use_fp16,
            yolo_model=pipeline.detector.active_model_name,
            yolo_requested_model=pipeline.detector.requested_model,
            sam_model=pipeline.segmenter.active_model_name,
            sam_enabled=settings.sam_enabled,
            sam_loaded=pipeline.segmenter.is_loaded,
            versions={
                "python": sys.version.split()[0],
                "fastapi": fastapi.__version__,
                "torch": torch.__version__,
                "cuda": str(torch.version.cuda or "none"),
                "ultralytics": ultralytics.__version__,
            },
        )

    async def _config_payload() -> ConfigResponse:
        pipeline: VisionPipeline = app.state.pipeline
        names_dict = pipeline.detector.class_names
        ordered_names = [names_dict[k] for k in sorted(names_dict.keys())]
        return ConfigResponse(
            yolo_model=pipeline.detector.active_model_name,
            available_yolo_models=discover_available_models(),
            sam_model=pipeline.segmenter.active_model_name,
            sam_enabled=settings.sam_enabled,
            conf_threshold=settings.conf_threshold,
            iou_threshold=settings.iou_threshold,
            max_detections=settings.max_detections,
            auth_required=bool(settings.token),
            class_names=ordered_names,
        )

    @app.get("/health", response_model=HealthResponse)
    async def health() -> HealthResponse:
        return await _health_payload()

    @app.get("/config", response_model=ConfigResponse)
    async def config() -> ConfigResponse:
        return await _config_payload()

    # Also expose /api/* aliases so production single-server mode works identically to Vite proxy
    @app.get("/api/health", response_model=HealthResponse, include_in_schema=False)
    async def api_health() -> HealthResponse:
        return await _health_payload()

    @app.get("/api/config", response_model=ConfigResponse, include_in_schema=False)
    async def api_config() -> ConfigResponse:
        return await _config_payload()

    if settings.serve_static:
        dist_dir = Path(__file__).resolve().parents[2] / "frontend" / "dist"
        if dist_dir.is_dir():
            app.mount("/", StaticFiles(directory=str(dist_dir), html=True), name="frontend")
            logger.info("Serving production frontend bundle from %s", dist_dir)
        else:
            logger.warning("ATLAS_SERVE_STATIC=true but %s does not exist.", dist_dir)

    return app


app = create_app()
