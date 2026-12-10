from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Optional
from sqlalchemy.orm import Session

from app.models import ReceiptDesign, Transaction
from app.routers.vendors import get_vendor_branding
from app.schemas import ReconciliationAlert
from app.services.pdf_engine import generate_receipt_pdf


def _fmt_amount(amount: float, currency: str | None) -> str:
    code = (currency or "INR").upper()
    symbols = {
        "INR": "₹",
        "USD": "$",
        "EUR": "€",
        "GBP": "£",
        "AED": "AED ",
        "SGD": "S$",
        "JPY": "¥",
        "CAD": "C$",
        "AUD": "A$",
    }
    prefix = symbols.get(code, f"{code} ")
    return f"{prefix}{amount:,.2f}"


def run_reconciliation_checks(
    db: Session, owner_uid: Optional[str] = None
) -> list[ReconciliationAlert]:
    """
    Phase 4 Reconciliation Alerts Engine:
    1. Auto-regenerates missing ReportLab PDFs for SUCCESS transactions (handles ephemeral container restarts)
       and raises MISSING_PDF only if regeneration fails.
    2. Duplicate invoice numbers.
    3. Unpaid/overdue expense bills.
    """
    query = db.query(Transaction)
    if owner_uid:
        query = query.filter(Transaction.owner_uid == owner_uid)
    transactions = query.order_by(Transaction.created_at.desc()).all()
    alerts: list[ReconciliationAlert] = []
    healed_any = False

    # 1. Auto-heal missing PDFs for SUCCESS payments (e.g. after ephemeral Render restarts)
    for tx in transactions:
        if tx.status == "SUCCESS":
            has_valid_pdf = bool(tx.pdf_path and Path(tx.pdf_path).exists())
            if not has_valid_pdf:
                try:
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
                    healed_any = True
                except Exception:
                    alerts.append(
                        ReconciliationAlert(
                            id=f"missing-pdf-{tx.id}",
                            severity="high",
                            alert_type="MISSING_PDF",
                            title=f"Missing PDF for Verified Receipt #{tx.invoice_number}",
                            description=(
                                f"{tx.type} transaction #{tx.id} ({tx.vendor_or_customer_name}) has status SUCCESS "
                                f"for {_fmt_amount(float(tx.total_amount), tx.currency)}, but no ReportLab PDF exists on disk."
                            ),
                            transaction_ids=[tx.id],
                            invoice_number=tx.invoice_number,
                        )
                    )

    if healed_any:
        db.commit()

    # 2. Duplicate invoice numbers (excluding cancelled)
    by_invoice: dict[str, list[Transaction]] = defaultdict(list)
    for tx in transactions:
        if tx.status != "CANCELLED":
            key = tx.invoice_number.strip().upper()
            if key:
                by_invoice[key].append(tx)

    for inv_key, group in by_invoice.items():
        if len(group) > 1:
            ids = [t.id for t in group]
            names = ", ".join(t.vendor_or_customer_name for t in group[:3])
            alerts.append(
                ReconciliationAlert(
                    id=f"dup-inv-{inv_key}",
                    severity="high",
                    alert_type="DUPLICATE_INVOICE",
                    title=f"Duplicate Invoice Number: {group[0].invoice_number}",
                    description=(
                        f"Invoice '{group[0].invoice_number}' appears {len(group)} times across "
                        f"transaction IDs {ids} ({names}). Review for potential double-entry."
                    ),
                    transaction_ids=ids,
                    invoice_number=group[0].invoice_number,
                )
            )

    # 3. Unpaid / overdue expense bills
    now = datetime.now(timezone.utc)
    overdue_cutoff = now - timedelta(days=7)
    for tx in transactions:
        if tx.type == "EXPENSE" and not tx.is_paid and tx.status not in ("CANCELLED", "REFUNDED", "FAILED"):
            pay_dt = tx.payment_date
            if pay_dt.tzinfo is None:
                pay_dt = pay_dt.replace(tzinfo=timezone.utc)
            is_overdue = pay_dt < overdue_cutoff
            alerts.append(
                ReconciliationAlert(
                    id=f"unpaid-exp-{tx.id}",
                    severity="high" if is_overdue else "medium",
                    alert_type="UNPAID_EXPENSE",
                    title=(
                        f"{'Overdue' if is_overdue else 'Unpaid'} Expense Bill #{tx.invoice_number}"
                    ),
                    description=(
                        f"Bill from {tx.vendor_or_customer_name} ({_fmt_amount(float(tx.total_amount), tx.currency)}, "
                        f"Dept: {tx.department}) is marked unpaid since {pay_dt.strftime('%Y-%m-%d')}."
                    ),
                    transaction_ids=[tx.id],
                    invoice_number=tx.invoice_number,
                )
            )

    return alerts
