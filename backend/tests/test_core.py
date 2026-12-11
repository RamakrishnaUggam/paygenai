from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.database import Base, get_db
from app.main import app
from app.schemas import ReceiptThemeConfig
from app.services import gemini_service


@pytest.fixture()
def client(tmp_path: Path):
    db_file = tmp_path / "test_paygen.db"
    engine = create_engine(
        f"sqlite:///{db_file.as_posix()}",
        connect_args={"check_same_thread": False},
    )
    TestingSessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    Base.metadata.create_all(bind=engine)

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def test_health_endpoint(client: TestClient):
    root_res = client.get("/")
    assert root_res.status_code == 200
    assert root_res.json()["status"] == "ok"

    res = client.get("/api/health")
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "ok"
    assert data["app"] == "PayGen AI"
    assert data["database"] in ("sqlite", "postgresql")


def test_hex_color_normalization():
    cfg = ReceiptThemeConfig(
        primary_color="091E53",
        secondary_color="174ea6",
        accent_color="00c2e8",
        surface_color="fff",
        border_color="bad_hex",
    )
    assert cfg.primary_color == "#091E53"
    assert cfg.secondary_color == "#174EA6"
    assert cfg.accent_color == "#00C2E8"
    assert cfg.surface_color == "#FFFFFF"
    assert cfg.border_color == "#D5DFEA"


def test_vendor_profile_currency_and_gstin(client: TestClient):
    put_res = client.put(
        "/api/vendors/profile",
        json={
            "owner_uid": "vendor-123",
            "shop_name": "Samrat Digital Store",
            "gstin": "27aabcu9603r1zm",
            "default_currency": "INR",
            "business_email": "billing@samrat.in",
        },
    )
    assert put_res.status_code == 200
    prof = put_res.json()
    assert prof["shop_name"] == "Samrat Digital Store"
    assert prof["gstin"] == "27AABCU9603R1ZM"
    assert prof["default_currency"] == "INR"


def test_golden_rule_1_python_math_validation(client: TestClient):
    payload = {
        "items": [
            {"name": "Cloud Seat", "qty": 2, "unit_price": 50.0, "line_total": 110.0},
            {"name": "Support Pack", "qty": 1, "unit_price": 25.0},
        ],
        "tax": 10.0,
        "discount": 5.0,
        "reported_subtotal": 140.0,
        "reported_total": 999.0,
    }
    res = client.post("/api/transactions/validate-math", json=payload)
    assert res.status_code == 200
    data = res.json()
    assert data["computed_subtotal"] == 125.0
    assert data["computed_total"] == 130.0
    assert data["has_discrepancy"] is True
    assert len(data["discrepancies"]) == 3


def test_golden_rules_2_and_3_pdf_and_ledger_separation(client: TestClient):
    pending_res = client.post(
        "/api/transactions",
        json={
            "type": "INCOME",
            "status": "PENDING",
            "vendor_or_customer_name": "Pending Corp",
            "currency": "INR",
            "email": "billing@pending.test",
            "invoice_number": "INV-PEND-001",
            "category": "Subscriptions",
            "department": "Sales",
            "items": [{"name": "Monthly Plan", "qty": 1, "unit_price": 200.0}],
            "tax": 20.0,
            "discount": 0.0,
            "auto_send_email": False,
        },
    )
    assert pending_res.status_code == 201
    pending_tx = pending_res.json()
    assert pending_tx["pdf_exists"] is True
    assert pending_tx["total_amount"] == 220.0

    blocked_email = client.post(f"/api/emails/send/{pending_tx['id']}")
    assert blocked_email.status_code == 400

    cancelled_res = client.post(
        "/api/transactions",
        json={
            "type": "INCOME",
            "status": "CANCELLED",
            "vendor_or_customer_name": "Cancelled Corp",
            "currency": "INR",
            "invoice_number": "INV-CANC-001",
            "category": "Subscriptions",
            "department": "Sales",
            "items": [{"name": "Monthly Plan", "qty": 1, "unit_price": 200.0}],
            "tax": 20.0,
            "discount": 0.0,
            "auto_send_email": False,
        },
    )
    assert cancelled_res.status_code == 201
    blocked_pdf = client.post(f"/api/transactions/{cancelled_res.json()['id']}/generate-pdf")
    assert blocked_pdf.status_code == 400

    success_res = client.post(
        "/api/transactions",
        json={
            "type": "INCOME",
            "status": "SUCCESS",
            "vendor_or_customer_name": "Verified Client LLC",
            "vendor_shop_name": "Samrat Digital Store",
            "vendor_gstin": "27AABCU9603R1ZM",
            "party_gstin": "29AABCU9603R1ZP",
            "currency": "INR",
            "email": "ap@verified.test",
            "invoice_number": "INV-SUCC-002",
            "category": "Professional Services",
            "department": "Advisory",
            "items": [{"name": "AI Audit", "qty": 2, "unit_price": 500.0}],
            "tax": 100.0,
            "discount": 50.0,
            "reported_total": 9999.0,
            "auto_send_email": False,
        },
    )
    assert success_res.status_code == 201
    succ_tx = success_res.json()
    assert succ_tx["total_amount"] == 1050.0
    assert succ_tx["currency"] == "INR"
    assert succ_tx["vendor_shop_name"] == "Samrat Digital Store"
    assert succ_tx["vendor_gstin"] == "27AABCU9603R1ZM"
    assert succ_tx["pdf_exists"] is True

    pdf_download = client.get(f"/api/transactions/{succ_tx['id']}/pdf")
    assert pdf_download.status_code == 200
    assert pdf_download.headers["content-type"] == "application/pdf"
    assert pdf_download.content.startswith(b"%PDF-")

    exp_res = client.post(
        "/api/ocr/approve",
        json={
            "vendor_name": "AWS Cloud",
            "vendor_gstin": "27AAACA1234A1Z5",
            "currency": "USD",
            "invoice_number": "BILL-EXP-003",
            "category": "Utilities",
            "department": "Engineering",
            "items": [{"name": "Compute Instances", "qty": 1, "unit_price": 300.0}],
            "tax": 0.0,
            "discount": 0.0,
            "status": "SUCCESS",
            "is_paid": False,
        },
    )
    assert exp_res.status_code == 201
    exp_tx = exp_res.json()
    assert exp_tx["type"] == "EXPENSE"
    assert exp_tx["currency"] == "USD"

    overview = client.get("/api/analytics/overview").json()
    assert overview["total_revenue"] == 1050.0
    assert overview["total_expenses"] == 300.0
    assert overview["net_cash"] == 750.0
    alert_types = {a["alert_type"] for a in overview["reconciliation_alerts"]}
    assert "UNPAID_EXPENSE" in alert_types


def test_gemini_429_model_fallback(monkeypatch):
    calls: list[str] = []

    class FakeInteractions:
        def create(self, model, **_kwargs):
            calls.append(model)
            if model == "gemini-4-hydrogen":
                raise RuntimeError("Error code: 429 - Rate limit exceeded (too_many_requests)")
            return SimpleNamespace(
                output_text='{"layout_type":"corporate_modern","header_style":"banner_solid","primary_color":"091E53","secondary_color":"#174EA6","accent_color":"#00C2E8","surface_color":"#FFFFFF","border_color":"#D5DFEA","show_logo":true,"show_tax_breakdown":true,"show_discount_row":true,"show_department_badge":true,"show_payment_stamp":true,"show_notes_footer":true,"footer_note":"Thanks","category_badge_label":"RETAIL","rationale":"Fallback worked"}'
            )

    monkeypatch.setattr(gemini_service.settings, "GEMINI_MODEL", "gemini-4-hydrogen")
    monkeypatch.setattr(
        gemini_service,
        "_get_client",
        lambda: SimpleNamespace(interactions=FakeInteractions()),
    )
    res = gemini_service.recommend_receipt_design_with_gemini("Retail", "POS billing")
    assert calls[0] == "gemini-4-hydrogen"
    assert calls[1] == "gemini-3.5-flash-lite"
    assert res.primary_color == "#091E53"


def _build_sample_invoice_png_bytes() -> bytes:
    import io
    from PIL import Image, ImageDraw, ImageFont

    img = Image.new("RGB", (900, 520), color="white")
    draw = ImageDraw.Draw(img)
    try:
        font = ImageFont.truetype("arial.ttf", 22)
    except Exception:
        font = ImageFont.load_default()

    lines = [
        "Samrat Cloud Hosting Ltd",
        "GSTIN: 27AABCU9603R1ZM",
        "Invoice No: INV-LOC-901",
        "Date: 2026-12-08",
        "Cloud Server Plan    2   500.00   1000.00",
        "Domain Renewal       1   200.00    200.00",
        "Subtotal: 1200.00",
        "GST: 216.00",
        "Discount: 16.00",
        "Grand Total: 1400.00",
    ]
    y = 30
    for ln in lines:
        draw.text((40, y), ln, fill="black", font=font)
        y += 42

    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_local_ocr_png_image_extraction(client: TestClient, monkeypatch):
    from services import text_extraction

    monkeypatch.setattr(text_extraction.settings, "LLAMA_CLOUD_API_KEY", "")
    png_bytes = _build_sample_invoice_png_bytes()
    res = client.post(
        "/api/ocr/extract",
        files={"file": ("receipt_sample.png", png_bytes, "image/png")},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["model_used"] == "local-rapidocr"
    assert data["ocr_provider_used"] == "fallback_ocr"
    assert "Samrat" in data["vendor_name"]
    assert data["invoice_number"] == "INV-LOC-901"
    assert data["date"] == "2026-12-08"
    assert data["vendor_gstin"] == "27AABCU9603R1ZM"
    assert data["math_validation"]["computed_total"] > 0
    assert "Samrat Cloud Hosting" in data["raw_text"]


def test_local_ocr_native_pdf_extraction(client: TestClient, monkeypatch):
    import io
    from reportlab.pdfgen import canvas
    from services import text_extraction

    monkeypatch.setattr(text_extraction.settings, "LLAMA_CLOUD_API_KEY", "")

    buf = io.BytesIO()
    c = canvas.Canvas(buf)
    c.setFont("Helvetica", 12)
    c.drawString(50, 780, "Vendor: Apex Office Supplies")
    c.drawString(50, 760, "Invoice No: BILL-PDF-404")
    c.drawString(50, 740, "Date: 08/12/2026")
    c.drawString(50, 700, "Printer Paper Box  2  450.00  900.00")
    c.drawString(50, 660, "Subtotal: 900.00")
    c.drawString(50, 640, "Tax: 90.00")
    c.drawString(50, 620, "Discount: 40.00")
    c.drawString(50, 600, "Grand Total: 950.00")
    c.showPage()
    c.save()

    res = client.post(
        "/api/ocr/extract",
        files={"file": ("native_bill.pdf", buf.getvalue(), "application/pdf")},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["model_used"] == "local-pdfplumber"
    assert data["ocr_provider_used"] == "fallback_ocr"
    assert data["vendor_name"] == "Apex Office Supplies"
    assert data["invoice_number"] == "BILL-PDF-404"
    assert data["date"] == "2026-12-08"
    assert data["category"] == "Office Supplies"
    assert data["math_validation"]["computed_subtotal"] == 900.0
    assert data["math_validation"]["tax"] == 90.0
    assert data["math_validation"]["discount"] == 40.0
    assert data["math_validation"]["computed_total"] == 950.0
    assert data["math_validation"]["has_discrepancy"] is False
    assert "Printer Paper Box" in data["raw_text"]


def test_local_ocr_scanned_pdf_pymupdf_fallback(client: TestClient, monkeypatch):
    import io
    from reportlab.lib.utils import ImageReader
    from reportlab.pdfgen import canvas
    from services import text_extraction

    monkeypatch.setattr(text_extraction.settings, "LLAMA_CLOUD_API_KEY", "")

    png_bytes = _build_sample_invoice_png_bytes()
    pdf_buf = io.BytesIO()
    c = canvas.Canvas(pdf_buf)
    c.drawImage(ImageReader(io.BytesIO(png_bytes)), 30, 350, width=520, height=300)
    c.showPage()
    c.save()

    res = client.post(
        "/api/ocr/extract",
        files={"file": ("scanned_bill.pdf", pdf_buf.getvalue(), "application/pdf")},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["model_used"] == "local-pymupdf-rapidocr"
    assert data["ocr_provider_used"] == "fallback_ocr"
    assert data["invoice_number"] == "INV-LOC-901"
    assert "Samrat" in data["raw_text"]


def test_llamaparse_v2_happy_path_and_cleanup(client: TestClient, monkeypatch):
    from services import text_extraction

    deleted_ids: list[str] = []
    parse_calls: list[dict] = []

    class FakeFiles:
        async def create(self, *, file, purpose):
            assert purpose == "parse"
            return SimpleNamespace(id="file-llama-123")

        async def delete(self, file_id):
            deleted_ids.append(file_id)

    class FakeParsing:
        async def parse(self, **kwargs):
            parse_calls.append(kwargs)
            md = (
                "# Samrat Cloud Services\n"
                "**GSTIN:** 27AABCU9603R1ZM\n"
                "**Invoice No:** INV-LP-2026\n"
                "**Date:** 2026-12-08\n\n"
                "| Item | Qty | Unit Price | Total |\n"
                "| --- | --- | --- | --- |\n"
                "| Cloud GPU Node | 2 | 500.00 | 1000.00 |\n"
                "| Storage Addon | 1 | 200.00 | 200.00 |\n\n"
                "**Subtotal:** 1200.00\n"
                "**GST:** 216.00\n"
                "**Discount:** 16.00\n"
                "**Grand Total:** 1400.00\n"
            )
            return SimpleNamespace(
                markdown_full=md,
                text_full="Samrat Cloud Services INV-LP-2026",
                markdown=None,
                text=None,
            )

    class FakeAsyncLlamaCloud:
        def __init__(self, *, api_key, max_retries=5):
            assert api_key == "llx-test-key"
            assert max_retries == 5
            self.files = FakeFiles()
            self.parsing = FakeParsing()

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

    monkeypatch.setattr(text_extraction.settings, "LLAMA_CLOUD_API_KEY", "llx-test-key")
    monkeypatch.setattr(text_extraction.settings, "LLAMAPARSE_DEFAULT_TIER", "cost_effective")
    monkeypatch.setattr(text_extraction, "AsyncLlamaCloud", FakeAsyncLlamaCloud)

    png_bytes = _build_sample_invoice_png_bytes()
    res = client.post(
        "/api/ocr/extract",
        files={"file": ("llama_receipt.png", png_bytes, "image/png")},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["ocr_provider_used"] == "llamaparse"
    assert data["model_used"] == "llamaparse:cost_effective"
    assert data["vendor_name"] == "Samrat Cloud Services"
    assert data["invoice_number"] == "INV-LP-2026"
    assert data["math_validation"]["computed_subtotal"] == 1200.0
    assert data["math_validation"]["tax"] == 216.0
    assert data["math_validation"]["discount"] == 16.0
    assert data["math_validation"]["computed_total"] == 1400.0
    assert data["math_validation"]["has_discrepancy"] is False
    assert "| Cloud GPU Node |" in data["raw_text"]

    assert len(parse_calls) == 1
    assert parse_calls[0]["tier"] == "cost_effective"
    assert parse_calls[0]["version"] == "latest"
    assert parse_calls[0]["expand"] == ["text", "markdown"]
    assert deleted_ids == ["file-llama-123"]


def test_llamaparse_error_triggers_safe_fallback_and_cleanup(client: TestClient, monkeypatch):
    from services import text_extraction

    deleted_ids: list[str] = []

    class FakeFiles:
        async def create(self, *, file, purpose):
            return SimpleNamespace(id="file-llama-err")

        async def delete(self, file_id):
            deleted_ids.append(file_id)

    class FakeParsing:
        async def parse(self, **_kwargs):
            raise TimeoutError("LlamaCloud timed out")

    class FakeAsyncLlamaCloud:
        def __init__(self, *, api_key, max_retries=5):
            self.files = FakeFiles()
            self.parsing = FakeParsing()

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

    monkeypatch.setattr(text_extraction.settings, "LLAMA_CLOUD_API_KEY", "llx-test-key")
    monkeypatch.setattr(text_extraction, "AsyncLlamaCloud", FakeAsyncLlamaCloud)

    png_bytes = _build_sample_invoice_png_bytes()
    res = client.post(
        "/api/ocr/extract",
        files={"file": ("fallback_receipt.png", png_bytes, "image/png")},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["ocr_provider_used"] == "fallback_ocr"
    assert data["model_used"] == "local-rapidocr"
    assert deleted_ids == ["file-llama-err"]


def test_llamaparse_html_table_and_inclusive_gst_parsing():
    from app.services.local_ocr_service import parse_receipt_text
    from app.services.math_validator import validate_and_compute_math
    from app.schemas import LineItemInput

    # Case 1: HTML table with USD currency and "3hrs" (must detect USD, not INR)
    html_usd = """
    # receipt
    FROM
    East Repair Inc.
    RECEIPT # US-001
    RECEIPT DATE 11/02/2019
    <table><thead><tr><th>QTY</th><th>DESCRIPTION</th><th>UNIT PRICE</th><th>AMOUNT</th></tr></thead>
    <tbody>
      <tr><td>1</td><td>Front brake cables</td><td>100.00</td><td>100.00</td></tr>
      <tr><td>2</td><td>Pedal arms</td><td>15.00</td><td>30.00</td></tr>
      <tr><td>3</td><td>Labor 3hrs</td><td>5.00</td><td>15.00</td></tr>
    </tbody></table>
    <table><tr><td>Subtotal</td><td>145.00</td></tr><tr><td>Sales Tax 6.25%</td><td>9.06</td></tr><tr><td><b>TOTAL</b></td><td><b>$154.06</b></td></tr></table>
    """
    p1 = parse_receipt_text(html_usd)
    assert p1.vendor_name == "East Repair Inc."
    assert p1.currency == "USD"
    assert p1.invoice_number == "US-001"
    assert len(p1.items) == 3
    m1 = validate_and_compute_math(
        [LineItemInput(name=i.name, qty=i.qty, unit_price=i.unit_price, line_total=i.line_total) for i in p1.items],
        tax=p1.tax,
        discount=p1.discount,
        reported_total=p1.total,
    )
    assert m1.computed_total == 154.06
    assert m1.has_discrepancy is False

    # Case 2: Retail MRP GST-inclusive bill (must not double-add GST Summary tax)
    html_mrp = """
    # CARRY MART HYPERMARKET
    GSTIN :29AAOFC5416GIZA
    <table><thead><tr><th>Bill No</th><th>H-127142</th></tr><tr><th>Date</th><th>06/12/26</th></tr></thead></table>
    <table><thead><tr><th>Item</th><th>MRP</th><th>QTY</th><th>Price</th><th>Amount</th></tr></thead>
    <tbody>
      <tr><td>EXO BAR 190G</td><td>5.00</td><td>1.00</td><td>5.00</td><td>5.00</td></tr>
      <tr><td>SOAP BOX</td><td>45.00</td><td>1.00</td><td>43.00</td><td>43.00</td></tr>
    </tbody></table>
    <table><tr><td>Total</td><td>48.00</td></tr></table>
    **Saved** **2.00**
    <table><thead><tr><th>GST %</th><th>Taxable</th><th>GST</th><th>CGST</th><th>SGST</th></tr></thead>
    <tbody><tr><td>Total</td><td>40.68</td><td>7.32</td><td>3.66</td><td>3.66</td></tr></tbody></table>
    """
    p2 = parse_receipt_text(html_mrp)
    assert p2.vendor_name == "CARRY MART HYPERMARKET"
    assert p2.invoice_number == "H-127142"
    assert p2.date == "2026-12-06"
    assert p2.tax == 0.0
    assert p2.discount == 0.0
    assert p2.total == 48.0
    assert len(p2.items) == 2


def test_one_time_vendor_first_acceptance_workflow(client: TestClient, monkeypatch):
    from app.config import settings

    monkeypatch.setattr(settings, "OWNER_EMAIL", "owner@aisamrat.com")

    # 1. Owner registers / logs in -> auto-promoted OWNER + APPROVED + first_login_accepted=True
    owner_res = client.post(
        "/api/auth/sync",
        json={
            "firebase_uid": "uid-owner-1",
            "email": "OWNER@aisamrat.com",
            "display_name": "Samrat Owner",
        },
    )
    assert owner_res.status_code == 200
    owner = owner_res.json()
    assert owner["role"] == "OWNER"
    assert owner["approval_status"] == "APPROVED"
    assert owner["first_login_accepted"] is True

    # 2. Vendor registers / logs in for the first time -> PENDING + first_login_accepted=False
    v_res = client.post(
        "/api/auth/sync",
        json={
            "firebase_uid": "uid-vendor-1",
            "email": "shop1@vendor.in",
            "display_name": "Shop One",
        },
    )
    assert v_res.status_code == 200
    vendor = v_res.json()
    assert vendor["role"] == "VENDOR"
    assert vendor["approval_status"] == "PENDING"
    assert vendor["first_login_accepted"] is False

    # 3. Repeated login while unapproved stays PENDING
    v_retry = client.post(
        "/api/auth/sync",
        json={"firebase_uid": "uid-vendor-1", "email": "shop1@vendor.in"},
    )
    assert v_retry.status_code == 200
    assert v_retry.json()["approval_status"] == "PENDING"
    assert v_retry.json()["first_login_accepted"] is False

    # 4. Non-owner cannot list or approve vendors
    forbidden = client.get("/api/auth/vendors?owner_uid=uid-vendor-1")
    assert forbidden.status_code == 403
    forbidden_approve = client.post(
        f"/api/auth/vendors/{vendor['id']}/approve?owner_uid=uid-vendor-1"
    )
    assert forbidden_approve.status_code == 403

    # 5. Owner lists vendors and approves vendor once
    listed = client.get("/api/auth/vendors?owner_uid=uid-owner-1")
    assert listed.status_code == 200
    assert len(listed.json()) == 1
    assert listed.json()[0]["approval_status"] == "PENDING"

    approved = client.post(
        f"/api/auth/vendors/{vendor['id']}/approve?owner_uid=uid-owner-1"
    )
    assert approved.status_code == 200
    assert approved.json()["approval_status"] == "APPROVED"
    assert approved.json()["first_login_accepted"] is True

    # 6. Future vendor logins pass immediately without re-approval
    v_future = client.post(
        "/api/auth/sync",
        json={"firebase_uid": "uid-vendor-1", "email": "shop1@vendor.in"},
    )
    assert v_future.status_code == 200
    assert v_future.json()["approval_status"] == "APPROVED"
    assert v_future.json()["first_login_accepted"] is True


def test_render_production_entrypoint_cors_and_db_ssl(monkeypatch):
    import main as root_main
    from app import config as cfg

    assert root_main.app is not None

    # Neon / Postgres URL normalization with sslmode=require + SQLite fallback
    assert cfg._normalize_database_url("").startswith("sqlite:///")
    pg_norm = cfg._normalize_database_url("postgres://user:pass@ep-demo.neon.tech/neondb")
    assert pg_norm.startswith("postgresql://")
    assert "sslmode=require" in pg_norm

    # CORS includes FRONTEND_URL + localhost:5173 + localhost:3000
    monkeypatch.setenv("FRONTEND_URL", "https://paygen-ui.onrender.com/")
    origins = cfg._build_cors_origins()
    assert "https://paygen-ui.onrender.com" in origins
    assert "http://localhost:5173" in origins
    assert "http://localhost:3000" in origins


def test_gemini_503_high_demand_fallback(monkeypatch):
    calls: list[str] = []

    class FakeInteractions:
        def create(self, model, **_kwargs):
            calls.append(model)
            if model == "gemini-4-hydrogen":
                raise RuntimeError(
                    "Error code: 503 - {'error': {'message': 'gemini-4-hydrogen is currently experiencing high demand, spikes in demand are usually temporary. Please try again later.', 'code': 'service_unavailable'}}"
                )
            return SimpleNamespace(
                output_text='{"layout_type":"corporate_modern","header_style":"banner_solid","primary_color":"#091E53","secondary_color":"#174EA6","accent_color":"#00C2E8","surface_color":"#FFFFFF","border_color":"#D5DFEA","show_logo":true,"show_tax_breakdown":true,"show_discount_row":true,"show_department_badge":true,"show_payment_stamp":true,"show_notes_footer":true,"footer_note":"Thanks","category_badge_label":"RETAIL","rationale":"503 fallback succeeded"}'
            )

    monkeypatch.setattr(gemini_service.settings, "GEMINI_MODEL", "gemini-4-hydrogen")
    monkeypatch.setattr(
        gemini_service,
        "_get_client",
        lambda: SimpleNamespace(interactions=FakeInteractions()),
    )
    res = gemini_service.recommend_receipt_design_with_gemini("Retail", "POS billing")
    assert calls[0] == "gemini-4-hydrogen"
    assert calls[1] == "gemini-3.5-flash-lite"
    assert res.rationale == "503 fallback succeeded"


def test_public_receipt_and_qr_endpoints(client: TestClient):
    import base64

    # Invalid UPI ID rejected
    bad_prof = client.put(
        "/api/vendors/profile",
        json={
            "owner_uid": "default-vendor",
            "shop_name": "PayGen Live Store",
            "default_currency": "INR",
            "upi_id": "invalid-upi-format",
        },
    )
    assert bad_prof.status_code == 422

    # Valid UPI ID and base64 PNG logo saved cleanly
    tiny_png_b64 = base64.b64encode(_build_sample_invoice_png_bytes()).decode("ascii")
    logo_data_url = f"data:image/png;base64,{tiny_png_b64}"
    good_prof = client.post(
        "/api/vendors/profile",
        json={
            "owner_uid": "default-vendor",
            "shop_name": "PayGen Live Store",
            "default_currency": "INR",
            "upi_id": "samrat@okaxis",
            "logo_data": logo_data_url,
        },
    )
    assert good_prof.status_code == 200
    assert good_prof.json()["upi_id"] == "samrat@okaxis"
    assert good_prof.json()["logo_data"] == logo_data_url

    # 1. PENDING INCOME bill gets dynamic UPI QR
    pend = client.post(
        "/api/transactions",
        json={
            "owner_uid": "default-vendor",
            "type": "INCOME",
            "status": "PENDING",
            "vendor_or_customer_name": "Pending QR User",
            "vendor_shop_name": "PayGen Live Store",
            "currency": "INR",
            "invoice_number": "INV-QR-PEND",
            "category": "Retail",
            "department": "POS",
            "items": [{"name": "Test Item", "qty": 1, "unit_price": 499.0}],
            "tax": 0.0,
            "discount": 0.0,
            "auto_send_email": False,
        },
    ).json()
    pub_pend = client.get(f"/api/transactions/public/{pend['id']}")
    assert pub_pend.status_code == 200
    pend_data = pub_pend.json()
    assert pend_data["has_upi_qr"] is True
    assert "upi://pay?pa=samrat@okaxis" in pend_data["upi_uri"]
    assert "am=499.00" in pend_data["upi_uri"]
    assert "tn=Invoice-INV-QR-PEND" in pend_data["upi_uri"]

    qr_res = client.get(f"/api/transactions/public/{pend['id']}/qr")
    assert qr_res.status_code == 200
    assert qr_res.headers["content-type"] == "image/png"
    assert qr_res.content.startswith(b"\x89PNG")

    pend_pdf = client.get(f"/api/transactions/{pend['id']}/pdf")
    assert pend_pdf.status_code == 200
    assert b"upi://pay?pa=samrat@okaxis" in pend_pdf.content

    # 2. Marking PENDING -> SUCCESS removes UPI QR completely
    paid_res = client.patch(
        f"/api/transactions/{pend['id']}/status",
        json={"status": "SUCCESS", "auto_send_email": False},
    )
    assert paid_res.status_code == 200
    pub_paid = client.get(f"/api/transactions/public/{pend['id']}").json()
    assert pub_paid["has_upi_qr"] is False
    assert pub_paid["upi_uri"] is None
    assert pub_paid["qr_url"] is None
    assert client.get(f"/api/transactions/public/{pend['id']}/qr").status_code == 400

    paid_pdf = client.get(f"/api/transactions/{pend['id']}/pdf")
    assert paid_pdf.status_code == 200
    assert b"upi://pay" not in paid_pdf.content

    # 3. EXPENSE transactions never get QR codes
    exp = client.post(
        "/api/transactions",
        json={
            "owner_uid": "default-vendor",
            "type": "EXPENSE",
            "status": "SUCCESS",
            "vendor_or_customer_name": "Office Rent",
            "currency": "INR",
            "invoice_number": "EXP-QR-001",
            "category": "Rent",
            "department": "Admin",
            "items": [{"name": "Monthly Rent", "qty": 1, "unit_price": 15000.0}],
            "tax": 0.0,
            "discount": 0.0,
            "auto_send_email": False,
        },
    ).json()
    assert client.get(f"/api/transactions/public/{exp['id']}/qr").status_code == 400
    exp_pdf = client.get(f"/api/transactions/{exp['id']}/pdf")
    assert exp_pdf.status_code == 200
    assert b"upi://pay" not in exp_pdf.content


def test_email_brevo_https_and_smtp_ipv4_fallback_error(client: TestClient, monkeypatch):
    from app.services import email_service

    tx_res = client.post(
        "/api/transactions",
        json={
            "type": "INCOME",
            "status": "SUCCESS",
            "vendor_or_customer_name": "Email Customer",
            "currency": "INR",
            "email": "buyer@example.com",
            "invoice_number": "INV-EMAIL-443",
            "category": "Retail",
            "department": "Sales",
            "items": [{"name": "License", "qty": 1, "unit_price": 250.0}],
            "tax": 0.0,
            "discount": 0.0,
            "auto_send_email": False,
        },
    )
    assert tx_res.status_code == 201
    tx_id = tx_res.json()["id"]

    # 1. Verify Brevo HTTPS port 443 delivery path when BREVO_API_KEY is configured
    captured_requests: list[dict] = []

    def fake_httpx_post(url, headers=None, json=None, timeout=None):
        captured_requests.append({"url": url, "headers": headers, "json": json})
        return SimpleNamespace(
            status_code=201,
            content=b'{"messageId":"<brevo-msg-123>"}',
            text='{"messageId":"<brevo-msg-123>"}',
            json=lambda: {"messageId": "<brevo-msg-123>"},
        )

    monkeypatch.setattr(email_service.settings, "BREVO_API_KEY", "xkeysib-test-key")
    monkeypatch.setattr(email_service.settings, "RESEND_API_KEY", "")
    monkeypatch.setattr(email_service.settings, "SMTP_FROM", "billing@paygenai.com")
    monkeypatch.setattr(email_service.httpx, "post", fake_httpx_post)

    send_res = client.post(f"/api/emails/send/{tx_id}")
    assert send_res.status_code == 200
    log = send_res.json()
    assert log["status"] == "SENT"
    assert "Brevo HTTPS API (443)" in log["smtp_response"]
    assert captured_requests[0]["url"] == "https://api.brevo.com/v3/smtp/email"
    assert len(captured_requests[0]["json"]["attachment"]) == 1

    # 2. Verify graceful Render SMTP blocked port error message when SMTP fails with Errno 101
    monkeypatch.setattr(email_service.settings, "BREVO_API_KEY", "")
    monkeypatch.setattr(email_service.settings, "RESEND_API_KEY", "")
    monkeypatch.setattr(email_service.settings, "SMTP_USER", "sender@gmail.com")
    monkeypatch.setattr(email_service.settings, "SMTP_PASS", "app-password")

    def raise_errno_101(*_args, **_kwargs):
        raise OSError(101, "Network is unreachable")

    monkeypatch.setattr(email_service, "_IPv4SMTP", raise_errno_101)
    monkeypatch.setattr(email_service, "_IPv4SMTP_SSL", raise_errno_101)

    fail_res = client.post(f"/api/emails/send/{tx_id}")
    assert fail_res.status_code == 200
    fail_log = fail_res.json()
    assert fail_log["status"] == "FAILED"
    assert "BREVO_API_KEY or RESEND_API_KEY" in fail_log["smtp_response"]


def test_health_reports_brevo_provider_and_pdf_auto_regenerates(client: TestClient, monkeypatch):
    from app import main as app_main

    monkeypatch.setattr(app_main.settings, "BREVO_API_KEY", "xkeysib-health-check")
    health = client.get("/api/health").json()
    assert health["brevo_configured"] is True
    assert health["email_provider"] == "brevo"

    tx = client.post(
        "/api/transactions",
        json={
            "type": "INCOME",
            "status": "SUCCESS",
            "vendor_or_customer_name": "Ephemeral Disk Buyer",
            "currency": "INR",
            "invoice_number": "INV-EPHEM-01",
            "category": "Retail",
            "department": "Online",
            "items": [{"name": "Item A", "qty": 1, "unit_price": 120.0}],
            "tax": 0.0,
            "discount": 0.0,
            "auto_send_email": False,
        },
    ).json()

    pdf_file = Path(tx["pdf_path"])
    assert pdf_file.exists()
    pdf_file.unlink()
    assert not pdf_file.exists()

    # Analytics / reconciliation stays fast and does not emit false MISSING_PDF alerts after ephemeral disk clears
    ov = client.get("/api/analytics/overview").json()
    missing_alerts = [a for a in ov["reconciliation_alerts"] if a["alert_type"] == "MISSING_PDF"]
    assert missing_alerts == []

    # Downloading PDF on demand regenerates the file cleanly
    regen_res = client.get(f"/api/transactions/{tx['id']}/pdf")
    assert regen_res.status_code == 200
    assert regen_res.content.startswith(b"%PDF-")
    assert pdf_file.exists()


def test_saved_designs_and_prompt_designer_in_create_receipt(client: TestClient, monkeypatch):
    class FakeSchoolInteractions:
        def create(self, model, **_kwargs):
            return SimpleNamespace(
                output_text='{"layout_type":"classic_ledger","header_style":"banner_solid","table_style":"bordered_grid","font_style":"classic_serif","primary_color":"#B91C1C","secondary_color":"#15803D","accent_color":"#22C55E","surface_color":"#FFFFFF","border_color":"#BBF7D0","show_logo":true,"show_tax_breakdown":true,"show_discount_row":true,"show_department_badge":true,"show_payment_stamp":true,"show_notes_footer":true,"footer_note":"School Fee Verified","category_badge_label":"SCHOOL FEE RECEIPT","rationale":"Red and green school theme"}'
            )

    monkeypatch.setattr(
        gemini_service,
        "_get_client",
        lambda: SimpleNamespace(interactions=FakeSchoolInteractions()),
    )

    rec_res = client.post(
        "/api/designs/recommend",
        json={
            "category": "Education",
            "prompt": "red and green colour receipt for school books, annual fee, and bus fee receipts",
            "brand_name": "Samrat Public School",
        },
    )
    assert rec_res.status_code == 200
    theme_data = rec_res.json()
    assert theme_data["primary_color"] == "#B91C1C"
    assert theme_data["secondary_color"] == "#15803D"
    assert theme_data["table_style"] == "bordered_grid"
    assert theme_data["font_style"] == "classic_serif"

    save_res = client.post(
        "/api/designs/saved",
        json={
            "vendor_id": "vendor-school-1",
            "name": "School Red & Green",
            "prompt": "red and green colour receipt for school books",
            "theme_config": theme_data,
            "is_default": True,
        },
    )
    assert save_res.status_code == 201
    saved = save_res.json()

    list_res = client.get("/api/designs/saved?vendor_id=vendor-school-1")
    assert list_res.status_code == 200
    assert len(list_res.json()) == 1

    # Use saved_design_id when creating receipt
    tx_res = client.post(
        "/api/transactions",
        json={
            "owner_uid": "vendor-school-1",
            "type": "INCOME",
            "status": "SUCCESS",
            "vendor_or_customer_name": "Aarav Kumar",
            "vendor_shop_name": "Samrat Public School",
            "currency": "INR",
            "invoice_number": "SCH-001",
            "category": "Education",
            "department": "Academics",
            "items": [
                {"name": "School Books", "qty": 1, "unit_price": 1500.0},
                {"name": "Annual Fee", "qty": 1, "unit_price": 8000.0},
                {"name": "Bus Fee", "qty": 1, "unit_price": 2500.0},
            ],
            "tax": 0.0,
            "discount": 0.0,
            "auto_send_email": False,
            "saved_design_id": saved["id"],
        },
    )
    assert tx_res.status_code == 201
    created_tx = tx_res.json()

    attached_design = client.get(f"/api/designs/transaction/{created_tx['id']}").json()
    assert attached_design["theme"]["primary_color"] == "#B91C1C"
    assert attached_design["theme"]["category_badge_label"] == "SCHOOL FEE RECEIPT"

    del_res = client.delete(f"/api/designs/saved/{saved['id']}")
    assert del_res.status_code == 200
    assert client.get("/api/designs/saved?vendor_id=vendor-school-1").json() == []


def test_new_user_starts_with_zero_data_isolation(client: TestClient):
    # Populate data for an existing user first
    client.post(
        "/api/transactions",
        json={
            "owner_uid": "existing-uid-1",
            "type": "INCOME",
            "status": "SUCCESS",
            "vendor_or_customer_name": "Existing Client",
            "currency": "INR",
            "invoice_number": "EXIST-001",
            "category": "Retail",
            "department": "Sales",
            "items": [{"name": "Legacy Item", "qty": 1, "unit_price": 5000.0}],
            "tax": 0.0,
            "discount": 0.0,
            "auto_send_email": False,
        },
    )

    # Register a brand new Firebase user
    sync_res = client.post(
        "/api/auth/sync",
        json={
            "firebase_uid": "fresh-new-user-999",
            "email": "freshuser@example.com",
            "display_name": "Fresh Store",
        },
    )
    assert sync_res.status_code == 200

    # Verify new user gets their own clean VendorProfile & zero transactions, analytics, emails, and saved designs
    prof = client.get("/api/vendors/profile?owner_uid=fresh-new-user-999").json()
    assert prof["owner_uid"] == "fresh-new-user-999"
    assert prof["shop_name"] == "Fresh Store"
    assert prof["upi_id"] is None
    assert prof["logo_data"] is None

    txs = client.get("/api/transactions?owner_uid=fresh-new-user-999").json()
    assert txs == []

    ov = client.get("/api/analytics/overview?owner_uid=fresh-new-user-999").json()
    assert ov["total_revenue"] == 0.0
    assert ov["total_expenses"] == 0.0
    assert ov["net_cash"] == 0.0
    assert ov["pending_unpaid_count"] == 0
    assert ov["reconciliation_alerts"] == []

    logs = client.get("/api/emails/logs?owner_uid=fresh-new-user-999").json()
    assert logs == []

    saved_designs = client.get("/api/designs/saved?vendor_id=fresh-new-user-999").json()
    assert saved_designs == []


def test_vendor_product_barcode_catalog(client: TestClient):
    missing = client.get("/api/vendors/products/lookup?owner_uid=barcode-vendor&barcode=8901234567890")
    assert missing.status_code == 404

    created = client.post(
        "/api/vendors/products",
        json={
            "owner_uid": "barcode-vendor",
            "barcode": "8901234567890",
            "name": "Wireless Barcode Scanner",
            "unit_price": 1499.50,
        },
    )
    assert created.status_code == 200
    assert created.json()["name"] == "Wireless Barcode Scanner"
    assert created.json()["unit_price"] == 1499.50

    found = client.get("/api/vendors/products/lookup?owner_uid=barcode-vendor&barcode=8901234567890")
    assert found.status_code == 200
    assert found.json()["name"] == "Wireless Barcode Scanner"

    listed = client.get("/api/vendors/products?owner_uid=barcode-vendor")
    assert listed.status_code == 200
    assert len(listed.json()) == 1


def test_vendor_products_bulk_csv_excel_import_and_price_edit(client: TestClient):
    import io
    from openpyxl import Workbook

    tpl = client.get("/api/vendors/products/template.csv")
    assert tpl.status_code == 200
    assert "barcode,name,unit_price" in tpl.text

    # 1. Bulk CSV import
    csv_bytes = (
        "barcode,item_name,price\n"
        "8901111111111,LED Bulb 9W,₹120.00\n"
        "8902222222222,USB-C Cable,299.50\n"
    ).encode("utf-8")
    csv_res = client.post(
        "/api/vendors/products/import",
        data={"owner_uid": "bulk-vendor"},
        files={"file": ("catalog.csv", csv_bytes, "text/csv")},
    )
    assert csv_res.status_code == 200
    csv_data = csv_res.json()
    assert csv_data["created"] == 2
    assert csv_data["updated"] == 0
    assert csv_data["skipped"] == 0

    # 2. Bulk Excel (.xlsx) import updates existing barcode & inserts new item
    wb = Workbook()
    ws = wb.active
    ws.append(["SKU", "Product Name", "MRP"])
    ws.append(["8901111111111", "LED Bulb 9W (Pack)", 135.0])  # update existing
    ws.append(["8903333333333", "Bluetooth Mouse", 699.0])      # insert new
    xlsx_buf = io.BytesIO()
    wb.save(xlsx_buf)

    xlsx_res = client.post(
        "/api/vendors/products/import",
        data={"owner_uid": "bulk-vendor"},
        files={
            "file": (
                "catalog.xlsx",
                xlsx_buf.getvalue(),
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
    )
    assert xlsx_res.status_code == 200
    xlsx_data = xlsx_res.json()
    assert xlsx_data["created"] == 1
    assert xlsx_data["updated"] == 1

    # 3. Inline catalog price edit
    items = client.get("/api/vendors/products?owner_uid=bulk-vendor").json()
    assert len(items) == 3
    mouse = next(p for p in items if p["barcode"] == "8903333333333")
    edit_res = client.put(
        f"/api/vendors/products/{mouse['id']}",
        json={"unit_price": 749.0},
    )
    assert edit_res.status_code == 200
    assert edit_res.json()["unit_price"] == 749.0

    # Lookup reflects new edited price
    looked = client.get(
        "/api/vendors/products/lookup?owner_uid=bulk-vendor&barcode=8903333333333"
    ).json()
    assert looked["unit_price"] == 749.0

    # Delete item
    del_res = client.delete(f"/api/vendors/products/{mouse['id']}")
    assert del_res.status_code == 200
    assert len(client.get("/api/vendors/products?owner_uid=bulk-vendor").json()) == 2
