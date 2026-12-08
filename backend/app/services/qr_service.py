from __future__ import annotations

import io
from urllib.parse import quote

import qrcode

from app.config import settings


def get_public_receipt_url(transaction_id: int) -> str:
    """Return the live receipt view URL for email deep links."""
    base = (settings.FRONTEND_URL or "https://paygen-ui.onrender.com").rstrip("/")
    return f"{base}/receipt/{transaction_id}"


def build_upi_payment_uri(
    upi_id: str,
    business_name: str,
    amount: float,
    invoice_number: str,
) -> str:
    """Build an NPCI-standard UPI payment URI for PENDING INCOME bills."""
    pa = quote(upi_id.strip(), safe="@._-")
    pn = quote((business_name or "PayGen Enterprise").strip())
    am = f"{amount:.2f}"
    tn = quote(f"Invoice-{invoice_number.strip()}")
    return f"upi://pay?pa={pa}&pn={pn}&am={am}&cu=INR&tn={tn}"


def should_show_upi_qr(tx_type: str, tx_status: str, upi_id: str | None) -> bool:
    """UPI QR codes are strictly limited to PENDING INCOME bills when UPI ID is set."""
    return bool(tx_type == "INCOME" and tx_status == "PENDING" and (upi_id or "").strip())


def generate_receipt_qr_png(payload: str, box_size: int = 8, border: int = 2) -> bytes:
    """Render a crisp PNG QR code encoding `payload`."""
    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=box_size,
        border=border,
    )
    qr.add_data(payload)
    qr.make(fit=True)
    img = qr.make_image(fill_color="#091E53", back_color="#FFFFFF")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()
