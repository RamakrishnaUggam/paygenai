from __future__ import annotations

from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.staticfiles import StaticFiles

from app.config import settings
from app.database import init_db
from app.routers import analytics, auth, designs, emails, ocr, transactions, vendors


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.VERSION,
    description="Enterprise Receipt & Financial Management System with Gemini AI, ReportLab PDF, and Gmail SMTP.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.add_middleware(GZipMiddleware, minimum_size=500)

app.mount("/static/logos", StaticFiles(directory=str(settings.LOGO_DIR)), name="logos")
app.mount("/static/pdfs", StaticFiles(directory=str(settings.PDF_DIR)), name="pdfs")

app.include_router(auth.router)
app.include_router(transactions.router)
app.include_router(ocr.router)
app.include_router(designs.router)
app.include_router(analytics.router)
app.include_router(emails.router)
app.include_router(vendors.router)


@app.get("/")
def root_status():
    return {
        "status": "ok",
        "app": "PayGen AI API",
        "version": settings.VERSION,
        "health": "/api/health",
        "docs": "/docs",
        "frontend_url": settings.FRONTEND_URL,
    }


@app.get("/api/health")
def health_check():
    db_type = "sqlite" if settings.DATABASE_URL.startswith("sqlite") else "postgresql"
    gemini_configured = bool(
        settings.GEMINI_API_KEY and settings.GEMINI_API_KEY != "your_gemini_api_key_here"
    )
    brevo_configured = bool(settings.BREVO_API_KEY)
    resend_configured = bool(settings.RESEND_API_KEY)
    smtp_configured = bool(settings.SMTP_USER and settings.SMTP_PASS)
    email_provider = (
        "brevo"
        if brevo_configured
        else "resend"
        if resend_configured
        else "smtp"
        if smtp_configured
        else "unconfigured"
    )
    return {
        "status": "ok",
        "app": "PayGen AI",
        "version": settings.VERSION,
        "database": db_type,
        "gemini_model": settings.GEMINI_MODEL,
        "gemini_configured": gemini_configured,
        "brevo_configured": brevo_configured,
        "resend_configured": resend_configured,
        "smtp_configured": smtp_configured,
        "email_provider": email_provider,
    }
