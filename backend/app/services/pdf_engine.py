from __future__ import annotations

import base64
import io
import json
import re
from pathlib import Path
from typing import Optional

from reportlab.graphics import renderPDF
from reportlab.graphics.barcode.qr import QrCodeWidget
from reportlab.graphics.shapes import Drawing
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

from app.config import settings
from app.models import ReceiptDesign, Transaction
from app.schemas import ReceiptThemeConfig
from app.services.qr_service import build_upi_payment_uri, should_show_upi_qr

CURRENCY_PREFIXES = {
    "INR": "INR ",
    "USD": "$",
    "EUR": "EUR ",
    "GBP": "GBP ",
    "AED": "AED ",
    "SGD": "S$",
    "JPY": "JPY ",
    "CAD": "C$",
    "AUD": "A$",
}

FONT_FAMILIES = {
    "modern_sans": ("Helvetica", "Helvetica-Bold", "Helvetica-Oblique"),
    "classic_serif": ("Times-Roman", "Times-Bold", "Times-Italic"),
    "technical_mono": ("Courier", "Courier-Bold", "Courier-Oblique"),
}


def _fmt_money(value: float, currency: str = "INR") -> str:
    prefix = CURRENCY_PREFIXES.get((currency or "INR").upper(), f"{currency} ")
    return f"{prefix}{value:,.2f}"


def _normalize_hex(hex_str: str, fallback: str) -> str:
    if isinstance(hex_str, str) and re.match(r"^#[0-9A-Fa-f]{6}$", hex_str.strip()):
        return hex_str.strip().upper()
    return fallback


def _safe_hex_color(hex_str: str, fallback: str) -> colors.Color:
    return colors.HexColor(_normalize_hex(hex_str, fallback))


def _relative_luminance(hex_str: str) -> float:
    cleaned = _normalize_hex(hex_str, "#FFFFFF").lstrip("#")
    r, g, b = (int(cleaned[i : i + 2], 16) / 255.0 for i in (0, 2, 4))

    def _lin(c: float) -> float:
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4

    return 0.2126 * _lin(r) + 0.7152 * _lin(g) + 0.0722 * _lin(b)


def _contrast_color(bg_hex: str, dark_hex: str = "#091E53", light_hex: str = "#FFFFFF") -> colors.Color:
    """Return high-contrast text color against `bg_hex` using WCAG relative luminance."""
    return colors.HexColor(dark_hex if _relative_luminance(bg_hex) > 0.42 else light_hex)


def _readable_on_surface(fg_hex: str, surface_hex: str) -> colors.Color:
    """Ensure heading/label foreground contrasts adequately against the receipt surface."""
    fg_lum = _relative_luminance(fg_hex)
    surf_lum = _relative_luminance(surface_hex)
    lighter, darker = max(fg_lum, surf_lum), min(fg_lum, surf_lum)
    ratio = (lighter + 0.05) / (darker + 0.05)
    if ratio >= 3.2:
        return colors.HexColor(_normalize_hex(fg_hex, "#091E53"))
    return _contrast_color(surface_hex, dark_hex="#091E53", light_hex="#F8FAFC")


def _sanitize_filename(value: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_.-]+", "_", value.strip())
    return cleaned or "receipt"


def _resolve_logo_reader(
    logo_url: Optional[str],
    vendor_logo_data: Optional[str],
) -> Optional[ImageReader]:
    if logo_url:
        filename = Path(logo_url).name
        candidate = settings.LOGO_DIR / filename
        if candidate.exists() and candidate.is_file():
            try:
                return ImageReader(str(candidate))
            except Exception:
                pass
    if vendor_logo_data and vendor_logo_data.startswith("data:image/") and "," in vendor_logo_data:
        try:
            encoded = vendor_logo_data.split(",", 1)[1]
            raw = base64.b64decode(encoded)
            return ImageReader(io.BytesIO(raw))
        except Exception:
            pass
    return None


def _draw_wrapped_text(
    c: canvas.Canvas,
    text: str,
    x: float,
    y: float,
    max_width: float,
    font_name: str,
    font_size: int,
    leading: float,
) -> float:
    c.setFont(font_name, font_size)
    words = text.split()
    if not words:
        return y
    line = ""
    current_y = y
    for word in words:
        test = f"{line} {word}".strip()
        if c.stringWidth(test, font_name, font_size) <= max_width:
            line = test
        else:
            c.drawString(x, current_y, line)
            current_y -= leading
            line = word
    if line:
        c.drawString(x, current_y, line)
        current_y -= leading
    return current_y


def generate_receipt_pdf(
    transaction: Transaction,
    design: Optional[ReceiptDesign] = None,
    theme_override: Optional[ReceiptThemeConfig] = None,
    logo_url_override: Optional[str] = None,
    vendor_upi_id: Optional[str] = None,
    vendor_logo_data: Optional[str] = None,
) -> Path:
    """
    Generate an A4 ReportLab receipt PDF.
    - Verified `SUCCESS` receipts show `PAYMENT VERIFIED: SUCCESS` stamp and ZERO QR code.
    - `EXPENSE` receipts NEVER include a QR code.
    - `PENDING` + `INCOME` bills include a dynamic UPI Scan-to-Pay QR when `vendor_upi_id` is set.
    """
    if transaction.status != "SUCCESS" and not (
        transaction.status == "PENDING" and transaction.type == "INCOME"
    ):
        raise ValueError(
            f"Cannot generate PDF for transaction #{transaction.id}: "
            f"status '{transaction.status}' ({transaction.type}) does not support PDF generation."
        )

    if theme_override is not None:
        theme = theme_override
    elif design is not None and design.theme_json:
        theme = ReceiptThemeConfig.model_validate_json(design.theme_json)
    else:
        theme = ReceiptThemeConfig()

    font_regular, font_bold, font_italic = FONT_FAMILIES.get(
        getattr(theme, "font_style", "modern_sans"), FONT_FAMILIES["modern_sans"]
    )
    table_style = getattr(theme, "table_style", "solid_header")

    effective_logo_url = logo_url_override or (design.logo_url if design else None)
    logo_reader = _resolve_logo_reader(effective_logo_url, vendor_logo_data)

    primary_hex = _normalize_hex(theme.primary_color, "#091E53")
    secondary_hex = _normalize_hex(theme.secondary_color, "#174EA6")
    accent_hex = _normalize_hex(theme.accent_color, "#00C2E8")
    surface_hex = _normalize_hex(theme.surface_color, "#FFFFFF")

    primary = colors.HexColor(primary_hex)
    secondary = _readable_on_surface(secondary_hex, surface_hex)
    accent = colors.HexColor(accent_hex)
    surface = colors.HexColor(surface_hex)
    border = _safe_hex_color(theme.border_color, "#D5DFEA")
    canvas_bg = colors.HexColor("#F5F8FC")
    ink = _contrast_color(surface_hex, dark_hex="#0F172A", light_hex="#F1F5F9")
    muted = _contrast_color(surface_hex, dark_hex="#475569", light_hex="#CBD5E1")
    row_alt_bg = (
        colors.HexColor("#F8FAFC") if _relative_luminance(surface_hex) > 0.42 else colors.HexColor("#13264D")
    )

    currency = transaction.currency or "INR"
    shop_title = (transaction.vendor_shop_name or "").strip() or "PayGen Enterprise"
    safe_inv = _sanitize_filename(transaction.invoice_number)
    pdf_filename = f"Payment_Receipt_{safe_inv}_{transaction.id}.pdf"
    pdf_path = settings.PDF_DIR / pdf_filename

    c = canvas.Canvas(str(pdf_path), pagesize=A4)
    width, height = A4
    margin = 18 * mm
    content_width = width - (2 * margin)

    # Page background & outer surface card
    c.setFillColor(canvas_bg)
    c.rect(0, 0, width, height, fill=1, stroke=0)

    card_x = margin
    card_y = margin
    card_w = content_width
    card_h = height - (2 * margin)

    c.setFillColor(surface)
    c.setStrokeColor(border)
    c.setLineWidth(1)
    c.roundRect(card_x, card_y, card_w, card_h, 6, fill=1, stroke=1)

    # Header styles with automatic contrast checks
    header_h = 40 * mm
    header_y = card_y + card_h - header_h

    if theme.header_style == "banner_solid":
        c.setFillColor(primary)
        c.roundRect(card_x, header_y, card_w, header_h, 6, fill=1, stroke=0)
        c.rect(card_x, header_y, card_w, 8, fill=1, stroke=0)
        c.setFillColor(accent)
        c.rect(card_x, header_y, card_w, 2.5, fill=1, stroke=0)
        header_text_color = _contrast_color(primary_hex, dark_hex="#091E53", light_hex="#FFFFFF")
        sub_text_color = _contrast_color(primary_hex, dark_hex="#334155", light_hex="#E2E8F0")
    elif theme.header_style == "accent_stripe":
        c.setFillColor(surface)
        c.rect(card_x + 1, header_y, card_w - 2, header_h - 1, fill=1, stroke=0)
        c.setFillColor(primary)
        c.rect(card_x, header_y, 6, header_h, fill=1, stroke=0)
        c.setFillColor(accent)
        c.rect(card_x + 6, header_y, 2.5, header_h, fill=1, stroke=0)
        c.setStrokeColor(border)
        c.line(card_x, header_y, card_x + card_w, header_y)
        header_text_color = _readable_on_surface(primary_hex, surface_hex)
        sub_text_color = secondary
    elif theme.header_style == "split_badge":
        c.setFillColor(colors.HexColor(secondary_hex))
        c.rect(card_x, header_y, card_w * 0.62, header_h, fill=1, stroke=0)
        c.setFillColor(primary)
        c.rect(card_x + card_w * 0.62, header_y, card_w * 0.38, header_h, fill=1, stroke=0)
        c.setFillColor(accent)
        c.rect(card_x, header_y, card_w, 2.5, fill=1, stroke=0)
        header_text_color = _contrast_color(secondary_hex, dark_hex="#091E53", light_hex="#FFFFFF")
        sub_text_color = _contrast_color(secondary_hex, dark_hex="#334155", light_hex="#E2E8F0")
    else:  # minimal_bordered
        c.setFillColor(surface)
        c.rect(card_x + 1, header_y, card_w - 2, header_h - 1, fill=1, stroke=0)
        c.setStrokeColor(primary)
        c.setLineWidth(1.5)
        c.line(card_x + 12, header_y + 4, card_x + card_w - 12, header_y + 4)
        c.setLineWidth(1)
        header_text_color = _readable_on_surface(primary_hex, surface_hex)
        sub_text_color = muted

    # Logo or Monogram
    text_left = card_x + 18
    if theme.show_logo and logo_reader is not None:
        try:
            c.drawImage(
                logo_reader,
                card_x + 16,
                header_y + 18,
                width=26 * mm,
                height=22 * mm,
                preserveAspectRatio=True,
                mask="auto",
            )
            text_left = card_x + 16 + 30 * mm
        except Exception:
            pass
    elif theme.show_logo:
        c.setFillColor(accent)
        c.roundRect(card_x + 16, header_y + header_h - 32, 22, 22, 4, fill=1, stroke=0)
        c.setFillColor(_contrast_color(accent_hex))
        c.setFont(font_bold, 11)
        initials = "".join(w[0].upper() for w in shop_title.split()[:2]) or "PG"
        c.drawCentredString(card_x + 27, header_y + header_h - 25, initials[:2])
        text_left = card_x + 46

    # Shop Name, Category & GSTIN in Header
    c.setFillColor(header_text_color)
    c.setFont(font_bold, 17)
    c.drawString(text_left, header_y + header_h - 26, shop_title[:32])
    c.setFillColor(sub_text_color)
    c.setFont(font_regular, 9)
    subtitle_parts = [f"Category: {transaction.category}", f"Currency: {currency}"]
    if transaction.vendor_gstin:
        subtitle_parts.append(f"GSTIN: {transaction.vendor_gstin}")
    c.drawString(text_left, header_y + header_h - 41, "  |  ".join(subtitle_parts))

    # Category & Status Pill on Right of Header
    default_badge = "PENDING PAYMENT" if transaction.status == "PENDING" else "VERIFIED RECEIPT"
    badge_text = (theme.category_badge_label or default_badge).upper()[:24]
    badge_w = max(110, c.stringWidth(badge_text, font_bold, 8) + 18)
    badge_x = card_x + card_w - badge_w - 16
    badge_y = header_y + header_h - 30
    c.setFillColor(accent)
    c.roundRect(badge_x, badge_y, badge_w, 16, 8, fill=1, stroke=0)
    c.setFillColor(_contrast_color(accent_hex))
    c.setFont(font_bold, 8)
    c.drawCentredString(badge_x + badge_w / 2, badge_y + 5, badge_text)

    right_header_color = (
        _contrast_color(primary_hex, dark_hex="#091E53", light_hex="#FFFFFF")
        if theme.header_style in ("banner_solid", "split_badge")
        else header_text_color
    )
    c.setFillColor(right_header_color)
    c.setFont(font_bold, 11)
    c.drawRightString(
        card_x + card_w - 16,
        header_y + 18,
        f"Invoice #{transaction.invoice_number}",
    )

    # Metadata Band
    cursor_y = header_y - 22
    left_col_x = card_x + 18
    right_col_x = card_x + card_w * 0.54

    if theme.layout_type == "executive_split":
        c.setFillColor(row_alt_bg)
        c.setStrokeColor(border)
        c.roundRect(left_col_x, cursor_y - 64, card_w - 36, 72, 4, fill=1, stroke=1)
        cursor_y -= 10

    party_label = "BILLED TO (CUSTOMER)" if transaction.type == "INCOME" else "VENDOR / SUPPLIER"
    c.setFillColor(secondary)
    c.setFont(font_bold, 8)
    offset_x = 6 if theme.layout_type == "executive_split" else 0
    c.drawString(left_col_x + offset_x, cursor_y, party_label)
    c.drawString(right_col_x, cursor_y, "TRANSACTION DETAILS")

    cursor_y -= 14
    c.setFillColor(ink)
    c.setFont(font_bold, 11)
    c.drawString(left_col_x + offset_x, cursor_y, transaction.vendor_or_customer_name[:42])
    c.setFont(font_regular, 9.5)
    c.drawString(
        right_col_x,
        cursor_y,
        f"Date: {transaction.payment_date.strftime('%Y-%m-%d %H:%M UTC')}",
    )

    cursor_y -= 13
    c.setFillColor(muted)
    c.setFont(font_regular, 9)
    c.drawString(left_col_x + offset_x, cursor_y, f"Email: {transaction.email or 'N/A'}")
    c.drawString(right_col_x, cursor_y, f"Type: {transaction.type}  |  Status: {transaction.status}")

    if transaction.party_gstin or theme.show_department_badge:
        cursor_y -= 13
        left_extra = (
            f"Party GSTIN: {transaction.party_gstin}"
            if transaction.party_gstin
            else f"Department: {transaction.department}"
        )
        c.drawString(left_col_x + offset_x, cursor_y, left_extra)
        c.drawString(
            right_col_x,
            cursor_y,
            f"Settlement: {'PAID' if transaction.is_paid else 'UNPAID'}  |  Currency: {currency}",
        )

    # Line Items Table
    cursor_y -= 26
    table_x = card_x + 18
    table_w = card_w - 36
    row_h = 22 if theme.layout_type != "minimal_compact" else 18

    use_light_header = theme.layout_type == "classic_ledger" or table_style in (
        "striped_ledger",
        "minimal_clean",
    )
    if use_light_header:
        c.setFillColor(row_alt_bg if table_style != "minimal_clean" else surface)
        c.setStrokeColor(primary if table_style == "minimal_clean" else border)
        c.rect(table_x, cursor_y - row_h, table_w, row_h, fill=1, stroke=1)
        c.setFillColor(_readable_on_surface(primary_hex, surface_hex))
    else:
        c.setFillColor(primary)
        c.setStrokeColor(border)
        c.rect(table_x, cursor_y - row_h, table_w, row_h, fill=1, stroke=1)
        c.setFillColor(_contrast_color(primary_hex, dark_hex="#091E53", light_hex="#FFFFFF"))

    c.setFont(font_bold, 8.5)
    col_item = table_x + 8
    col_qty = table_x + table_w * 0.56
    col_unit = table_x + table_w * 0.74
    col_total = table_x + table_w - 8

    c.drawString(col_item, cursor_y - row_h + 7, "ITEM DESCRIPTION")
    c.drawRightString(col_qty, cursor_y - row_h + 7, "QTY")
    c.drawRightString(col_unit, cursor_y - row_h + 7, "UNIT PRICE")
    c.drawRightString(col_total, cursor_y - row_h + 7, "LINE TOTAL")

    cursor_y -= row_h

    items = json.loads(transaction.items_json or "[]")
    for idx, item in enumerate(items):
        if cursor_y < card_y + 215:
            c.setFillColor(muted)
            c.setFont(font_italic, 8.5)
            c.drawString(col_item, cursor_y - 12, f"... plus {len(items) - idx} additional item(s)")
            cursor_y -= row_h
            break

        if table_style in ("striped_ledger", "solid_header") and idx % 2 == 1:
            c.setFillColor(row_alt_bg)
            c.rect(table_x, cursor_y - row_h, table_w, row_h, fill=1, stroke=0)

        c.setStrokeColor(border)
        if table_style == "bordered_grid":
            c.rect(table_x, cursor_y - row_h, table_w, row_h, fill=0, stroke=1)
        else:
            c.line(table_x, cursor_y - row_h, table_x + table_w, cursor_y - row_h)

        c.setFillColor(ink)
        c.setFont(font_regular, 9)
        c.drawString(col_item, cursor_y - row_h + 6, str(item.get("name", ""))[:46])
        c.drawRightString(col_qty, cursor_y - row_h + 6, f"{float(item.get('qty', 0)):g}")
        c.drawRightString(col_unit, cursor_y - row_h + 6, _fmt_money(float(item.get("unit_price", 0)), currency))
        c.setFont(font_bold, 9)
        c.drawRightString(col_total, cursor_y - row_h + 6, _fmt_money(float(item.get("line_total", 0)), currency))
        cursor_y -= row_h

    # Totals Summary Box
    cursor_y -= 18
    summary_w = 220
    summary_x = table_x + table_w - summary_w

    def draw_summary_row(label: str, val: str, bold: bool = False, highlight: bool = False):
        nonlocal cursor_y
        if highlight:
            c.setFillColor(primary)
            c.roundRect(summary_x - 8, cursor_y - 6, summary_w + 8, 22, 4, fill=1, stroke=0)
            c.setFillColor(_contrast_color(primary_hex, dark_hex="#091E53", light_hex="#FFFFFF"))
            c.setFont(font_bold, 10.5)
            c.drawString(summary_x, cursor_y + 1, label)
            c.drawRightString(summary_x + summary_w - 6, cursor_y + 1, val)
            cursor_y -= 24
        else:
            c.setFillColor(muted if not bold else ink)
            c.setFont(font_bold if bold else font_regular, 9.5)
            c.drawString(summary_x, cursor_y, label)
            c.setFillColor(ink)
            c.drawRightString(summary_x + summary_w - 6, cursor_y, val)
            cursor_y -= 16

    draw_summary_row("Subtotal", _fmt_money(float(transaction.subtotal), currency))
    if theme.show_tax_breakdown:
        draw_summary_row("Tax / GST", _fmt_money(float(transaction.tax), currency))
    if theme.show_discount_row and float(transaction.discount) > 0:
        draw_summary_row("Discount", f"-{_fmt_money(float(transaction.discount), currency)}")

    c.setStrokeColor(border)
    c.line(summary_x - 4, cursor_y + 8, summary_x + summary_w, cursor_y + 8)
    cursor_y -= 4
    draw_summary_row("TOTAL AMOUNT", _fmt_money(float(transaction.total_amount), currency), bold=True, highlight=True)

    # Stamp: Verified SUCCESS vs Pending
    if theme.show_payment_stamp:
        stamp_x = table_x
        stamp_y = cursor_y + 16
        c.saveState()
        c.setStrokeColor(accent)
        c.setLineWidth(1.5)
        c.roundRect(stamp_x, stamp_y, 165, 38, 4, fill=0, stroke=1)
        c.setFillColor(_readable_on_surface(primary_hex, surface_hex))
        c.setFont(font_bold, 9)
        if transaction.status == "SUCCESS":
            c.drawString(stamp_x + 10, stamp_y + 22, "PAYMENT VERIFIED: SUCCESS")
            c.setFillColor(secondary)
            c.setFont(font_regular, 7.5)
            c.drawString(stamp_x + 10, stamp_y + 9, "PayGen AI Verified Invoice")
        else:
            c.drawString(stamp_x + 10, stamp_y + 22, "PAYMENT STATUS: PENDING")
            c.setFillColor(secondary)
            c.setFont(font_regular, 7.5)
            c.drawString(stamp_x + 10, stamp_y + 9, f"Payable: {_fmt_money(float(transaction.total_amount), currency)}")
        c.restoreState()

    # Dynamic UPI QR ONLY for PENDING + INCOME bills; NEVER on SUCCESS or EXPENSE
    show_upi = should_show_upi_qr(transaction.type, transaction.status, vendor_upi_id)
    if show_upi and vendor_upi_id:
        if theme.show_notes_footer:
            footer_y = card_y + 114
            c.setStrokeColor(border)
            c.line(card_x + 18, footer_y + 12, card_x + card_w - 18, footer_y + 12)
            c.setFillColor(muted)
            _draw_wrapped_text(
                c,
                theme.footer_note or "Thank you for your business.",
                card_x + 18,
                footer_y,
                card_w - 36,
                font_regular,
                8.5,
                11,
            )

        upi_uri = build_upi_payment_uri(
            upi_id=vendor_upi_id,
            business_name=shop_title,
            amount=float(transaction.total_amount),
            invoice_number=transaction.invoice_number,
        )
        qr_size = 54
        qr_x = card_x + (card_w - qr_size) / 2
        qr_y = card_y + 42

        c.setFillColor(colors.white)
        c.setStrokeColor(border)
        c.setLineWidth(0.75)
        c.roundRect(qr_x - 4, qr_y - 4, qr_size + 8, qr_size + 8, 4, fill=1, stroke=1)

        qr_widget = QrCodeWidget(upi_uri, barFillColor=primary)
        bounds = qr_widget.getBounds()
        qr_w = max(bounds[2] - bounds[0], 1)
        qr_h = max(bounds[3] - bounds[1], 1)
        drawing = Drawing(
            qr_size,
            qr_size,
            transform=[qr_size / qr_w, 0, 0, qr_size / qr_h, 0, 0],
        )
        drawing.add(qr_widget)
        renderPDF.draw(drawing, c, qr_x, qr_y)
        c.linkURL(upi_uri, (qr_x, qr_y, qr_x + qr_size, qr_y + qr_size), relative=0)

        c.setFillColor(secondary)
        c.setFont(font_bold, 7.5)
        c.drawCentredString(card_x + card_w / 2, card_y + 30, "Scan to Pay via UPI")
        c.setFillColor(muted)
        c.setFont(font_regular, 7)
        c.drawCentredString(
            card_x + card_w / 2,
            card_y + 20,
            f"UPI: {vendor_upi_id}  |  Amount: INR {float(transaction.total_amount):,.2f}  |  Invoice #{transaction.invoice_number}",
        )
    else:
        if transaction.status == "PENDING" and transaction.type == "INCOME":
            c.setFillColor(row_alt_bg)
            c.setStrokeColor(border)
            c.roundRect(card_x + 48, card_y + 58, card_w - 96, 20, 4, fill=1, stroke=1)
            c.setFillColor(muted)
            c.setFont(font_italic, 7.5)
            c.drawCentredString(
                card_x + card_w / 2,
                card_y + 65,
                "Add a UPI ID in Vendor Profile to display a Scan-to-Pay UPI QR on pending bills.",
            )

        if theme.show_notes_footer:
            footer_y = card_y + 42
            c.setStrokeColor(border)
            c.line(card_x + 18, footer_y + 14, card_x + card_w - 18, footer_y + 14)
            c.setFillColor(muted)
            _draw_wrapped_text(
                c,
                theme.footer_note or "Thank you for your business.",
                card_x + 18,
                footer_y + 2,
                card_w - 36,
                font_regular,
                8.5,
                11,
            )

    c.setFillColor(muted)
    c.setFont(font_regular, 7.5)
    c.drawString(card_x + 18, card_y + 10, f"{shop_title}  |  Record ID #{transaction.id}")
    c.drawRightString(card_x + card_w - 18, card_y + 10, "© 2026 AI Samrat Private Limited")

    c.showPage()
    c.save()
    return pdf_path
