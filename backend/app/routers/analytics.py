from __future__ import annotations

from collections import defaultdict
from datetime import timezone
from typing import Optional
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Transaction
from app.routers.transactions import serialize_transaction
from app.schemas import AnalyticsOverview
from app.services.reconciliation import run_reconciliation_checks

router = APIRouter(prefix="/api/analytics", tags=["Analytics & Reconciliation"])


@router.get("/overview", response_model=AnalyticsOverview)
def get_analytics_overview(
    owner_uid: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    query = db.query(Transaction)
    if owner_uid:
        query = query.filter(Transaction.owner_uid == owner_uid)
    transactions = query.order_by(Transaction.payment_date.asc()).all()

    total_revenue = 0.0
    total_expenses = 0.0
    pending_unpaid_count = 0
    pending_unpaid_amount = 0.0

    income_status_counts: dict[str, int] = {
        "SUCCESS": 0,
        "PENDING": 0,
        "FAILED": 0,
        "REFUNDED": 0,
        "CANCELLED": 0,
    }
    refund_cancel_history = []

    daily_buckets: dict[str, dict[str, float]] = defaultdict(lambda: {"revenue": 0.0, "expenses": 0.0})
    weekly_buckets: dict[str, dict[str, float]] = defaultdict(lambda: {"revenue": 0.0, "expenses": 0.0})
    monthly_buckets: dict[str, dict[str, float]] = defaultdict(lambda: {"revenue": 0.0, "expenses": 0.0})

    vendor_totals: dict[str, float] = defaultdict(float)
    dept_totals: dict[str, float] = defaultdict(float)

    for tx in transactions:
        amt = float(tx.total_amount)
        pay_dt = tx.payment_date
        if pay_dt.tzinfo is None:
            pay_dt = pay_dt.replace(tzinfo=timezone.utc)

        day_key = pay_dt.strftime("%Y-%m-%d")
        iso_year, iso_week, _ = pay_dt.isocalendar()
        week_key = f"{iso_year}-W{iso_week:02d}"
        month_key = pay_dt.strftime("%Y-%m")

        if tx.type == "INCOME":
            income_status_counts[tx.status] = income_status_counts.get(tx.status, 0) + 1
            if tx.status == "SUCCESS":
                total_revenue += amt
                daily_buckets[day_key]["revenue"] += amt
                weekly_buckets[week_key]["revenue"] += amt
                monthly_buckets[month_key]["revenue"] += amt
            elif tx.status == "PENDING":
                pending_unpaid_count += 1
                pending_unpaid_amount += amt
            elif tx.status in ("REFUNDED", "CANCELLED"):
                refund_cancel_history.append(serialize_transaction(tx))
        elif tx.type == "EXPENSE":
            if tx.status not in ("CANCELLED", "REFUNDED", "FAILED"):
                total_expenses += amt
                daily_buckets[day_key]["expenses"] += amt
                weekly_buckets[week_key]["expenses"] += amt
                monthly_buckets[month_key]["expenses"] += amt
                vendor_totals[tx.vendor_or_customer_name] += amt
                dept_totals[tx.department] += amt
                if not tx.is_paid or tx.status == "PENDING":
                    pending_unpaid_count += 1
                    pending_unpaid_amount += amt

    def to_series(buckets: dict[str, dict[str, float]]) -> list[dict[str, float | str]]:
        return [
            {
                "label": key,
                "revenue": round(vals["revenue"], 2),
                "expenses": round(vals["expenses"], 2),
                "net": round(vals["revenue"] - vals["expenses"], 2),
            }
            for key, vals in sorted(buckets.items())
        ]

    expense_by_vendor = [
        {"name": vendor, "amount": round(amount, 2)}
        for vendor, amount in sorted(vendor_totals.items(), key=lambda x: x[1], reverse=True)[:10]
    ]
    expense_by_department = [
        {"name": dept, "amount": round(amount, 2)}
        for dept, amount in sorted(dept_totals.items(), key=lambda x: x[1], reverse=True)
    ]

    alerts = run_reconciliation_checks(db, owner_uid=owner_uid)

    return AnalyticsOverview(
        total_revenue=round(total_revenue, 2),
        total_expenses=round(total_expenses, 2),
        net_cash=round(total_revenue - total_expenses, 2),
        pending_unpaid_count=pending_unpaid_count,
        pending_unpaid_amount=round(pending_unpaid_amount, 2),
        income_status_counts=income_status_counts,
        refund_cancel_history=refund_cancel_history,
        revenue_trends={
            "daily": to_series(daily_buckets),
            "weekly": to_series(weekly_buckets),
            "monthly": to_series(monthly_buckets),
        },
        expense_by_vendor=expense_by_vendor,
        expense_by_department=expense_by_department,
        reconciliation_alerts=alerts,
    )
