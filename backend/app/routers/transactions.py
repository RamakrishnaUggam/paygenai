from __future__ import annotations

import json
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse, Response
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import EmailLog, ReceiptDesign, SavedDesign, Transaction
from app.routers.vendors import get_vendor_branding
from app.schemas import (
    EmailLogOut,
    LineItemComputed,
    MathValidationRequest,
    MathValidationResult,
    PublicReceiptOut,
    ReceiptDesignOut,
    ReceiptThemeConfig,
    TransactionCreateRequest,
    TransactionOut,
    TransactionPaidUpdate,
    TransactionStatusUpdate,
)
from app.services.email_service import send_receipt_email
from app.services.math_validator import validate_and_compute_math
from app.services.pdf_engine import generate_receipt_pdf
from app.services.qr_service import (
    build_upi_payment_uri,
    generate_receipt_qr_png,
    get_public_receipt_url,
    should_show_upi_qr,
)

router = APIRouter(prefix="/api/transactions", tags=["Transactions"])


def serialize_email_log(log: Optional[EmailLog], tx: Optional[Transaction] = None) -> Optional[EmailLogOut]:
    if log is None:
        return None
    return EmailLogOut(
        id=log.id,
        transaction_id=log.transaction_id,
        recipient_email=log.recipient_email,
        subject=log.subject,
        status=log.status,  # type: ignore[arg-type]
        smtp_response=log.smtp_response,
        sent_at=log.sent_at,
        invoice_number=tx.invoice_number if tx else None,
        customer_name=tx.vendor_or_customer_name if tx else None,
    )


def serialize_transaction(
    tx: Transaction,
    math_validation: Optional[MathValidationResult] = None,
    latest_email_log: Optional[EmailLog] = None,
) -> TransactionOut:
    raw_items = json.loads(tx.items_json or "[]")
    items = [LineItemComputed(**item) for item in raw_items]
    pdf_exists = bool(tx.pdf_path and Path(tx.pdf_path).exists())
    return TransactionOut(
        id=tx.id,
        owner_uid=tx.owner_uid,
        type=tx.type,  # type: ignore[arg-type]
        status=tx.status,  # type: ignore[arg-type]
        vendor_or_customer_name=tx.vendor_or_customer_name,
        vendor_shop_name=tx.vendor_shop_name,
        vendor_gstin=tx.vendor_gstin,
        party_gstin=tx.party_gstin,
        currency=(tx.currency or "INR"),  # type: ignore[arg-type]
        email=tx.email,
        invoice_number=tx.invoice_number,
        category=tx.category,
        department=tx.department,
        items=items,
        subtotal=float(tx.subtotal),
        tax=float(tx.tax),
        discount=float(tx.discount),
        total_amount=float(tx.total_amount),
        payment_date=tx.payment_date,
        is_paid=tx.is_paid,
        pdf_path=tx.pdf_path,
        pdf_exists=pdf_exists,
        created_at=tx.created_at,
        math_validation=math_validation,
        email_log=serialize_email_log(latest_email_log, tx),
    )


@router.post("/validate-math", response_model=MathValidationResult)
def preview_math_validation(payload: MathValidationRequest):
    """Independently recalculate totals in Python."""
    try:
        return validate_and_compute_math(
            items=payload.items,
            tax=payload.tax,
            discount=payload.discount,
            reported_subtotal=payload.reported_subtotal,
            reported_total=payload.reported_total,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("", response_model=list[TransactionOut])
def list_transactions(
    type: Optional[str] = Query(default=None, pattern="^(INCOME|EXPENSE)$"),
    status: Optional[str] = Query(default=None, pattern="^(SUCCESS|PENDING|FAILED|REFUNDED|CANCELLED)$"),
    owner_uid: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    query = db.query(Transaction)
    if type:
        query = query.filter(Transaction.type == type)
    if status:
        query = query.filter(Transaction.status == status)
    if owner_uid:
        query = query.filter(Transaction.owner_uid == owner_uid)
    rows = query.order_by(Transaction.payment_date.desc(), Transaction.id.desc()).all()

    latest_logs_by_tx: dict[int, EmailLog] = {}
    if rows:
        tx_ids = [tx.id for tx in rows]
        logs = (
            db.query(EmailLog)
            .filter(EmailLog.transaction_id.in_(tx_ids))
            .order_by(EmailLog.sent_at.desc(), EmailLog.id.desc())
            .all()
        )
        for log in logs:
            if log.transaction_id not in latest_logs_by_tx:
                latest_logs_by_tx[log.transaction_id] = log

    return [
        serialize_transaction(tx, latest_email_log=latest_logs_by_tx.get(tx.id))
        for tx in rows
    ]


@router.post("", response_model=TransactionOut, status_code=201)
def create_transaction(payload: TransactionCreateRequest, db: Session = Depends(get_db)):
    try:
        math_res = validate_and_compute_math(
            items=payload.items,
            tax=payload.tax,
            discount=payload.discount,
            reported_subtotal=payload.reported_subtotal,
            reported_total=payload.reported_total,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    is_paid = payload.is_paid if payload.is_paid is not None else (payload.status == "SUCCESS")
    tx = Transaction(
        owner_uid=payload.owner_uid,
        type=payload.type,
        status=payload.status,
        vendor_or_customer_name=payload.vendor_or_customer_name.strip(),
        vendor_shop_name=payload.vendor_shop_name.strip() if payload.vendor_shop_name else None,
        vendor_gstin=payload.vendor_gstin,
        party_gstin=payload.party_gstin,
        currency=payload.currency,
        email=payload.email,
        invoice_number=payload.invoice_number.strip(),
        category=payload.category.strip(),
        department=payload.department.strip(),
        items_json=json.dumps([item.model_dump() for item in math_res.items]),
        subtotal=Decimal(str(math_res.computed_subtotal)),
        tax=Decimal(str(math_res.tax)),
        discount=Decimal(str(math_res.discount)),
        total_amount=Decimal(str(math_res.computed_total)),
        payment_date=payload.payment_date or datetime.now(timezone.utc),
        is_paid=is_paid,
    )
    db.add(tx)
    db.commit()
    db.refresh(tx)

    design: Optional[ReceiptDesign] = None
    if payload.saved_design_id is not None:
        saved = db.query(SavedDesign).filter(SavedDesign.id == payload.saved_design_id).first()
        if not saved:
            raise HTTPException(
                status_code=404, detail=f"Saved design #{payload.saved_design_id} not found."
            )
        theme = ReceiptThemeConfig.model_validate_json(saved.theme_config or "{}")
        design = ReceiptDesign(
            transaction_id=tx.id,
            category=tx.category,
            theme_json=theme.model_dump_json(),
            logo_url=payload.logo_url,
            layout_type=theme.layout_type,
        )
        db.add(design)
        db.commit()
        db.refresh(design)
    elif payload.design_config is not None or payload.logo_url:
        theme = payload.design_config
        design = ReceiptDesign(
            transaction_id=tx.id,
            category=tx.category,
            theme_json=theme.model_dump_json() if theme else "{}",
            logo_url=payload.logo_url,
            layout_type=theme.layout_type if theme else "corporate_modern",
        )
        db.add(design)
        db.commit()
        db.refresh(design)

    _, vendor_upi_id, vendor_logo_data = get_vendor_branding(db, tx.owner_uid)

    email_log: Optional[EmailLog] = None
    if tx.status == "SUCCESS" or (tx.status == "PENDING" and tx.type == "INCOME"):
        pdf_path = generate_receipt_pdf(
            tx,
            design=design,
            vendor_upi_id=vendor_upi_id,
            vendor_logo_data=vendor_logo_data,
        )
        tx.pdf_path = str(pdf_path)
        db.commit()
        db.refresh(tx)

        if tx.status == "SUCCESS" and tx.type == "INCOME" and tx.email and payload.auto_send_email:
            email_log = send_receipt_email(db, tx)

    return serialize_transaction(tx, math_validation=math_res, latest_email_log=email_log)


@router.get("/public/{transaction_id}", response_model=PublicReceiptOut)
def get_public_receipt(transaction_id: int, db: Session = Depends(get_db)):
    tx = db.query(Transaction).filter(Transaction.id == transaction_id).first()
    if not tx:
        raise HTTPException(status_code=404, detail=f"Receipt #{transaction_id} not found.")
    if tx.status != "SUCCESS" and not (tx.status == "PENDING" and tx.type == "INCOME"):
        raise HTTPException(
            status_code=400,
            detail="Public receipt view is only available for SUCCESS receipts or PENDING INCOME bills.",
        )

    design = (
        db.query(ReceiptDesign)
        .filter(ReceiptDesign.transaction_id == tx.id)
        .order_by(ReceiptDesign.id.desc())
        .first()
    )
    design_out: Optional[ReceiptDesignOut] = None
    if design:
        try:
            theme = ReceiptThemeConfig.model_validate_json(design.theme_json or "{}")
        except Exception:
            theme = ReceiptThemeConfig()
        design_out = ReceiptDesignOut(
            id=design.id,
            transaction_id=design.transaction_id,
            category=design.category,
            theme=theme,
            logo_url=design.logo_url,
            layout_type=design.layout_type,
        )

    shop_name, vendor_upi_id, vendor_logo_data = get_vendor_branding(db, tx.owner_uid)
    has_upi_qr = should_show_upi_qr(tx.type, tx.status, vendor_upi_id)
    upi_uri: Optional[str] = None
    qr_url: Optional[str] = None
    upi_reminder: Optional[str] = None

    if has_upi_qr and vendor_upi_id:
        upi_uri = build_upi_payment_uri(
            upi_id=vendor_upi_id,
            business_name=(tx.vendor_shop_name or shop_name or "PayGen Enterprise"),
            amount=float(tx.total_amount),
            invoice_number=tx.invoice_number,
        )
        qr_url = f"/api/transactions/public/{tx.id}/qr"
    elif tx.type == "INCOME" and tx.status == "PENDING":
        upi_reminder = "Add your UPI ID in Vendor Profile to display a Scan-to-Pay UPI QR code."

    return PublicReceiptOut(
        transaction=serialize_transaction(tx),
        design=design_out,
        receipt_url=get_public_receipt_url(tx.id),
        qr_url=qr_url,
        upi_uri=upi_uri,
        has_upi_qr=has_upi_qr,
        upi_reminder=upi_reminder,
        vendor_logo_data=vendor_logo_data,
    )


@router.get("/public/{transaction_id}/qr")
def get_public_receipt_qr(transaction_id: int, db: Session = Depends(get_db)):
    tx = db.query(Transaction).filter(Transaction.id == transaction_id).first()
    if not tx:
        raise HTTPException(status_code=404, detail=f"Receipt #{transaction_id} not found.")
    shop_name, vendor_upi_id, _ = get_vendor_branding(db, tx.owner_uid)
    if not should_show_upi_qr(tx.type, tx.status, vendor_upi_id) or not vendor_upi_id:
        raise HTTPException(
            status_code=400,
            detail="QR codes are only generated for PENDING INCOME bills with a configured Vendor UPI ID.",
        )
    upi_uri = build_upi_payment_uri(
        upi_id=vendor_upi_id,
        business_name=(tx.vendor_shop_name or shop_name or "PayGen Enterprise"),
        amount=float(tx.total_amount),
        invoice_number=tx.invoice_number,
    )
    png_bytes = generate_receipt_qr_png(upi_uri)
    return Response(content=png_bytes, media_type="image/png")


@router.get("/{transaction_id}", response_model=TransactionOut)
def get_transaction(transaction_id: int, db: Session = Depends(get_db)):
    tx = db.query(Transaction).filter(Transaction.id == transaction_id).first()
    if not tx:
        raise HTTPException(status_code=404, detail=f"Transaction #{transaction_id} not found.")
    latest_log = (
        db.query(EmailLog)
        .filter(EmailLog.transaction_id == tx.id)
        .order_by(EmailLog.sent_at.desc(), EmailLog.id.desc())
        .first()
    )
    return serialize_transaction(tx, latest_email_log=latest_log)


@router.patch("/{transaction_id}/status", response_model=TransactionOut)
def update_transaction_status(
    transaction_id: int,
    payload: TransactionStatusUpdate,
    db: Session = Depends(get_db),
):
    tx = db.query(Transaction).filter(Transaction.id == transaction_id).first()
    if not tx:
        raise HTTPException(status_code=404, detail=f"Transaction #{transaction_id} not found.")

    tx.status = payload.status
    if payload.status == "SUCCESS":
        tx.is_paid = True
    elif payload.status in ("REFUNDED", "CANCELLED", "FAILED"):
        tx.is_paid = False
    db.commit()
    db.refresh(tx)

    email_log: Optional[EmailLog] = None
    if tx.status == "SUCCESS" or (tx.status == "PENDING" and tx.type == "INCOME"):
        design = (
            db.query(ReceiptDesign)
            .filter(ReceiptDesign.transaction_id == tx.id)
            .order_by(ReceiptDesign.id.desc())
            .first()
        )
        _, vendor_upi_id, vendor_logo_data = get_vendor_branding(db, tx.owner_uid)
        pdf_path = generate_receipt_pdf(
            tx,
            design=design,
            vendor_upi_id=vendor_upi_id,
            vendor_logo_data=vendor_logo_data,
        )
        tx.pdf_path = str(pdf_path)
        db.commit()
        db.refresh(tx)

        if tx.status == "SUCCESS" and tx.type == "INCOME" and tx.email and payload.auto_send_email:
            email_log = send_receipt_email(db, tx)

    return serialize_transaction(tx, latest_email_log=email_log)


@router.patch("/{transaction_id}/paid", response_model=TransactionOut)
def update_paid_status(
    transaction_id: int,
    payload: TransactionPaidUpdate,
    db: Session = Depends(get_db),
):
    tx = db.query(Transaction).filter(Transaction.id == transaction_id).first()
    if not tx:
        raise HTTPException(status_code=404, detail=f"Transaction #{transaction_id} not found.")
    tx.is_paid = payload.is_paid
    db.commit()
    db.refresh(tx)
    return serialize_transaction(tx)


@router.post("/{transaction_id}/generate-pdf", response_model=TransactionOut)
def generate_pdf_for_transaction(transaction_id: int, db: Session = Depends(get_db)):
    tx = db.query(Transaction).filter(Transaction.id == transaction_id).first()
    if not tx:
        raise HTTPException(status_code=404, detail=f"Transaction #{transaction_id} not found.")
    if tx.status != "SUCCESS" and not (tx.status == "PENDING" and tx.type == "INCOME"):
        raise HTTPException(
            status_code=400,
            detail=(
                f"Transaction #{transaction_id} has status '{tx.status}'. "
                "ReportLab PDFs are only generated for verified 'SUCCESS' transactions or pending 'INCOME' bills."
            ),
        )

    design = (
        db.query(ReceiptDesign)
        .filter(ReceiptDesign.transaction_id == tx.id)
        .order_by(ReceiptDesign.id.desc())
        .first()
    )
    _, vendor_upi_id, vendor_logo_data = get_vendor_branding(db, tx.owner_uid)
    pdf_path = generate_receipt_pdf(
        tx,
        design=design,
        vendor_upi_id=vendor_upi_id,
        vendor_logo_data=vendor_logo_data,
    )
    tx.pdf_path = str(pdf_path)
    db.commit()
    db.refresh(tx)
    return serialize_transaction(tx)


@router.get("/{transaction_id}/pdf")
def download_transaction_pdf(transaction_id: int, db: Session = Depends(get_db)):
    tx = db.query(Transaction).filter(Transaction.id == transaction_id).first()
    if not tx:
        raise HTTPException(status_code=404, detail=f"Transaction #{transaction_id} not found.")
    if tx.status != "SUCCESS" and not (tx.status == "PENDING" and tx.type == "INCOME"):
        raise HTTPException(
            status_code=400,
            detail="PDF receipts are only available for verified SUCCESS transactions or pending INCOME bills.",
        )
    if not tx.pdf_path or not Path(tx.pdf_path).exists():
        design = (
            db.query(ReceiptDesign)
            .filter(ReceiptDesign.transaction_id == tx.id)
            .order_by(ReceiptDesign.id.desc())
            .first()
        )
        _, vendor_upi_id, vendor_logo_data = get_vendor_branding(db, tx.owner_uid)
        pdf_path = generate_receipt_pdf(
            tx,
            design=design,
            vendor_upi_id=vendor_upi_id,
            vendor_logo_data=vendor_logo_data,
        )
        tx.pdf_path = str(pdf_path)
        db.commit()
        db.refresh(tx)
    return FileResponse(
        path=tx.pdf_path,
        media_type="application/pdf",
        filename=f"Payment_Receipt_{tx.invoice_number}.pdf",
    )


@router.delete("/{transaction_id}")
def delete_transaction(transaction_id: int, db: Session = Depends(get_db)):
    tx = db.query(Transaction).filter(Transaction.id == transaction_id).first()
    if not tx:
        raise HTTPException(status_code=404, detail=f"Transaction #{transaction_id} not found.")
    if tx.pdf_path and Path(tx.pdf_path).exists():
        try:
            Path(tx.pdf_path).unlink()
        except OSError:
            pass
    db.delete(tx)
    db.commit()
    return {"deleted": True, "id": transaction_id}
