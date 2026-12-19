"""Application configuration loaded from environment and .env."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

_ROOT_ENV = Path(__file__).resolve().parents[2] / ".env"
_BACKEND_ENV = Path(__file__).resolve().parents[1] / ".env"


class Settings(BaseSettings):
    """Runtime settings for ATLAS Visual Intelligence backend."""

    model_config = SettingsConfigDict(
        env_prefix="ATLAS_",
        env_file=(str(_ROOT_ENV), str(_BACKEND_ENV)),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    host: str = "0.0.0.0"
    port: int = 8000
    log_level: str = "INFO"

    token: str = ""
    cors_origins: str = "*"

    yolo_model: str = "yolo26n.pt"
    sam_model: str = "sam2.1_t.pt"
    sam_enabled: bool = True
    sam_track_interval: int = Field(default=3, ge=1, le=30)
    use_fp16: bool = True
    device: str = "auto"

    conf_threshold: float = Field(default=0.35, ge=0.01, le=0.99)
    iou_threshold: float = Field(default=0.45, ge=0.05, le=0.99)
    max_detections: int = Field(default=100, ge=1, le=500)

    serve_static: bool = False
    tunnel_token: str = ""

    debug_save_frames: bool = False
    debug_frame_dir: str = "./debug_frames"

    def parsed_cors_origins(self) -> List[str]:
        """Return normalized list of allowed CORS origins."""
        raw = self.cors_origins.strip()
        if not raw or raw == "*":
            return ["*"]
        return [origin.strip() for origin in raw.split(",") if origin.strip()]


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached Settings instance."""
    return Settings()
