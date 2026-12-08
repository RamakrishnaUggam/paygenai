from __future__ import annotations

from decimal import Decimal, ROUND_HALF_UP
from typing import Optional

from app.schemas import LineItemComputed, LineItemInput, MathValidationResult

CENT = Decimal("0.01")
TOLERANCE = Decimal("0.01")


def _to_decimal(val: float | int | str | Decimal) -> Decimal:
    return Decimal(str(val)).quantize(CENT, rounding=ROUND_HALF_UP)


def validate_and_compute_math(
    items: list[LineItemInput],
    tax: float = 0.0,
    discount: float = 0.0,
    reported_subtotal: Optional[float] = None,
    reported_total: Optional[float] = None,
) -> MathValidationResult:
    """
    Golden Rule #1: Python Validates All Math.
    Independently recalculates every line item, subtotal, tax, discount, and grand total.
    Flags any discrepancy against AI-extracted or user-supplied reported figures.
    """
    if not items:
        raise ValueError("At least one line item is required for financial calculation.")

    computed_items: list[LineItemComputed] = []
    discrepancies: list[str] = []
    subtotal_dec = Decimal("0.00")

    for idx, item in enumerate(items, start=1):
        qty_dec = Decimal(str(item.qty))
        unit_dec = _to_decimal(item.unit_price)
        line_total_dec = (qty_dec * unit_dec).quantize(CENT, rounding=ROUND_HALF_UP)

        if item.line_total is not None:
            reported_line = _to_decimal(item.line_total)
            if abs(reported_line - line_total_dec) > TOLERANCE:
                discrepancies.append(
                    f"Item #{idx} ({item.name}): reported line total {reported_line} "
                    f"does not match qty ({item.qty}) x unit_price ({unit_dec}) = {line_total_dec}."
                )

        subtotal_dec += line_total_dec
        computed_items.append(
            LineItemComputed(
                name=item.name.strip(),
                qty=float(item.qty),
                unit_price=float(unit_dec),
                line_total=float(line_total_dec),
            )
        )

    subtotal_dec = subtotal_dec.quantize(CENT, rounding=ROUND_HALF_UP)
    tax_dec = _to_decimal(tax)
    discount_dec = _to_decimal(discount)

    if discount_dec > (subtotal_dec + tax_dec):
        discrepancies.append(
            f"Discount ({discount_dec}) exceeds subtotal + tax ({subtotal_dec + tax_dec}); "
            "grand total clamped to 0.00."
        )
        grand_total_dec = Decimal("0.00")
    else:
        grand_total_dec = (subtotal_dec + tax_dec - discount_dec).quantize(
            CENT, rounding=ROUND_HALF_UP
        )

    if reported_subtotal is not None:
        rep_sub_dec = _to_decimal(reported_subtotal)
        if abs(rep_sub_dec - subtotal_dec) > TOLERANCE:
            discrepancies.append(
                f"Subtotal mismatch: reported {rep_sub_dec} vs Python-verified {subtotal_dec}."
            )

    if reported_total is not None:
        rep_tot_dec = _to_decimal(reported_total)
        if abs(rep_tot_dec - grand_total_dec) > TOLERANCE:
            discrepancies.append(
                f"Grand Total mismatch: reported {rep_tot_dec} vs Python-verified {grand_total_dec}."
            )

    return MathValidationResult(
        items=computed_items,
        computed_subtotal=float(subtotal_dec),
        tax=float(tax_dec),
        discount=float(discount_dec),
        computed_total=float(grand_total_dec),
        reported_subtotal=reported_subtotal,
        reported_total=reported_total,
        has_discrepancy=len(discrepancies) > 0,
        discrepancies=discrepancies,
    )
