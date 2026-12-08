from __future__ import annotations

import io

import qrcode

from app.config import settings


def get_public_receipt_url(transaction_id: int) -> str:
    """Return the live public receipt URL for QR codes and email deep links."""
    base = (settings.FRONTEND_URL or "https://paygen-ui.onrender.com").rstrip("/")
    return f"{base}/receipt/{transaction_id}"


def generate_receipt_qr_png(url: str, box_size: int = 8, border: int = 2) -> bytes:
    """Render a crisp PNG QR code encoding `url` using dark Corporate Navy modules."""
    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=box_size,
        border=border,
    )
    qr.add_data(url)
    qr.make(fit=True)
    img = qr.make_image(fill_color="#091E53", back_color="#FFFFFF")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()
