from __future__ import annotations

import os
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlparse, urlunparse
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


def _normalize_database_url(raw_url: str) -> str:
    cleaned = raw_url.strip()
    if not cleaned:
        return f"sqlite:///{(BASE_DIR / 'paygen.db').as_posix()}"

    if cleaned.startswith("postgres://"):
        cleaned = "postgresql://" + cleaned[len("postgres://") :]

    if cleaned.startswith("postgresql"):
        parsed = urlparse(cleaned)
        qs = parse_qs(parsed.query, keep_blank_values=True)
        if "sslmode" not in qs:
            qs["sslmode"] = ["require"]
            new_query = urlencode(qs, doseq=True)
            cleaned = urlunparse(parsed._replace(query=new_query))
    return cleaned


def _build_cors_origins() -> list[str]:
    defaults = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ]
    raw_sources = [
        os.getenv("FRONTEND_URL", ""),
        os.getenv("CORS_ORIGINS", ""),
    ]
    origins: list[str] = []
    seen: set[str] = set()

    for raw in [*defaults, *(item for src in raw_sources for item in src.split(","))]:
        cleaned = raw.strip().rstrip("/")
        if cleaned and cleaned not in seen:
            seen.add(cleaned)
            origins.append(cleaned)
    return origins


class Settings:
    """Application configuration loaded from environment variables."""

    APP_NAME: str = "PayGen AI — Intelligent Receipt & Financial Management System"
    VERSION: str = "1.0.0"

    # Database: defaults to local SQLite paygen.db when DATABASE_URL is empty/unset
    DATABASE_URL: str = _normalize_database_url(os.getenv("DATABASE_URL", ""))

    # Gemini AI
    GEMINI_API_KEY: str = os.getenv("GEMINI_API_KEY", "").strip()
    GEMINI_MODEL: str = (
        os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite").strip() or "gemini-3.5-flash-lite"
    )

    # LlamaParse (LlamaCloud Parse API v2)
    LLAMA_CLOUD_API_KEY: str = os.getenv("LLAMA_CLOUD_API_KEY", "").strip()
    LLAMAPARSE_DEFAULT_TIER: str = (
        os.getenv("LLAMAPARSE_DEFAULT_TIER", "cost_effective").strip() or "cost_effective"
    )

    # Owner Role (First-Acceptance Approval)
    OWNER_EMAIL: str = os.getenv("OWNER_EMAIL", "").strip().lower()

    # Frontend Base URL (for QR Receipt deep links)
    FRONTEND_URL: str = (
        os.getenv("FRONTEND_URL", "").split(",")[0].strip().rstrip("/")
        or "https://paygen-ui.onrender.com"
    )

    # Email Delivery (HTTPS APIs recommended on Render Free tier; SMTP IPv4 fallback for local/VPS)
    BREVO_API_KEY: str = os.getenv("BREVO_API_KEY", "").strip()
    RESEND_API_KEY: str = os.getenv("RESEND_API_KEY", "").strip()
    SMTP_HOST: str = os.getenv("SMTP_HOST", "smtp.gmail.com").strip() or "smtp.gmail.com"
    SMTP_PORT: int = int(os.getenv("SMTP_PORT", "587") or 587)
    SMTP_USER: str = os.getenv("SMTP_USER", "").strip()
    SMTP_PASS: str = os.getenv("SMTP_PASS", "").strip()
    SMTP_FROM: str = os.getenv("SMTP_FROM", "").strip()

    # Storage paths
    STORAGE_DIR: Path = BASE_DIR / "storage"
    PDF_DIR: Path = STORAGE_DIR / "pdfs"
    UPLOAD_DIR: Path = STORAGE_DIR / "uploads"
    LOGO_DIR: Path = STORAGE_DIR / "logos"

    # CORS
    CORS_ORIGINS: list[str] = _build_cors_origins()


settings = Settings()

# Ensure storage directories exist
for _path in (settings.STORAGE_DIR, settings.PDF_DIR, settings.UPLOAD_DIR, settings.LOGO_DIR):
    _path.mkdir(parents=True, exist_ok=True)
