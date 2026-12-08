from __future__ import annotations

import asyncio
import logging
import mimetypes
from dataclasses import dataclass
from pathlib import Path
from typing import Literal, Optional

from llama_cloud import AsyncLlamaCloud

from app.config import settings
from app.services.local_ocr_service import LocalOcrError, extract_text_locally

logger = logging.getLogger(__name__)

VALID_TIERS = ("fast", "cost_effective", "agentic", "agentic_plus")
VALID_FORMATS = ("markdown", "text")

# Per-event-loop semaphore limiting concurrent LlamaParse batch jobs to 3.
_LOOP_SEMAPHORES: dict[int, asyncio.Semaphore] = {}


def _get_semaphore() -> asyncio.Semaphore:
    loop = asyncio.get_running_loop()
    loop_id = id(loop)
    sem = _LOOP_SEMAPHORES.get(loop_id)
    if sem is None:
        sem = asyncio.Semaphore(3)
        _LOOP_SEMAPHORES[loop_id] = sem
    return sem


@dataclass
class TextExtractionResult:
    """Result returned by extract_text including provider attribution."""

    text: str
    ocr_provider_used: Literal["llamaparse", "fallback_ocr"]
    engine_detail: str
    tier_used: str

    def __str__(self) -> str:
        return self.text


def _resolve_tier(tier: Optional[str]) -> str:
    candidate = (tier or settings.LLAMAPARSE_DEFAULT_TIER or "cost_effective").strip().lower()
    if candidate not in VALID_TIERS:
        raise ValueError(
            f"Unsupported LlamaParse tier '{candidate}'. Expected one of: {', '.join(VALID_TIERS)}."
        )
    return candidate


def _resolve_mime_type(path: Path) -> str:
    ext = path.suffix.lower()
    if ext == ".pdf":
        return "application/pdf"
    if ext == ".png":
        return "image/png"
    if ext in (".jpg", ".jpeg"):
        return "image/jpeg"
    if ext == ".webp":
        return "image/webp"
    guessed, _ = mimetypes.guess_type(str(path))
    return guessed or "application/octet-stream"


def _extract_output_from_parse_response(result: object, output_format: str) -> str:
    """
    Extract markdown or plain text from LlamaCloud ParsingGetResponse.
    Requests expand=['text', 'markdown'] and falls back gracefully between formats.
    """
    markdown_full = getattr(result, "markdown_full", None)
    text_full = getattr(result, "text_full", None)

    markdown_pages_text = ""
    md_obj = getattr(result, "markdown", None)
    if md_obj is not None and getattr(md_obj, "pages", None):
        markdown_pages_text = "\n\n".join(
            page.markdown for page in md_obj.pages if getattr(page, "markdown", None)
        ).strip()

    text_pages_text = ""
    txt_obj = getattr(result, "text", None)
    if txt_obj is not None and getattr(txt_obj, "pages", None):
        text_pages_text = "\n\n".join(
            page.text for page in txt_obj.pages if getattr(page, "text", None)
        ).strip()

    md_content = (markdown_full or markdown_pages_text or "").strip()
    plain_content = (text_full or text_pages_text or "").strip()

    if output_format == "text":
        return plain_content or md_content
    return md_content or plain_content


def _run_local_fallback(path: Path, mime_type: str, tier_used: str) -> TextExtractionResult:
    file_bytes = path.read_bytes()
    raw_text, engine_label = extract_text_locally(
        file_bytes=file_bytes,
        mime_type=mime_type,
        filename=path.name,
    )
    return TextExtractionResult(
        text=raw_text,
        ocr_provider_used="fallback_ocr",
        engine_detail=engine_label,
        tier_used=tier_used,
    )


async def extract_text(
    file_path: str | Path,
    tier: Optional[str] = None,
    output_format: str = "markdown",
    mime_type: Optional[str] = None,
) -> TextExtractionResult:
    """
    Extract text/Markdown from a bill, receipt, image, or PDF using LlamaParse (Parse API v2).
    Falls back automatically to local OCR (RapidOCR / pdfplumber / PyMuPDF) if
    LLAMA_CLOUD_API_KEY is missing or if LlamaParse fails, times out, or returns empty text.
    """
    path = Path(file_path)
    if not path.exists() or not path.is_file():
        raise FileNotFoundError(f"File not found for OCR extraction: {path}")

    effective_tier = _resolve_tier(tier)
    fmt = (output_format or "markdown").strip().lower()
    if fmt not in VALID_FORMATS:
        raise ValueError(f"Unsupported output_format '{fmt}'. Expected 'markdown' or 'text'.")

    resolved_mime = mime_type or _resolve_mime_type(path)
    api_key = (settings.LLAMA_CLOUD_API_KEY or "").strip()

    if not api_key:
        logger.warning(
            "LLAMA_CLOUD_API_KEY is not configured; falling back to local OCR for '%s'.",
            path.name,
        )
        return await asyncio.to_thread(_run_local_fallback, path, resolved_mime, effective_tier)

    sem = _get_semaphore()
    try:
        async with sem:
            async with AsyncLlamaCloud(api_key=api_key, max_retries=5) as client:
                file_obj = await client.files.create(file=path, purpose="parse")
                file_id = file_obj.id
                try:
                    result = await client.parsing.parse(
                        file_id=file_id,
                        tier=effective_tier,  # type: ignore[arg-type]
                        version="latest",
                        expand=["text", "markdown"],
                    )
                finally:
                    try:
                        await client.files.delete(file_id)
                    except Exception as cleanup_exc:
                        logger.warning(
                            "Failed to delete LlamaCloud file '%s' after parsing: %s",
                            file_id,
                            cleanup_exc,
                        )

        extracted = _extract_output_from_parse_response(result, fmt)
        if extracted:
            return TextExtractionResult(
                text=extracted,
                ocr_provider_used="llamaparse",
                engine_detail=f"llamaparse:{effective_tier}",
                tier_used=effective_tier,
            )

        logger.warning(
            "LlamaParse returned empty content for '%s' (tier=%s); falling back to local OCR.",
            path.name,
            effective_tier,
        )
    except Exception as exc:
        logger.warning(
            "LlamaParse extraction failed for '%s' (tier=%s): %s. Falling back to local OCR.",
            path.name,
            effective_tier,
            exc,
        )

    try:
        return await asyncio.to_thread(_run_local_fallback, path, resolved_mime, effective_tier)
    except LocalOcrError:
        raise
