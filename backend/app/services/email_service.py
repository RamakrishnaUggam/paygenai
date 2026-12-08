from __future__ import annotations

import base64
import json
import re
import smtplib
import socket
from datetime import datetime, timezone
from email.message import EmailMessage
from email.utils import parseaddr
from pathlib import Path

import httpx
from sqlalchemy.orm import Session

from app.config import settings
from app.models import EmailLog, Transaction


def _sanitize_invoice_for_attachment(invoice_number: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_.-]+", "_", invoice_number.strip())
    return cleaned or "receipt"


def _fmt_currency(amount: float, currency: str = "INR") -> str:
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
    prefix = symbols.get((currency or "INR").upper(), f"{currency} ")
    return f"{prefix}{amount:,.2f}"


class _IPv4SMTP(smtplib.SMTP):
    """Force IPv4 DNS resolution so hosts without IPv6 egress avoid Errno 101."""

    def _get_socket(self, host, port, timeout):
        if timeout is not None and not timeout:
            raise ValueError("Non-blocking socket (timeout=0) is not supported")
        last_err: OSError | None = None
        for af, socktype, proto, _canonname, sa in socket.getaddrinfo(
            host, port, socket.AF_INET, socket.SOCK_STREAM
        ):
            sock = None
            try:
                sock = socket.socket(af, socktype, proto)
                if timeout is not None:
                    sock.settimeout(timeout)
                if self.source_address:
                    sock.bind(self.source_address)
                sock.connect(sa)
                return sock
            except OSError as err:
                last_err = err
                if sock is not None:
                    sock.close()
        if last_err is not None:
            raise last_err
        raise OSError(f"No IPv4 address resolved for {host}:{port}")


class _IPv4SMTP_SSL(smtplib.SMTP_SSL):
    """IPv4-only SMTP_SSL fallback for port 465."""

    def _get_socket(self, host, port, timeout):
        if timeout is not None and not timeout:
            raise ValueError("Non-blocking socket (timeout=0) is not supported")
        last_err: OSError | None = None
        for af, socktype, proto, _canonname, sa in socket.getaddrinfo(
            host, port, socket.AF_INET, socket.SOCK_STREAM
        ):
            sock = None
            try:
                sock = socket.socket(af, socktype, proto)
                if timeout is not None:
                    sock.settimeout(timeout)
                if self.source_address:
                    sock.bind(self.source_address)
                sock.connect(sa)
                sock = self.context.wrap_socket(sock, server_hostname=self._host)
                return sock
            except OSError as err:
                last_err = err
                if sock is not None:
                    sock.close()
        if last_err is not None:
            raise last_err
        raise OSError(f"No IPv4 address resolved for {host}:{port}")


def _send_via_brevo(
    *,
    api_key: str,
    sender: str,
    recipient: str,
    subject: str,
    plain_body: str,
    html_body: str,
    attachment_name: str,
    pdf_bytes: bytes,
) -> str:
    sender_name, sender_email = parseaddr(sender)
    if not sender_email:
        raise ValueError("Sender email is required for Brevo delivery (configure SMTP_FROM or SMTP_USER).")
    payload = {
        "sender": {"name": sender_name or "PayGen AI", "email": sender_email},
        "to": [{"email": recipient}],
        "subject": subject,
        "textContent": plain_body,
        "htmlContent": html_body,
        "attachment": [
            {
                "name": attachment_name,
                "content": base64.b64encode(pdf_bytes).decode("ascii"),
            }
        ],
    }
    resp = httpx.post(
        "https://api.brevo.com/v3/smtp/email",
        headers={"api-key": api_key, "Content-Type": "application/json", "Accept": "application/json"},
        json=payload,
        timeout=20.0,
    )
    if resp.status_code >= 400:
        raise RuntimeError(f"Brevo HTTP {resp.status_code}: {resp.text[:300]}")
    data = resp.json() if resp.content else {}
    return f"200 OK via Brevo HTTPS API (443) | messageId={data.get('messageId', 'accepted')}"


def _send_via_resend(
    *,
    api_key: str,
    sender: str,
    recipient: str,
    subject: str,
    plain_body: str,
    html_body: str,
    attachment_name: str,
    pdf_bytes: bytes,
) -> str:
    from_addr = sender or "PayGen AI <onboarding@resend.dev>"
    payload = {
        "from": from_addr,
        "to": [recipient],
        "subject": subject,
        "text": plain_body,
        "html": html_body,
        "attachments": [
            {
                "filename": attachment_name,
                "content": base64.b64encode(pdf_bytes).decode("ascii"),
            }
        ],
    }
    resp = httpx.post(
        "https://api.resend.com/emails",
        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
        json=payload,
        timeout=20.0,
    )
    if resp.status_code >= 400:
        raise RuntimeError(f"Resend HTTP {resp.status_code}: {resp.text[:300]}")
    data = resp.json() if resp.content else {}
    return f"200 OK via Resend HTTPS API (443) | id={data.get('id', 'accepted')}"


def _send_via_smtp_ipv4(
    *,
    host: str,
    port: int,
    smtp_user: str,
    smtp_pass: str,
    msg: EmailMessage,
) -> str:
    ports_to_try = [port]
    if 465 not in ports_to_try:
        ports_to_try.append(465)

    last_network_err: OSError | None = None
    for target_port in ports_to_try:
        try:
            if target_port == 465:
                with _IPv4SMTP_SSL(host, target_port, timeout=15) as server:
                    server.ehlo()
                    login_code, _ = server.login(smtp_user, smtp_pass)
                    refused = server.send_message(msg)
                    quit_code, quit_msg = server.quit()
                    tls_label = "SSL"
            else:
                with _IPv4SMTP(host, target_port, timeout=15) as server:
                    server.ehlo()
                    starttls_code, _ = server.starttls()
                    server.ehlo()
                    login_code, _ = server.login(smtp_user, smtp_pass)
                    refused = server.send_message(msg)
                    quit_code, quit_msg = server.quit()
                    tls_label = f"STARTTLS={starttls_code}"

            if refused:
                raise RuntimeError(f"Recipients refused: {refused}")
            quit_text = quit_msg.decode(errors="ignore") if isinstance(quit_msg, bytes) else quit_msg
            return (
                f"250 OK via {host}:{target_port} IPv4 ({tls_label}) | "
                f"AUTH={login_code} | QUIT={quit_code} {quit_text}"
            )
        except OSError as exc:
            last_network_err = exc
            continue

    assert last_network_err is not None
    raise OSError(
        f"SMTP network error ({last_network_err}). Note: Render Free Web Services block outbound SMTP ports "
        "(25, 465, 587). Add BREVO_API_KEY or RESEND_API_KEY in Render Environment to send emails over HTTPS (443)."
    ) from last_network_err


def send_receipt_email(
    db: Session,
    transaction: Transaction,
    recipient_email: str | None = None,
) -> EmailLog:
    """
    Automated receipt emails are ONLY sent for verified SUCCESS transactions
    with an existing ReportLab PDF. Prefers HTTPS APIs (Brevo / Resend) when
    configured (required on Render Free tier), with IPv4 SMTP fallback.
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
    receipt_url = f"{settings.FRONTEND_URL}/receipt/{transaction.id}"

    subject = "Your Payment Receipt - PayGen AI"
    attachment_name = f"Payment_Receipt_{_sanitize_invoice_for_attachment(transaction.invoice_number)}.pdf"

    log_entry = EmailLog(
        transaction_id=transaction.id,
        recipient_email=target_email,
        subject=subject,
        status="PENDING",
        smtp_response="Queued for receipt email delivery",
        sent_at=datetime.now(timezone.utc),
    )
    db.add(log_entry)
    db.commit()
    db.refresh(log_entry)

    brevo_key = settings.BREVO_API_KEY
    resend_key = settings.RESEND_API_KEY
    smtp_user = settings.SMTP_USER
    smtp_pass = settings.SMTP_PASS
    smtp_from = settings.SMTP_FROM or smtp_user or settings.OWNER_EMAIL

    if not brevo_key and not resend_key and (not smtp_user or not smtp_pass):
        log_entry.status = "FAILED"
        log_entry.smtp_response = (
            "Email credentials missing: set BREVO_API_KEY / RESEND_API_KEY (for Render HTTPS) "
            "or SMTP_USER and SMTP_PASS (for local Gmail SMTP)."
        )
        log_entry.sent_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(log_entry)
        return log_entry

    try:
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
            f"Live Receipt: {receipt_url}\n\n"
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
                <p style="margin: 18px 0;">
                  <a href="{receipt_url}" style="display: inline-block; background: #174EA6; color: #FFFFFF; text-decoration: none; padding: 10px 16px; border-radius: 6px; font-size: 13px; font-weight: bold;">View Live Receipt</a>
                </p>
                <p style="font-size: 12px; color: #475569; margin-top: 20px;">&copy; 2026 AI Samrat Private Limited. All rights reserved.</p>
              </div>
            </div>
          </body>
        </html>
        """

        pdf_bytes = Path(transaction.pdf_path).read_bytes()

        if brevo_key:
            response_msg = _send_via_brevo(
                api_key=brevo_key,
                sender=smtp_from,
                recipient=target_email,
                subject=subject,
                plain_body=plain_body,
                html_body=html_body,
                attachment_name=attachment_name,
                pdf_bytes=pdf_bytes,
            )
        elif resend_key:
            response_msg = _send_via_resend(
                api_key=resend_key,
                sender=smtp_from,
                recipient=target_email,
                subject=subject,
                plain_body=plain_body,
                html_body=html_body,
                attachment_name=attachment_name,
                pdf_bytes=pdf_bytes,
            )
        else:
            msg = EmailMessage()
            msg["Subject"] = subject
            msg["From"] = smtp_from
            msg["To"] = target_email
            msg.set_content(plain_body)
            msg.add_alternative(html_body, subtype="html")
            msg.add_attachment(
                pdf_bytes,
                maintype="application",
                subtype="pdf",
                filename=attachment_name,
            )
            response_msg = _send_via_smtp_ipv4(
                host=settings.SMTP_HOST,
                port=settings.SMTP_PORT,
                smtp_user=smtp_user,
                smtp_pass=smtp_pass,
                msg=msg,
            )

        log_entry.status = "SENT"
        log_entry.smtp_response = response_msg
    except Exception as exc:
        log_entry.status = "FAILED"
        log_entry.smtp_response = f"Email Delivery Error: {type(exc).__name__}: {exc}"

    log_entry.sent_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(log_entry)
    return log_entry
