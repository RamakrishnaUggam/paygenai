from __future__ import annotations

import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.models import ReceiptDesign, Transaction
from app.schemas import (
    DesignRecommendRequest,
    DesignSaveRequest,
    ReceiptDesignOut,
    ReceiptThemeConfig,
)
from app.services.gemini_service import (
    GeminiRateLimitError,
    GeminiServiceError,
    recommend_receipt_design_with_gemini,
)
from app.services.pdf_engine import generate_receipt_pdf

router = APIRouter(prefix="/api/designs", tags=["AI Receipt Designer"])


@router.post("/recommend", response_model=ReceiptThemeConfig)
def recommend_design(payload: DesignRecommendRequest):
    try:
        return recommend_receipt_design_with_gemini(
            category=payload.category,
            purpose=payload.purpose,
            brand_name=payload.brand_name or "PayGen Enterprise",
        )
    except GeminiRateLimitError as exc:
        raise HTTPException(status_code=429, detail=str(exc)) from exc
    except GeminiServiceError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.post("/upload-logo")
async def upload_logo(file: UploadFile = File(...)):
    ext = Path(file.filename or "").suffix.lower()
    if ext not in {".png", ".jpg", ".jpeg", ".webp"}:
        raise HTTPException(status_code=400, detail="Logo must be PNG, JPG, or WEBP.")
    data = await file.read()
    if not data or len(data) > 5 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Logo must be non-empty and under 5MB.")

    filename = f"logo_{uuid.uuid4().hex}{ext}"
    (settings.LOGO_DIR / filename).write_bytes(data)
    return {"logo_url": f"/static/logos/{filename}"}


@router.post("/save", response_model=ReceiptDesignOut)
def save_design_and_render_pdf(payload: DesignSaveRequest, db: Session = Depends(get_db)):
    tx = db.query(Transaction).filter(Transaction.id == payload.transaction_id).first()
    if not tx:
        raise HTTPException(status_code=404, detail=f"Transaction #{payload.transaction_id} not found.")

    existing = (
        db.query(ReceiptDesign)
        .filter(ReceiptDesign.transaction_id == tx.id)
        .order_by(ReceiptDesign.id.desc())
        .first()
    )
    if existing:
        existing.category = payload.category
        existing.theme_json = payload.theme.model_dump_json()
        existing.logo_url = payload.logo_url
        existing.layout_type = payload.theme.layout_type
        design = existing
    else:
        design = ReceiptDesign(
            transaction_id=tx.id,
            category=payload.category,
            theme_json=payload.theme.model_dump_json(),
            logo_url=payload.logo_url,
            layout_type=payload.theme.layout_type,
        )
        db.add(design)

    db.commit()
    db.refresh(design)

    if payload.regenerate_pdf:
        if tx.status != "SUCCESS":
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Design saved, but PDF generation blocked: "
                    f"transaction #{tx.id} has status '{tx.status}' (must be 'SUCCESS')."
                ),
            )
        pdf_path = generate_receipt_pdf(tx, design=design)
        tx.pdf_path = str(pdf_path)
        db.commit()

    return ReceiptDesignOut(
        id=design.id,
        transaction_id=design.transaction_id,
        category=design.category,
        theme=ReceiptThemeConfig.model_validate_json(design.theme_json),
        logo_url=design.logo_url,
        layout_type=design.layout_type,
    )


@router.get("/transaction/{transaction_id}", response_model=ReceiptDesignOut | None)
def get_design_for_transaction(transaction_id: int, db: Session = Depends(get_db)):
    design = (
        db.query(ReceiptDesign)
        .filter(ReceiptDesign.transaction_id == transaction_id)
        .order_by(ReceiptDesign.id.desc())
        .first()
    )
    if not design:
        return None
    return ReceiptDesignOut(
        id=design.id,
        transaction_id=design.transaction_id,
        category=design.category,
        theme=ReceiptThemeConfig.model_validate_json(design.theme_json),
        logo_url=design.logo_url,
        layout_type=design.layout_type,
    )
