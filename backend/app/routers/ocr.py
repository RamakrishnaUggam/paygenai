from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.models import Transaction
from app.routers.transactions import serialize_transaction
from app.routers.vendors import get_vendor_branding
from app.schemas import (
    CurrencyCode,
    LineItemInput,
    OcrApproveRequest,
    OcrExtractResponse,
    TransactionOut,
)
from app.services.local_ocr_service import LocalOcrError, parse_receipt_text
from app.services.math_validator import validate_and_compute_math
from app.services.pdf_engine import generate_receipt_pdf
from services.text_extraction import extract_text

router = APIRouter(prefix="/api/ocr", tags=["Smart OCR"])

ALLOWED_MIME_TYPES = {
    "image/png",
    "image/jpeg",
    "image/jpg",
    "image/webp",
    "application/pdf",
}

SUPPORTED_CURRENCIES = {"INR", "USD", "EUR", "GBP", "AED", "SGD", "JPY", "CAD", "AUD"}


@router.post("/extract", response_model=OcrExtractResponse)
async def extract_bill_ocr(
    file: UploadFile = File(...),
    tier: Optional[str] = Query(default=None),
):
    content_type = (file.content_type or "").lower()
    ext = Path(file.filename or "upload").suffix.lower()

    if content_type not in ALLOWED_MIME_TYPES:
        if ext == ".pdf":
            content_type = "application/pdf"
        elif ext == ".png":
            content_type = "image/png"
        elif ext in (".jpg", ".jpeg"):
            content_type = "image/jpeg"
        elif ext == ".webp":
            content_type = "image/webp"
        else:
            raise HTTPException(
                status_code=400,
                detail="Unsupported file format. Please upload a PNG, JPG, WEBP, or PDF invoice.",
            )

    file_bytes = await file.read()
    if not file_bytes:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    if len(file_bytes) > 15 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="File size exceeds 15MB limit.")

    safe_name = f"{uuid.uuid4().hex}_{Path(file.filename or 'bill').name}"
    saved_upload_path = settings.UPLOAD_DIR / safe_name
    saved_upload_path.write_bytes(file_bytes)

    try:
        extraction = await extract_text(
            file_path=saved_upload_path,
            tier=tier,
            output_format="markdown",
            mime_type=content_type,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except LocalOcrError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"OCR extraction failed: {exc}") from exc

    extracted = parse_receipt_text(
        raw_text=extraction.text,
        filename=file.filename or safe_name,
    )

    line_items = [
        LineItemInput(
            name=item.name or "Line Item",
            qty=item.qty if item.qty > 0 else 1.0,
            unit_price=max(0.0, item.unit_price),
            line_total=item.line_total,
        )
        for item in (extracted.items or [])
    ]
    if not line_items:
        line_items = [
            LineItemInput(
                name=f"Bill from {extracted.vendor_name}",
                qty=1.0,
                unit_price=max(0.0, extracted.total - extracted.tax + extracted.discount),
            )
        ]

    math_res = validate_and_compute_math(
        items=line_items,
        tax=max(0.0, extracted.tax),
        discount=max(0.0, extracted.discount),
        reported_subtotal=max(0.0, extracted.subtotal) if extracted.subtotal > 0 else None,
        reported_total=max(0.0, extracted.total) if extracted.total > 0 else None,
    )

    raw_curr = (extracted.currency or "INR").strip().upper()
    norm_currency: CurrencyCode = raw_curr if raw_curr in SUPPORTED_CURRENCIES else "INR"  # type: ignore[assignment]

    return OcrExtractResponse(
        vendor_name=extracted.vendor_name,
        vendor_gstin=extracted.vendor_gstin.strip().upper() if extracted.vendor_gstin else None,
        currency=norm_currency,
        invoice_number=extracted.invoice_number,
        date=extracted.date,
        category=extracted.category,
        department="Operations",
        subtotal=extracted.subtotal,
        extracted_total=extracted.total,
        math_validation=math_res,
        source_filename=file.filename or safe_name,
        model_used=extraction.engine_detail,
        ocr_provider_used=extraction.ocr_provider_used,
        raw_text=extraction.text,
    )


@router.post("/approve", response_model=TransactionOut, status_code=201)
def approve_and_save_expense(payload: OcrApproveRequest, db: Session = Depends(get_db)):
    try:
        math_res = validate_and_compute_math(
            items=payload.items,
            tax=payload.tax,
            discount=payload.discount,
            reported_total=payload.reported_total,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    tx = Transaction(
        owner_uid=payload.owner_uid,
        type="EXPENSE",
        status=payload.status,
        vendor_or_customer_name=payload.vendor_name.strip(),
        vendor_shop_name=payload.vendor_shop_name.strip() if payload.vendor_shop_name else None,
        vendor_gstin=payload.vendor_gstin.strip().upper() if payload.vendor_gstin else None,
        party_gstin=payload.party_gstin.strip().upper() if payload.party_gstin else None,
        currency=payload.currency,
        email=payload.email.strip() if payload.email else None,
        invoice_number=payload.invoice_number.strip(),
        category=payload.category.strip(),
        department=payload.department.strip(),
        items_json=json.dumps([item.model_dump() for item in math_res.items]),
        subtotal=Decimal(str(math_res.computed_subtotal)),
        tax=Decimal(str(math_res.tax)),
        discount=Decimal(str(math_res.discount)),
        total_amount=Decimal(str(math_res.computed_total)),
        payment_date=payload.payment_date or datetime.now(timezone.utc),
        is_paid=payload.is_paid,
    )
    db.add(tx)
    db.commit()
    db.refresh(tx)

    if tx.status == "SUCCESS":
        _, _, vendor_logo_data = get_vendor_branding(db, tx.owner_uid)
        pdf_path = generate_receipt_pdf(tx, vendor_logo_data=vendor_logo_data)
        tx.pdf_path = str(pdf_path)
        db.commit()
        db.refresh(tx)

    return serialize_transaction(tx, math_validation=math_res)
