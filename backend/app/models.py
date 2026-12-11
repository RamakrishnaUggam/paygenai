from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, Numeric, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    """Registered Firebase user with role and one-time first-acceptance approval state."""

    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    firebase_uid: Mapped[str] = mapped_column(String(128), nullable=False, unique=True, index=True)
    email: Mapped[str] = mapped_column(String(255), nullable=False, unique=True, index=True)
    display_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    role: Mapped[str] = mapped_column(String(20), nullable=False, default="VENDOR")  # OWNER | VENDOR
    approval_status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="PENDING", index=True
    )  # PENDING | APPROVED | REJECTED
    first_login_accepted: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class VendorProfile(Base):
    """Multi-vendor business profile storing shop name, GSTIN, currency, UPI ID, and logo."""

    __tablename__ = "vendor_profiles"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    owner_uid: Mapped[str] = mapped_column(String(128), nullable=False, unique=True, index=True)
    shop_name: Mapped[str] = mapped_column(String(255), nullable=False, default="PayGen Enterprise")
    gstin: Mapped[str | None] = mapped_column(String(32), nullable=True)
    default_currency: Mapped[str] = mapped_column(String(10), nullable=False, default="INR")
    business_email: Mapped[str | None] = mapped_column(String(255), nullable=True)
    business_address: Mapped[str | None] = mapped_column(Text, nullable=True)
    upi_id: Mapped[str | None] = mapped_column(String(120), nullable=True)
    logo_data: Mapped[str | None] = mapped_column(Text, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class Transaction(Base):
    """Unified financial transaction table strictly separating INCOME and EXPENSE."""

    __tablename__ = "transactions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    owner_uid: Mapped[str | None] = mapped_column(String(128), nullable=True, index=True)
    type: Mapped[str] = mapped_column(String(20), nullable=False, index=True)  # INCOME | EXPENSE
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="PENDING", index=True
    )  # SUCCESS | PENDING | FAILED | REFUNDED | CANCELLED
    vendor_or_customer_name: Mapped[str] = mapped_column(String(255), nullable=False)
    vendor_shop_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    vendor_gstin: Mapped[str | None] = mapped_column(String(32), nullable=True)
    party_gstin: Mapped[str | None] = mapped_column(String(32), nullable=True)
    currency: Mapped[str] = mapped_column(String(10), nullable=False, default="INR")
    email: Mapped[str | None] = mapped_column(String(255), nullable=True)
    invoice_number: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    category: Mapped[str] = mapped_column(String(100), nullable=False, default="Professional Services")
    department: Mapped[str] = mapped_column(String(100), nullable=False, default="General")
    items_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    subtotal: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    tax: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    discount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    total_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    payment_date: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    is_paid: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    pdf_path: Mapped[str | None] = mapped_column(String(500), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    designs: Mapped[list["ReceiptDesign"]] = relationship(
        "ReceiptDesign", back_populates="transaction", cascade="all, delete-orphan"
    )
    email_logs: Mapped[list["EmailLog"]] = relationship(
        "EmailLog", back_populates="transaction", cascade="all, delete-orphan"
    )


class ReceiptDesign(Base):
    """Stores AI-recommended and user-customized receipt layouts per transaction."""

    __tablename__ = "receipt_designs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    transaction_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("transactions.id", ondelete="CASCADE"), nullable=False, index=True
    )
    category: Mapped[str] = mapped_column(String(100), nullable=False)
    theme_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    logo_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    layout_type: Mapped[str] = mapped_column(String(80), nullable=False, default="corporate_modern")

    transaction: Mapped["Transaction"] = relationship("Transaction", back_populates="designs")


class SavedDesign(Base):
    """Stores reusable vendor receipt themes created with AI Designer."""

    __tablename__ = "saved_designs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    vendor_id: Mapped[str] = mapped_column(String(128), nullable=False, index=True, default="default-vendor")
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    prompt: Mapped[str | None] = mapped_column(Text, nullable=True)
    theme_config: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    is_default: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class EmailLog(Base):
    """Audit trail for all automated and manual SMTP receipt email deliveries."""

    __tablename__ = "email_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    transaction_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("transactions.id", ondelete="CASCADE"), nullable=False, index=True
    )
    recipient_email: Mapped[str] = mapped_column(String(255), nullable=False)
    subject: Mapped[str] = mapped_column(String(255), nullable=False)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="PENDING", index=True
    )  # PENDING | SENT | FAILED
    smtp_response: Mapped[str] = mapped_column(Text, nullable=False, default="")
    sent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    transaction: Mapped["Transaction"] = relationship("Transaction", back_populates="email_logs")


class VendorProduct(Base):
    """Per-vendor barcode-to-item catalog for instant barcode scanning in Create Receipt."""

    __tablename__ = "vendor_products"
    __table_args__ = (UniqueConstraint("owner_uid", "barcode", name="uq_vendor_product_barcode"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    owner_uid: Mapped[str] = mapped_column(String(128), nullable=False, index=True, default="default-vendor")
    barcode: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    unit_price: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
