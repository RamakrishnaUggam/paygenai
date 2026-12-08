from __future__ import annotations

import json
import re
import smtplib
from datetime import datetime, timezone
from email.message import EmailMessage
from pathlib import Path
from sqlalchemy.orm import Session

from app.config import settings
from app.models import EmailLog, Transaction


def _sanitize_invoice_for_attachment(invoice_number: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_.-]+", "_", invoice_number.strip())
    return cleaned or "receipt"


def _fmt_currency(amount: float, currency: str = "INR") -> str:
    symbols = {"INR": "₹", "USD": "$", "EUR": "€", "GBP": "£", "AED": "AED ", "SGD": "S$", "JPY": "¥", "CAD": "C$", "AUD": "A$"}
    prefix = symbols.get((currency or "INR").upper(), f"{currency} ")
    return f"{prefix}{amount:,.2f}"


def send_receipt_email(
    db: Session,
    transaction: Transaction,
    recipient_email: str | None = None,
) -> EmailLog:
    """
    Automated SMTP emails are ONLY sent for verified SUCCESS transactions
    with an existing ReportLab PDF. Logs every attempt to email_logs.
    """
    target_email = (recipient_email or transaction.email or "").strip()
    if transaction.status != "SUCCESS":
        raise ValueError(
            f"Email delivery blocked: transaction #{transaction.id} has status '{transaction.status}' (must be 'SUCCESS')."
        )
    if not target_email:
        raise ValueError(f"Transaction #{transaction.id} does not have a recipient email address.")
    if not transaction.pdf_path or not Path(transaction.pdf_path).exists():
        raise ValueError(f"Transaction #{transaction.id} is missing a generated ReportLab PDF file.")

    currency = transaction.currency or "INR"
    shop_name = (transaction.vendor_shop_name or "").strip() or "PayGen AI"
    gstin_line = f"\nVendor GSTIN: {transaction.vendor_gstin}" if transaction.vendor_gstin else ""

    subject = "Your Payment Receipt - PayGen AI"
    attachment_name = f"Payment_Receipt_{_sanitize_invoice_for_attachment(transaction.invoice_number)}.pdf"

    log_entry = EmailLog(
        transaction_id=transaction.id,
        recipient_email=target_email,
        subject=subject,
        status="PENDING",
        smtp_response="Queued for Gmail SMTP STARTTLS delivery",
        sent_at=datetime.now(timezone.utc),
    )
    db.add(log_entry)
    db.commit()
    db.refresh(log_entry)

    smtp_user = settings.SMTP_USER
    smtp_pass = settings.SMTP_PASS
    smtp_from = settings.SMTP_FROM or smtp_user

    if not smtp_user or not smtp_pass:
        log_entry.status = "FAILED"
        log_entry.smtp_response = (
            "SMTP credentials missing: configure SMTP_USER and SMTP_PASS (Gmail App Password) in backend/.env."
        )
        log_entry.sent_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(log_entry)
        return log_entry

    try:
        msg = EmailMessage()
        msg["Subject"] = subject
        msg["From"] = smtp_from
        msg["To"] = target_email

        items = json.loads(transaction.items_json or "[]")
        item_lines = "\n".join(
            f"- {item.get('name')} (x{item.get('qty')}): {_fmt_currency(float(item.get('line_total', 0)), currency)}"
            for item in items
        )

        plain_body = (
            f"Hello {transaction.vendor_or_customer_name},\n\n"
            f"Thank you for your verified payment to {shop_name}. Please find your official PDF receipt attached.\n\n"
            f"Invoice Number: {transaction.invoice_number}{gstin_line}\n"
            f"Category: {transaction.category}\n"
            f"Subtotal: {_fmt_currency(float(transaction.subtotal), currency)}\n"
            f"Tax / GST: {_fmt_currency(float(transaction.tax), currency)}\n"
            f"Discount: {_fmt_currency(float(transaction.discount), currency)}\n"
            f"Total Paid: {_fmt_currency(float(transaction.total_amount), currency)}\n\n"
            f"Items:\n{item_lines}\n\n"
            "Regards,\nAI Samrat Private Limited"
        )
        gstin_html = (
            f"<tr><td style='padding: 6px 0; color: #475569;'>Vendor GSTIN</td><td style='text-align: right;'>{transaction.vendor_gstin}</td></tr>"
            if transaction.vendor_gstin
            else ""
        )
        html_body = f"""
        <html>
          <body style="font-family: Arial, sans-serif; background-color: #F5F8FC; padding: 24px; color: #0F172A;">
            <div style="max-width: 600px; margin: auto; background: #FFFFFF; border: 1px solid #D5DFEA; border-radius: 8px; overflow: hidden;">
              <div style="background: #091E53; color: #FFFFFF; padding: 20px 24px; border-bottom: 3px solid #00C2E8;">
                <h2 style="margin: 0; font-size: 20px;">{shop_name}</h2>
                <p style="margin: 4px 0 0; font-size: 13px; color: #CBE4FF;">Verified Payment Receipt &mdash; Invoice #{transaction.invoice_number}</p>
              </div>
              <div style="padding: 24px;">
                <p>Hello <strong>{transaction.vendor_or_customer_name}</strong>,</p>
                <p>Your payment has been verified with status <strong style="color: #174EA6;">SUCCESS</strong>. Your official PDF receipt is attached as <code>{attachment_name}</code>.</p>
                <table style="width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 14px;">
                  <tr><td style="padding: 6px 0; color: #475569;">Invoice Number</td><td style="text-align: right; font-weight: bold;">{transaction.invoice_number}</td></tr>
                  {gstin_html}
                  <tr><td style="padding: 6px 0; color: #475569;">Subtotal</td><td style="text-align: right;">{_fmt_currency(float(transaction.subtotal), currency)}</td></tr>
                  <tr><td style="padding: 6px 0; color: #475569;">Tax / GST</td><td style="text-align: right;">{_fmt_currency(float(transaction.tax), currency)}</td></tr>
                  <tr><td style="padding: 6px 0; color: #475569;">Discount</td><td style="text-align: right;">-{_fmt_currency(float(transaction.discount), currency)}</td></tr>
                  <tr style="border-top: 1px solid #D5DFEA;"><td style="padding: 10px 0; font-weight: bold; color: #091E53;">Total Amount</td><td style="text-align: right; font-weight: bold; color: #091E53; font-size: 16px;">{_fmt_currency(float(transaction.total_amount), currency)}</td></tr>
                </table>
                <p style="font-size: 12px; color: #475569; margin-top: 20px;">&copy; 2026 AI Samrat Private Limited. All rights reserved.</p>
              </div>
            </div>
          </body>
        </html>
        """
        msg.set_content(plain_body)
        msg.add_alternative(html_body, subtype="html")

        pdf_bytes = Path(transaction.pdf_path).read_bytes()
        msg.add_attachment(
            pdf_bytes,
            maintype="application",
            subtype="pdf",
            filename=attachment_name,
        )

        with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=20) as server:
            server.ehlo()
            starttls_code, _ = server.starttls()
            server.ehlo()
            login_code, _ = server.login(smtp_user, smtp_pass)
            refused = server.send_message(msg)
            quit_code, quit_msg = server.quit()

        if refused:
            log_entry.status = "FAILED"
            log_entry.smtp_response = f"Recipients refused: {refused}"
        else:
            log_entry.status = "SENT"
            log_entry.smtp_response = (
                f"250 OK via {settings.SMTP_HOST}:{settings.SMTP_PORT} STARTTLS | "
                f"TLS={starttls_code} | AUTH={login_code} | QUIT={quit_code} {quit_msg.decode(errors='ignore') if isinstance(quit_msg, bytes) else quit_msg}"
            )
    except Exception as exc:
        log_entry.status = "FAILED"
        log_entry.smtp_response = f"SMTP Error: {type(exc).__name__}: {exc}"

    log_entry.sent_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(log_entry)
    return log_entry
