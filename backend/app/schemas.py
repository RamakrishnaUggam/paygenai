from __future__ import annotations

import re
from datetime import datetime
from typing import Literal, Optional
from pydantic import BaseModel, Field, ValidationInfo, field_validator


TransactionType = Literal["INCOME", "EXPENSE"]
TransactionStatus = Literal["SUCCESS", "PENDING", "FAILED", "REFUNDED", "CANCELLED"]
EmailStatus = Literal["PENDING", "SENT", "FAILED"]
UserRole = Literal["OWNER", "VENDOR"]
ApprovalStatus = Literal["PENDING", "APPROVED", "REJECTED"]
CurrencyCode = Literal["INR", "USD", "EUR", "GBP", "AED", "SGD", "JPY", "CAD", "AUD"]
DesignCategory = Literal[
    "Education",
    "Retail",
    "Medical",
    "Professional Services",
    "Subscriptions",
]

DEFAULT_THEME_COLORS = {
    "primary_color": "#091E53",
    "secondary_color": "#174EA6",
    "accent_color": "#00C2E8",
    "surface_color": "#FFFFFF",
    "border_color": "#D5DFEA",
}


class UserSyncRequest(BaseModel):
    firebase_uid: str = Field(..., min_length=1, max_length=128)
    email: str = Field(..., min_length=3, max_length=255)
    display_name: Optional[str] = Field(default=None, max_length=255)


class UserOut(BaseModel):
    id: int
    firebase_uid: str
    email: str
    display_name: Optional[str] = None
    role: UserRole
    approval_status: ApprovalStatus
    first_login_accepted: bool
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class VendorProfileUpsert(BaseModel):
    owner_uid: str = Field(default="default-vendor", min_length=1, max_length=128)
    shop_name: str = Field(..., min_length=1, max_length=255)
    gstin: Optional[str] = Field(default=None, max_length=32)
    default_currency: CurrencyCode = "INR"
    business_email: Optional[str] = Field(default=None, max_length=255)
    business_address: Optional[str] = None
    upi_id: Optional[str] = Field(default=None, max_length=120)
    logo_data: Optional[str] = None

    @field_validator("gstin")
    @classmethod
    def normalize_gstin(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = v.strip().upper()
        return cleaned if cleaned else None

    @field_validator("upi_id")
    @classmethod
    def validate_upi_id(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = v.strip()
        if not cleaned:
            return None
        if not re.fullmatch(r"[A-Za-z0-9._-]{2,64}@[A-Za-z0-9.-]{2,64}", cleaned):
            raise ValueError("Invalid UPI ID format. Use handle@bank (e.g., merchant@okaxis).")
        return cleaned

    @field_validator("logo_data")
    @classmethod
    def validate_logo_data(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = v.strip()
        if not cleaned:
            return None
        if not re.match(r"^data:image/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=\s]+$", cleaned):
            raise ValueError("Logo must be a base64 PNG, JPG, or WEBP data URL.")
        if len(cleaned) > 7_200_000:
            raise ValueError("Logo file size must not exceed 5 MB.")
        return cleaned


class VendorProfileOut(BaseModel):
    id: int
    owner_uid: str
    shop_name: str
    gstin: Optional[str] = None
    default_currency: CurrencyCode
    business_email: Optional[str] = None
    business_address: Optional[str] = None
    upi_id: Optional[str] = None
    logo_data: Optional[str] = None
    updated_at: datetime

    model_config = {"from_attributes": True}


class VendorProductUpsert(BaseModel):
    owner_uid: str = Field(default="default-vendor", min_length=1, max_length=128)
    barcode: str = Field(..., min_length=1, max_length=128)
    name: str = Field(..., min_length=1, max_length=255)
    unit_price: float = Field(..., ge=0)


class VendorProductOut(BaseModel):
    id: int
    owner_uid: str
    barcode: str
    name: str
    unit_price: float
    updated_at: datetime

    model_config = {"from_attributes": True}


class VendorProductUpdate(BaseModel):
    barcode: Optional[str] = Field(default=None, min_length=1, max_length=128)
    name: Optional[str] = Field(default=None, min_length=1, max_length=255)
    unit_price: Optional[float] = Field(default=None, ge=0)


class VendorProductImportResult(BaseModel):
    created: int
    updated: int
    skipped: int
    errors: list[str] = Field(default_factory=list)
    products: list[VendorProductOut] = Field(default_factory=list)


class LineItemInput(BaseModel):
    """Single line item on a receipt or bill."""

    name: str = Field(..., min_length=1, max_length=255)
    qty: float = Field(..., gt=0)
    unit_price: float = Field(..., ge=0)
    line_total: Optional[float] = Field(default=None, ge=0)


class LineItemComputed(BaseModel):
    """Python-verified line item with exact recalculated line total."""

    name: str
    qty: float
    unit_price: float
    line_total: float


class MathValidationRequest(BaseModel):
    """Payload to verify line items, tax, discount, and totals in Python."""

    items: list[LineItemInput] = Field(..., min_length=1)
    tax: float = Field(default=0.0, ge=0)
    discount: float = Field(default=0.0, ge=0)
    reported_subtotal: Optional[float] = Field(default=None, ge=0)
    reported_total: Optional[float] = Field(default=None, ge=0)


class MathValidationResult(BaseModel):
    """Authoritative Python calculation and discrepancy report."""

    items: list[LineItemComputed]
    computed_subtotal: float
    tax: float
    discount: float
    computed_total: float
    reported_subtotal: Optional[float] = None
    reported_total: Optional[float] = None
    has_discrepancy: bool
    discrepancies: list[str] = Field(default_factory=list)


class ReceiptThemeConfig(BaseModel):
    """Validated JSON configuration for the AI Adaptive Receipt Designer."""

    layout_type: Literal["corporate_modern", "classic_ledger", "minimal_compact", "executive_split"] = "corporate_modern"
    header_style: Literal["banner_solid", "accent_stripe", "minimal_bordered", "split_badge"] = "banner_solid"
    table_style: Literal["solid_header", "striped_ledger", "bordered_grid", "minimal_clean"] = "solid_header"
    font_style: Literal["modern_sans", "classic_serif", "technical_mono"] = "modern_sans"
    primary_color: str = Field(default="#091E53", pattern=r"^#[0-9A-Fa-f]{6}$")
    secondary_color: str = Field(default="#174EA6", pattern=r"^#[0-9A-Fa-f]{6}$")
    accent_color: str = Field(default="#00C2E8", pattern=r"^#[0-9A-Fa-f]{6}$")
    surface_color: str = Field(default="#FFFFFF", pattern=r"^#[0-9A-Fa-f]{6}$")
    border_color: str = Field(default="#D5DFEA", pattern=r"^#[0-9A-Fa-f]{6}$")
    show_logo: bool = True
    show_tax_breakdown: bool = True
    show_discount_row: bool = True
    show_department_badge: bool = True
    show_payment_stamp: bool = True
    show_notes_footer: bool = True
    footer_note: str = "Thank you for your business. Generated and verified by PayGen AI."
    category_badge_label: str = "VERIFIED RECEIPT"
    rationale: str = ""

    @field_validator(
        "primary_color",
        "secondary_color",
        "accent_color",
        "surface_color",
        "border_color",
        mode="before",
    )
    @classmethod
    def normalize_hex_color(cls, v: object, info: ValidationInfo) -> str:
        fallback = DEFAULT_THEME_COLORS.get(info.field_name or "primary_color", "#091E53")
        if not isinstance(v, str):
            return fallback
        cleaned = v.strip().lstrip("#")
        if re.fullmatch(r"[0-9A-Fa-f]{3}", cleaned):
            cleaned = "".join(ch * 2 for ch in cleaned)
        if re.fullmatch(r"[0-9A-Fa-f]{6}", cleaned):
            return f"#{cleaned.upper()}"
        return fallback


class TransactionCreateRequest(BaseModel):
    """Manual receipt/bill creation payload."""

    owner_uid: Optional[str] = Field(default=None, max_length=128)
    type: TransactionType
    status: TransactionStatus = "PENDING"
    vendor_or_customer_name: str = Field(..., min_length=1, max_length=255)
    vendor_shop_name: Optional[str] = Field(default=None, max_length=255)
    vendor_gstin: Optional[str] = Field(default=None, max_length=32)
    party_gstin: Optional[str] = Field(default=None, max_length=32)
    currency: CurrencyCode = "INR"
    email: Optional[str] = Field(default=None, max_length=255)
    invoice_number: str = Field(..., min_length=1, max_length=100)
    category: str = Field(default="Professional Services", min_length=1, max_length=100)
    department: str = Field(default="General", min_length=1, max_length=100)
    items: list[LineItemInput] = Field(..., min_length=1)
    tax: float = Field(default=0.0, ge=0)
    discount: float = Field(default=0.0, ge=0)
    reported_subtotal: Optional[float] = Field(default=None, ge=0)
    reported_total: Optional[float] = Field(default=None, ge=0)
    payment_date: Optional[datetime] = None
    is_paid: Optional[bool] = None
    auto_send_email: bool = True
    design_config: Optional[ReceiptThemeConfig] = None
    saved_design_id: Optional[int] = None
    logo_url: Optional[str] = None

    @field_validator("email")
    @classmethod
    def normalize_email(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = v.strip()
        return cleaned if cleaned else None

    @field_validator("vendor_gstin", "party_gstin")
    @classmethod
    def normalize_gstin(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = v.strip().upper()
        return cleaned if cleaned else None


class TransactionStatusUpdate(BaseModel):
    status: TransactionStatus
    auto_send_email: bool = True


class TransactionPaidUpdate(BaseModel):
    is_paid: bool


class EmailLogOut(BaseModel):
    id: int
    transaction_id: int
    recipient_email: str
    subject: str
    status: EmailStatus
    smtp_response: str
    sent_at: datetime
    invoice_number: Optional[str] = None
    customer_name: Optional[str] = None

    model_config = {"from_attributes": True}


class ReceiptDesignOut(BaseModel):
    id: int
    transaction_id: int
    category: str
    theme: ReceiptThemeConfig
    logo_url: Optional[str] = None
    layout_type: str


class TransactionOut(BaseModel):
    id: int
    owner_uid: Optional[str] = None
    type: TransactionType
    status: TransactionStatus
    vendor_or_customer_name: str
    vendor_shop_name: Optional[str] = None
    vendor_gstin: Optional[str] = None
    party_gstin: Optional[str] = None
    currency: CurrencyCode
    email: Optional[str] = None
    invoice_number: str
    category: str
    department: str
    items: list[LineItemComputed]
    subtotal: float
    tax: float
    discount: float
    total_amount: float
    payment_date: datetime
    is_paid: bool
    pdf_path: Optional[str] = None
    pdf_exists: bool = False
    created_at: datetime
    math_validation: Optional[MathValidationResult] = None
    email_log: Optional[EmailLogOut] = None


class PublicReceiptOut(BaseModel):
    transaction: TransactionOut
    design: Optional[ReceiptDesignOut] = None
    receipt_url: str
    qr_url: Optional[str] = None
    upi_uri: Optional[str] = None
    has_upi_qr: bool = False
    upi_reminder: Optional[str] = None
    vendor_logo_data: Optional[str] = None


class SavedDesignCreateRequest(BaseModel):
    vendor_id: str = Field(default="default-vendor", min_length=1, max_length=128)
    name: str = Field(..., min_length=1, max_length=150)
    prompt: Optional[str] = None
    theme_config: ReceiptThemeConfig
    is_default: bool = False


class SavedDesignOut(BaseModel):
    id: int
    vendor_id: str
    name: str
    prompt: Optional[str] = None
    theme_config: ReceiptThemeConfig
    is_default: bool
    created_at: datetime


class GeminiOcrLineItem(BaseModel):
    """Structured schema passed to Gemini Vision OCR for each extracted item."""

    name: str = Field(description="Line item description or product/service name")
    qty: float = Field(default=1.0, description="Quantity purchased")
    unit_price: float = Field(default=0.0, description="Unit price before tax")


class GeminiOcrExtraction(BaseModel):
    """Structured schema passed to Gemini Vision OCR for bill extraction."""

    vendor_name: str = Field(description="Merchant or vendor shop/business name")
    vendor_gstin: Optional[str] = Field(default=None, description="Vendor GSTIN or Tax ID if printed on bill")
    currency: str = Field(default="INR", description="3-letter ISO currency code e.g. INR, USD, EUR, GBP")
    invoice_number: str = Field(description="Invoice or receipt identifier")
    date: str = Field(description="Invoice date in YYYY-MM-DD format if visible, else best estimate")
    category: str = Field(
        description="Expense category such as Rent, Utilities, Vendors, Assets, Software, Travel, Meals, Office Supplies"
    )
    items: list[GeminiOcrLineItem] = Field(description="Extracted line items")
    tax: float = Field(default=0.0, description="Total tax/GST amount on the bill")
    discount: float = Field(default=0.0, description="Total discount amount on the bill")
    total: float = Field(default=0.0, description="Printed grand total on the bill")


class OcrExtractResponse(BaseModel):
    """Response returned to the Review & Approve UI with Python math verification."""

    vendor_name: str
    vendor_gstin: Optional[str] = None
    currency: CurrencyCode
    invoice_number: str
    date: str
    category: str
    department: str
    subtotal: float = 0.0
    extracted_total: float
    math_validation: MathValidationResult
    source_filename: str
    model_used: str
    ocr_provider_used: Literal["llamaparse", "fallback_ocr"] = "fallback_ocr"
    raw_text: str = ""


class OcrApproveRequest(BaseModel):
    """User-reviewed & approved expense bill saved to DB."""

    owner_uid: Optional[str] = Field(default=None, max_length=128)
    vendor_name: str = Field(..., min_length=1, max_length=255)
    vendor_shop_name: Optional[str] = Field(default=None, max_length=255)
    vendor_gstin: Optional[str] = Field(default=None, max_length=32)
    party_gstin: Optional[str] = Field(default=None, max_length=32)
    currency: CurrencyCode = "INR"
    email: Optional[str] = None
    invoice_number: str = Field(..., min_length=1, max_length=100)
    category: str = Field(..., min_length=1, max_length=100)
    department: str = Field(default="Operations", min_length=1, max_length=100)
    items: list[LineItemInput] = Field(..., min_length=1)
    tax: float = Field(default=0.0, ge=0)
    discount: float = Field(default=0.0, ge=0)
    reported_total: Optional[float] = Field(default=None, ge=0)
    payment_date: Optional[datetime] = None
    status: TransactionStatus = "SUCCESS"
    is_paid: bool = True


class DesignRecommendRequest(BaseModel):
    category: str = Field(default="General", min_length=1, max_length=100)
    purpose: str = Field(default="", max_length=1000)
    prompt: Optional[str] = Field(default=None, max_length=1000)
    brand_name: Optional[str] = "PayGen Enterprise"


class DesignSaveRequest(BaseModel):
    transaction_id: int
    category: str
    theme: ReceiptThemeConfig
    logo_url: Optional[str] = None
    regenerate_pdf: bool = True


class ReconciliationAlert(BaseModel):
    id: str
    severity: Literal["high", "medium", "low"]
    alert_type: Literal["MISSING_PDF", "DUPLICATE_INVOICE", "UNPAID_EXPENSE"]
    title: str
    description: str
    transaction_ids: list[int]
    invoice_number: Optional[str] = None


class AnalyticsOverview(BaseModel):
    total_revenue: float
    total_expenses: float
    net_cash: float
    pending_unpaid_count: int
    pending_unpaid_amount: float
    income_status_counts: dict[str, int]
    refund_cancel_history: list[TransactionOut]
    revenue_trends: dict[str, list[dict[str, float | str]]]
    expense_by_vendor: list[dict[str, float | str]]
    expense_by_department: list[dict[str, float | str]]
    reconciliation_alerts: list[ReconciliationAlert]
