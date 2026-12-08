from __future__ import annotations

import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


class Settings:
    """Application configuration loaded from environment variables."""

    APP_NAME: str = "PayGen AI — Intelligent Receipt & Financial Management System"
    VERSION: str = "1.0.0"

    # Database: defaults to local SQLite paygen.db when DATABASE_URL is empty/unset
    _raw_db_url: str = os.getenv("DATABASE_URL", "").strip()
    DATABASE_URL: str = (
        _raw_db_url if _raw_db_url else f"sqlite:///{(BASE_DIR / 'paygen.db').as_posix()}"
    )

    # Gemini AI
    GEMINI_API_KEY: str = os.getenv("GEMINI_API_KEY", "").strip()
    GEMINI_MODEL: str = os.getenv("GEMINI_MODEL", "gemini-4-hydrogen").strip() or "gemini-4-hydrogen"

    # LlamaParse (LlamaCloud Parse API v2)
    LLAMA_CLOUD_API_KEY: str = os.getenv("LLAMA_CLOUD_API_KEY", "").strip()
    LLAMAPARSE_DEFAULT_TIER: str = (
        os.getenv("LLAMAPARSE_DEFAULT_TIER", "cost_effective").strip() or "cost_effective"
    )

    # Owner Role (First-Acceptance Approval)
    OWNER_EMAIL: str = os.getenv("OWNER_EMAIL", "").strip().lower()

    # SMTP Email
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
    CORS_ORIGINS: list[str] = [
        origin.strip()
        for origin in os.getenv(
            "CORS_ORIGINS",
            "http://localhost:5173,http://127.0.0.1:5173",
        ).split(",")
        if origin.strip()
    ]


settings = Settings()

# Ensure storage directories exist
for _path in (settings.STORAGE_DIR, settings.PDF_DIR, settings.UPLOAD_DIR, settings.LOGO_DIR):
    _path.mkdir(parents=True, exist_ok=True)
