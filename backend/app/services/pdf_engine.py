from __future__ import annotations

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
from app.services.qr_service import get_public_receipt_url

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


def _fmt_money(value: float, currency: str = "INR") -> str:
    prefix = CURRENCY_PREFIXES.get((currency or "INR").upper(), f"{currency} ")
    return f"{prefix}{value:,.2f}"


def _safe_hex_color(hex_str: str, fallback: str) -> colors.Color:
    try:
        if re.match(r"^#[0-9A-Fa-f]{6}$", hex_str):
            return colors.HexColor(hex_str)
    except Exception:
        pass
    return colors.HexColor(fallback)


def _sanitize_filename(value: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_.-]+", "_", value.strip())
    return cleaned or "receipt"


def _resolve_logo_path(logo_url: Optional[str]) -> Optional[Path]:
    if not logo_url:
        return None
    filename = Path(logo_url).name
    candidate = settings.LOGO_DIR / filename
    if candidate.exists() and candidate.is_file():
        return candidate
    return None


def _draw_wrapped_text(
    c: canvas.Canvas, text: str, x: float, y: float, max_width: float, font_name: str, font_size: int, leading: float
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
) -> Path:
    """
    ReportLab PDFs are ONLY generated for transactions with verified SUCCESS status.
    Supports multi-vendor shop name, GSTIN, currency, and adaptive theme configs.
    """
    if transaction.status != "SUCCESS":
        raise ValueError(
            f"Cannot generate PDF for transaction #{transaction.id}: "
            f"status is '{transaction.status}', must be 'SUCCESS'."
        )

    if theme_override is not None:
        theme = theme_override
    elif design is not None and design.theme_json:
        theme = ReceiptThemeConfig.model_validate_json(design.theme_json)
    else:
        theme = ReceiptThemeConfig()

    effective_logo_url = logo_url_override or (design.logo_url if design else None)
    logo_path = _resolve_logo_path(effective_logo_url)

    primary = _safe_hex_color(theme.primary_color, "#091E53")
    secondary = _safe_hex_color(theme.secondary_color, "#174EA6")
    accent = _safe_hex_color(theme.accent_color, "#00C2E8")
    surface = _safe_hex_color(theme.surface_color, "#FFFFFF")
    border = _safe_hex_color(theme.border_color, "#D5DFEA")
    canvas_bg = colors.HexColor("#F5F8FC")
    ink = colors.HexColor("#0F172A")
    muted = colors.HexColor("#475569")
    currency = transaction.currency or "INR"
    shop_title = (transaction.vendor_shop_name or "").strip() or "PayGen AI"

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

    # Header styles
    header_h = 40 * mm
    header_y = card_y + card_h - header_h

    if theme.header_style == "banner_solid":
        c.setFillColor(primary)
        c.roundRect(card_x, header_y, card_w, header_h, 6, fill=1, stroke=0)
        c.rect(card_x, header_y, card_w, 8, fill=1, stroke=0)
        c.setFillColor(accent)
        c.rect(card_x, header_y, card_w, 2.5, fill=1, stroke=0)
        header_text_color = colors.white
        sub_text_color = colors.HexColor("#CBE4FF")
    elif theme.header_style == "accent_stripe":
        c.setFillColor(surface)
        c.rect(card_x + 1, header_y, card_w - 2, header_h - 1, fill=1, stroke=0)
        c.setFillColor(primary)
        c.rect(card_x, header_y, 6, header_h, fill=1, stroke=0)
        c.setFillColor(accent)
        c.rect(card_x + 6, header_y, 2.5, header_h, fill=1, stroke=0)
        c.setStrokeColor(border)
        c.line(card_x, header_y, card_x + card_w, header_y)
        header_text_color = primary
        sub_text_color = secondary
    elif theme.header_style == "split_badge":
        c.setFillColor(secondary)
        c.rect(card_x, header_y, card_w * 0.62, header_h, fill=1, stroke=0)
        c.setFillColor(primary)
        c.rect(card_x + card_w * 0.62, header_y, card_w * 0.38, header_h, fill=1, stroke=0)
        c.setFillColor(accent)
        c.rect(card_x, header_y, card_w, 2.5, fill=1, stroke=0)
        header_text_color = colors.white
        sub_text_color = colors.HexColor("#DBEAFE")
    else:  # minimal_bordered
        c.setFillColor(surface)
        c.rect(card_x + 1, header_y, card_w - 2, header_h - 1, fill=1, stroke=0)
        c.setStrokeColor(primary)
        c.setLineWidth(1.5)
        c.line(card_x + 12, header_y + 4, card_x + card_w - 12, header_y + 4)
        c.setLineWidth(1)
        header_text_color = primary
        sub_text_color = muted

    # Logo or Monogram
    text_left = card_x + 18
    if theme.show_logo and logo_path is not None:
        try:
            img = ImageReader(str(logo_path))
            c.drawImage(
                img,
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
        c.setFillColor(primary)
        c.setFont("Helvetica-Bold", 11)
        initials = "".join(w[0].upper() for w in shop_title.split()[:2]) or "PG"
        c.drawCentredString(card_x + 27, header_y + header_h - 25, initials[:2])
        text_left = card_x + 46

    # Shop Name, Category & GSTIN in Header
    c.setFillColor(header_text_color)
    c.setFont("Helvetica-Bold", 17)
    c.drawString(text_left, header_y + header_h - 26, shop_title[:32])
    c.setFillColor(sub_text_color)
    c.setFont("Helvetica", 9)
    subtitle_parts = [f"Category: {transaction.category}", f"Currency: {currency}"]
    if transaction.vendor_gstin:
        subtitle_parts.append(f"GSTIN: {transaction.vendor_gstin}")
    c.drawString(text_left, header_y + header_h - 41, "  |  ".join(subtitle_parts))

    # Category & Status Pill on Right of Header
    badge_text = (theme.category_badge_label or "VERIFIED RECEIPT").upper()[:24]
    badge_w = max(110, c.stringWidth(badge_text, "Helvetica-Bold", 8) + 18)
    badge_x = card_x + card_w - badge_w - 16
    badge_y = header_y + header_h - 30
    c.setFillColor(accent)
    c.roundRect(badge_x, badge_y, badge_w, 16, 8, fill=1, stroke=0)
    c.setFillColor(primary)
    c.setFont("Helvetica-Bold", 8)
    c.drawCentredString(badge_x + badge_w / 2, badge_y + 5, badge_text)

    c.setFillColor(header_text_color)
    c.setFont("Helvetica-Bold", 11)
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
        c.setFillColor(canvas_bg)
        c.setStrokeColor(border)
        c.roundRect(left_col_x, cursor_y - 64, card_w - 36, 72, 4, fill=1, stroke=1)
        cursor_y -= 10

    party_label = "BILLED TO (CUSTOMER)" if transaction.type == "INCOME" else "VENDOR / SUPPLIER"
    c.setFillColor(secondary)
    c.setFont("Helvetica-Bold", 8)
    offset_x = 6 if theme.layout_type == "executive_split" else 0
    c.drawString(left_col_x + offset_x, cursor_y, party_label)
    c.drawString(right_col_x, cursor_y, "TRANSACTION DETAILS")

    cursor_y -= 14
    c.setFillColor(ink)
    c.setFont("Helvetica-Bold", 11)
    c.drawString(left_col_x + offset_x, cursor_y, transaction.vendor_or_customer_name[:42])
    c.setFont("Helvetica", 9.5)
    c.drawString(
        right_col_x,
        cursor_y,
        f"Date: {transaction.payment_date.strftime('%Y-%m-%d %H:%M UTC')}",
    )

    cursor_y -= 13
    c.setFillColor(muted)
    c.setFont("Helvetica", 9)
    c.drawString(left_col_x + offset_x, cursor_y, f"Email: {transaction.email or 'N/A'}")
    c.drawString(right_col_x, cursor_y, f"Type: {transaction.type}  |  Status: {transaction.status}")

    if transaction.party_gstin or theme.show_department_badge:
        cursor_y -= 13
        left_extra = f"Party GSTIN: {transaction.party_gstin}" if transaction.party_gstin else f"Department: {transaction.department}"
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

    c.setFillColor(primary if theme.layout_type != "classic_ledger" else canvas_bg)
    c.setStrokeColor(border)
    c.rect(table_x, cursor_y - row_h, table_w, row_h, fill=1, stroke=1)
    c.setFillColor(colors.white if theme.layout_type != "classic_ledger" else primary)
    c.setFont("Helvetica-Bold", 8.5)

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
        if cursor_y < card_y + 205:
            c.setFillColor(muted)
            c.setFont("Helvetica-Oblique", 8.5)
            c.drawString(col_item, cursor_y - 12, f"... plus {len(items) - idx} additional item(s)")
            cursor_y -= row_h
            break

        if idx % 2 == 1:
            c.setFillColor(canvas_bg)
            c.rect(table_x, cursor_y - row_h, table_w, row_h, fill=1, stroke=0)

        c.setStrokeColor(border)
        c.line(table_x, cursor_y - row_h, table_x + table_w, cursor_y - row_h)

        c.setFillColor(ink)
        c.setFont("Helvetica", 9)
        c.drawString(col_item, cursor_y - row_h + 6, str(item.get("name", ""))[:46])
        c.drawRightString(col_qty, cursor_y - row_h + 6, f"{float(item.get('qty', 0)):g}")
        c.drawRightString(col_unit, cursor_y - row_h + 6, _fmt_money(float(item.get("unit_price", 0)), currency))
        c.setFont("Helvetica-Bold", 9)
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
            c.setFillColor(colors.white)
            c.setFont("Helvetica-Bold", 10.5)
            c.drawString(summary_x, cursor_y + 1, label)
            c.drawRightString(summary_x + summary_w - 6, cursor_y + 1, val)
            cursor_y -= 24
        else:
            c.setFillColor(muted if not bold else ink)
            c.setFont("Helvetica-Bold" if bold else "Helvetica", 9.5)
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

    if theme.show_payment_stamp:
        stamp_x = table_x
        stamp_y = cursor_y + 16
        c.saveState()
        c.setStrokeColor(accent)
        c.setLineWidth(1.5)
        c.roundRect(stamp_x, stamp_y, 148, 38, 4, fill=0, stroke=1)
        c.setFillColor(primary)
        c.setFont("Helvetica-Bold", 9)
        c.drawString(stamp_x + 10, stamp_y + 22, "PAYMENT VERIFIED: SUCCESS")
        c.setFillColor(secondary)
        c.setFont("Helvetica", 7.5)
        c.drawString(stamp_x + 10, stamp_y + 9, "PayGen AI Verified Invoice")
        c.restoreState()

    if theme.show_notes_footer:
        footer_y = card_y + 98
        c.setStrokeColor(border)
        c.line(card_x + 18, footer_y + 12, card_x + card_w - 18, footer_y + 12)
        c.setFillColor(muted)
        _draw_wrapped_text(
            c,
            theme.footer_note or "Thank you for your business.",
            card_x + 18,
            footer_y,
            card_w - 36,
            "Helvetica",
            8.5,
            11,
        )

    # Bottom-center QR code linking to the public live receipt view
    receipt_url = get_public_receipt_url(transaction.id)
    qr_size = 52
    qr_x = card_x + (card_w - qr_size) / 2
    qr_y = card_y + 30

    c.setFillColor(colors.white)
    c.setStrokeColor(border)
    c.setLineWidth(0.75)
    c.roundRect(qr_x - 4, qr_y - 4, qr_size + 8, qr_size + 8, 4, fill=1, stroke=1)

    qr_widget = QrCodeWidget(receipt_url, barFillColor=primary)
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
    c.linkURL(receipt_url, (qr_x, qr_y, qr_x + qr_size, qr_y + qr_size), relative=0)

    c.setFillColor(secondary)
    c.setFont("Helvetica-Bold", 7)
    c.drawCentredString(card_x + card_w / 2, card_y + 20, "Scan for live receipt")

    c.setFillColor(muted)
    c.setFont("Helvetica", 7.5)
    c.drawString(card_x + 18, card_y + 10, f"{shop_title}  |  Record ID #{transaction.id}")
    c.drawRightString(card_x + card_w - 18, card_y + 10, "© 2026 AI Samrat Private Limited")

    c.showPage()
    c.save()
    return pdf_path
