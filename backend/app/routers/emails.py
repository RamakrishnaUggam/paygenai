from __future__ import annotations

from pathlib import Path
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import EmailLog, ReceiptDesign, Transaction
from app.routers.transactions import serialize_email_log
from app.routers.vendors import get_vendor_branding
from app.schemas import EmailLogOut
from app.services.email_service import send_receipt_email
from app.services.pdf_engine import generate_receipt_pdf

router = APIRouter(prefix="/api/emails", tags=["Email Delivery & Audit Logs"])


class ResendEmailRequest(BaseModel):
    recipient_email: Optional[str] = None


@router.get("/logs", response_model=list[EmailLogOut])
def list_email_logs(
    owner_uid: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    query = db.query(EmailLog)
    if owner_uid:
        query = query.join(Transaction, EmailLog.transaction_id == Transaction.id).filter(
            Transaction.owner_uid == owner_uid
        )
    logs = query.order_by(EmailLog.sent_at.desc(), EmailLog.id.desc()).all()
    out: list[EmailLogOut] = []
    for log in logs:
        tx = db.query(Transaction).filter(Transaction.id == log.transaction_id).first()
        serialized = serialize_email_log(log, tx)
        if serialized is not None:
            out.append(serialized)
    return out


@router.post("/send/{transaction_id}", response_model=EmailLogOut)
def trigger_send_receipt_email(
    transaction_id: int,
    payload: Optional[ResendEmailRequest] = None,
    db: Session = Depends(get_db),
):
    """
    Phase 5: Manual 'Resend Receipt' trigger (also enforces Golden Rule #3).
    """
    tx = db.query(Transaction).filter(Transaction.id == transaction_id).first()
    if not tx:
        raise HTTPException(status_code=404, detail=f"Transaction #{transaction_id} not found.")

    if tx.status != "SUCCESS":
        raise HTTPException(
            status_code=400,
            detail=(
                f"Golden Rule #3 Violation Blocked: Cannot email receipt for transaction #{transaction_id} "
                f"because status is '{tx.status}' (must be 'SUCCESS')."
            ),
        )

    recipient = (payload.recipient_email if payload and payload.recipient_email else tx.email) or ""
    if not recipient.strip():
        raise HTTPException(
            status_code=400,
            detail="Recipient email address is required to send a receipt.",
        )

    # Ensure PDF exists before attaching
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

    try:
        log = send_receipt_email(db, tx, recipient_email=recipient.strip())
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    serialized = serialize_email_log(log, tx)
    assert serialized is not None
    return serialized
