from __future__ import annotations

from collections.abc import Generator
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import settings


def _build_engine():
    db_url = settings.DATABASE_URL
    connect_args = {"check_same_thread": False} if db_url.startswith("sqlite") else {}
    return create_engine(
        db_url,
        connect_args=connect_args,
        pool_pre_ping=True,
        future=True,
    )


engine = _build_engine()
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, future=True)


class Base(DeclarativeBase):
    """Base SQLAlchemy declarative class."""


def get_db() -> Generator[Session, None, None]:
    """Yield a database session per request."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _ensure_transaction_columns() -> None:
    """Safely add new columns to an existing transactions table (SQLite/PostgreSQL)."""
    inspector = inspect(engine)
    if "transactions" not in inspector.get_table_names():
        return
    existing = {col["name"] for col in inspector.get_columns("transactions")}
    migrations = {
        "owner_uid": "VARCHAR(128)",
        "vendor_shop_name": "VARCHAR(255)",
        "vendor_gstin": "VARCHAR(32)",
        "party_gstin": "VARCHAR(32)",
        "currency": "VARCHAR(10) NOT NULL DEFAULT 'INR'",
    }
    with engine.begin() as conn:
        for col_name, col_def in migrations.items():
            if col_name not in existing:
                conn.execute(text(f"ALTER TABLE transactions ADD COLUMN {col_name} {col_def}"))


def _ensure_vendor_profile_columns() -> None:
    """Safely add upi_id and logo_data columns to existing vendor_profiles tables."""
    inspector = inspect(engine)
    if "vendor_profiles" not in inspector.get_table_names():
        return
    existing = {col["name"] for col in inspector.get_columns("vendor_profiles")}
    migrations = {
        "upi_id": "VARCHAR(120)",
        "logo_data": "TEXT",
    }
    is_postgres = not settings.DATABASE_URL.startswith("sqlite")
    with engine.begin() as conn:
        for col_name, col_def in migrations.items():
            if col_name not in existing:
                if is_postgres:
                    conn.execute(text(f"ALTER TABLE vendor_profiles ADD COLUMN IF NOT EXISTS {col_name} {col_def}"))
                else:
                    conn.execute(text(f"ALTER TABLE vendor_profiles ADD COLUMN {col_name} {col_def}"))


def init_db() -> None:
    """Create all database tables and ensure forward-compatible columns exist."""
    from app import models  # noqa: F401

    Base.metadata.create_all(bind=engine)
    _ensure_transaction_columns()
    _ensure_vendor_profile_columns()
