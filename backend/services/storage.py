"""
Local disk storage adapter for InteriorSaaS.

Persists call recordings, Mumbai per-room site photos, and Indian GST invoice PDFs
under `./local_storage` (mounted at `/files` via FastAPI StaticFiles).
"""

from __future__ import annotations

import re
import uuid
from pathlib import Path

from fastapi import UploadFile

from database import BACKEND_DIR, settings

SAFE_FILENAME_RE = re.compile(r"[^A-Za-z0-9._-]+")


class LocalStorageService:
    """Tenant-scoped local filesystem storage helper."""

    def __init__(
        self,
        base_dir: str | Path | None = None,
        url_prefix: str | None = None,
    ) -> None:
        if base_dir is None:
            self.base_dir = settings.get_storage_dir()
        else:
            raw = Path(base_dir)
            self.base_dir = raw.resolve() if raw.is_absolute() else (BACKEND_DIR / raw).resolve()
        self.url_prefix = (url_prefix or settings.FILES_URL_PREFIX).rstrip("/")
        self.base_dir.mkdir(parents=True, exist_ok=True)

    @staticmethod
    def sanitize_filename(filename: str | None, fallback: str = "file.bin") -> str:
        raw_name = Path(filename or fallback).name
        cleaned = SAFE_FILENAME_RE.sub("_", raw_name).strip("._")
        return cleaned or fallback

    def _safe_resolve(self, relative_path: str) -> Path:
        clean_rel = relative_path.replace("\\", "/").lstrip("/")
        target = (self.base_dir / clean_rel).resolve()
        if self.base_dir not in target.parents and target != self.base_dir:
            raise ValueError(f"Unsafe storage path outside base_dir: {relative_path}")
        return target

    def build_public_url(self, relative_path: str) -> str:
        clean_rel = relative_path.replace("\\", "/").lstrip("/")
        return f"{self.url_prefix}/{clean_rel}"

    def save_bytes(self, content: bytes, relative_path: str) -> tuple[str, str]:
        """Write raw bytes to a relative path under `./local_storage`."""
        clean_rel = relative_path.replace("\\", "/").lstrip("/")
        dest = self._safe_resolve(clean_rel)
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(content)
        return clean_rel, self.build_public_url(clean_rel)

    async def save_upload(
        self,
        upload: UploadFile,
        relative_dir: str,
        *,
        fallback_name: str = "upload.bin",
    ) -> tuple[str, str]:
        """Persist a FastAPI UploadFile into a tenant-scoped subfolder."""
        safe_name = self.sanitize_filename(upload.filename, fallback=fallback_name)
        unique_name = f"{uuid.uuid4().hex[:10]}_{safe_name}"
        clean_dir = relative_dir.replace("\\", "/").strip("/")
        relative_path = f"{clean_dir}/{unique_name}"
        content = await upload.read()
        return self.save_bytes(content, relative_path)

    def save_call_audio_path(self, studio_id: int, project_id: int) -> str:
        return f"studios/{studio_id}/projects/{project_id}/calls"

    def save_room_photo_dir(self, studio_id: int, project_id: int, room_id: int) -> str:
        return f"studios/{studio_id}/projects/{project_id}/rooms/{room_id}"

    def build_invoice_pdf_relpath(
        self, studio_id: int, financial_year: str, invoice_number: str
    ) -> str:
        safe_inv = SAFE_FILENAME_RE.sub("_", invoice_number)
        safe_fy = SAFE_FILENAME_RE.sub("_", financial_year)
        return f"studios/{studio_id}/invoices/{safe_fy}/{safe_inv}.pdf"

    def get_absolute_path(self, relative_path: str) -> Path:
        return self._safe_resolve(relative_path)


storage_service = LocalStorageService()
