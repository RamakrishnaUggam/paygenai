from __future__ import annotations

import html
import io
import re
from datetime import datetime, timezone
from html.parser import HTMLParser
from typing import Any, Optional

import numpy as np
import pdfplumber
import pymupdf
from PIL import Image
from pydantic import BaseModel
from rapidocr_onnxruntime import RapidOCR

_OCR_ENGINE: Optional[RapidOCR] = None


class LocalOcrError(RuntimeError):
    """Raised when local OCR or PDF text extraction fails."""


class ParsedLineItem(BaseModel):
    name: str
    qty: float = 1.0
    unit_price: float = 0.0
    line_total: Optional[float] = None


class ParsedReceiptData(BaseModel):
    vendor_name: str
    vendor_gstin: Optional[str] = None
    currency: str = "INR"
    invoice_number: str
    date: str
    category: str
    items: list[ParsedLineItem]
    subtotal: float = 0.0
    tax: float = 0.0
    discount: float = 0.0
    total: float = 0.0
    raw_text: str = ""


class _HTMLTableExtractor(HTMLParser):
    """Lightweight stdlib HTML table parser for LlamaParse Markdown HTML tables."""

    def __init__(self) -> None:
        super().__init__()
        self.tables: list[list[tuple[bool, list[str]]]] = []
        self._in_table = False
        self._in_thead = False
        self._in_row = False
        self._in_cell = False
        self._current_table: list[tuple[bool, list[str]]] = []
        self._current_row: list[str] = []
        self._current_row_is_header = False
        self._current_cell_parts: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, Optional[str]]]) -> None:
        t = tag.lower()
        if t == "table":
            self._in_table = True
            self._current_table = []
        elif self._in_table and t == "thead":
            self._in_thead = True
        elif self._in_table and t == "tr":
            self._in_row = True
            self._current_row = []
            self._current_row_is_header = self._in_thead
        elif self._in_row and t in ("td", "th"):
            self._in_cell = True
            self._current_cell_parts = []
            if t == "th":
                self._current_row_is_header = True

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if t in ("td", "th") and self._in_cell:
            cell_text = html.unescape("".join(self._current_cell_parts))
            cell_text = re.sub(r"\s+", " ", cell_text).strip()
            self._current_row.append(cell_text)
            self._in_cell = False
            self._current_cell_parts = []
        elif t == "tr" and self._in_row:
            if any(c for c in self._current_row):
                self._current_table.append((self._current_row_is_header, self._current_row))
            self._in_row = False
            self._current_row = []
        elif t == "thead":
            self._in_thead = False
        elif t == "table" and self._in_table:
            if self._current_table:
                self.tables.append(self._current_table)
            self._in_table = False
            self._current_table = []

    def handle_data(self, data: str) -> None:
        if self._in_cell:
            self._current_cell_parts.append(data)


def _get_ocr_engine() -> RapidOCR:
    global _OCR_ENGINE
    if _OCR_ENGINE is None:
        _OCR_ENGINE = RapidOCR()
    return _OCR_ENGINE


def _reconstruct_lines_from_ocr(ocr_result: Any) -> list[str]:
    """
    Group RapidOCR bounding boxes that share roughly the same vertical band
    and sort left-to-right so tabular receipt rows stay intact on one line.
    """
    if not ocr_result:
        return []

    entries: list[tuple[float, float, float, str]] = []
    heights: list[float] = []
    for item in ocr_result:
        if not item or len(item) < 2:
            continue
        box, text = item[0], str(item[1]).strip()
        if not text:
            continue
        xs = [pt[0] for pt in box]
        ys = [pt[1] for pt in box]
        x_left = min(xs)
        y_center = (min(ys) + max(ys)) / 2.0
        height = max(8.0, max(ys) - min(ys))
        heights.append(height)
        entries.append((y_center, x_left, height, text))

    if not entries:
        return []

    heights.sort()
    median_h = heights[len(heights) // 2]
    row_threshold = max(10.0, median_h * 0.65)

    entries.sort(key=lambda e: (e[0], e[1]))
    rows: list[list[tuple[float, float, str]]] = []
    current_row: list[tuple[float, float, str]] = []
    current_y: Optional[float] = None

    for y_c, x_l, _h, txt in entries:
        if current_y is None or abs(y_c - current_y) <= row_threshold:
            current_row.append((x_l, y_c, txt))
            if current_y is None:
                current_y = y_c
            else:
                current_y = sum(r[1] for r in current_row) / len(current_row)
        else:
            rows.append(current_row)
            current_row = [(x_l, y_c, txt)]
            current_y = y_c

    if current_row:
        rows.append(current_row)

    lines: list[str] = []
    for row in rows:
        row.sort(key=lambda r: r[0])
        lines.append("  ".join(r[2] for r in row))
    return lines


def _ocr_pil_image(img: Image.Image) -> str:
    ocr = _get_ocr_engine()
    rgb_img = img.convert("RGB")
    arr = np.array(rgb_img)
    result, _ = ocr(arr)
    lines = _reconstruct_lines_from_ocr(result)
    return "\n".join(lines).strip()


def extract_text_locally(file_bytes: bytes, mime_type: str, filename: str) -> tuple[str, str]:
    """
    100% local extraction:
    - Images (PNG, JPG, JPEG, WEBP): RapidOCR directly on image.
    - PDFs: native text via pdfplumber; if scanned (no selectable text),
      render pages via PyMuPDF and run RapidOCR.
    Returns (raw_text, engine_label).
    """
    if mime_type == "application/pdf":
        native_pages: list[str] = []
        try:
            with pdfplumber.open(io.BytesIO(file_bytes)) as pdf:
                for page in pdf.pages:
                    txt = page.extract_text() or ""
                    if txt.strip():
                        native_pages.append(txt.strip())
        except Exception:
            native_pages = []

        combined_native = "\n".join(native_pages).strip()
        if len(combined_native) >= 20:
            return combined_native, "local-pdfplumber"

        try:
            doc = pymupdf.open(stream=file_bytes, filetype="pdf")
            ocr_pages: list[str] = []
            matrix = pymupdf.Matrix(2.0, 2.0)
            for page in doc:
                pix = page.get_pixmap(matrix=matrix, alpha=False)
                img = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)
                page_txt = _ocr_pil_image(img)
                if page_txt:
                    ocr_pages.append(page_txt)
            doc.close()
        except Exception as exc:
            raise LocalOcrError(f"Failed to process scanned PDF '{filename}': {exc}") from exc

        combined_ocr = "\n".join(ocr_pages).strip()
        if not combined_ocr:
            raise LocalOcrError(f"No readable text found in PDF '{filename}'.")
        return combined_ocr, "local-pymupdf-rapidocr"

    if mime_type in {"image/png", "image/jpeg", "image/jpg", "image/webp"}:
        try:
            img = Image.open(io.BytesIO(file_bytes))
            text = _ocr_pil_image(img)
        except Exception as exc:
            raise LocalOcrError(f"Failed to run RapidOCR on image '{filename}': {exc}") from exc

        if not text:
            raise LocalOcrError(f"No text detected in image '{filename}'.")
        return text, "local-rapidocr"

    raise LocalOcrError(f"Unsupported file type '{mime_type}' for '{filename}'.")


def _parse_amount(raw: str) -> Optional[float]:
    cleaned = raw.strip()
    cleaned = re.sub(r"[^\d.,-]", "", cleaned)
    if not cleaned or cleaned in ("-", ".", ","):
        return None
    if "," in cleaned and "." in cleaned:
        cleaned = cleaned.replace(",", "")
    elif "," in cleaned:
        parts = cleaned.split(",")
        if len(parts[-1]) == 2:
            cleaned = "".join(parts[:-1]) + "." + parts[-1]
        else:
            cleaned = cleaned.replace(",", "")
    try:
        val = float(cleaned)
        return round(val, 2) if val >= 0 else None
    except ValueError:
        return None


def _extract_numbers_in_cell(cell: str) -> list[float]:
    matches = re.findall(r"[₹$€£]?\s*\d[\d,]*(?:\.\d{1,2})?", cell)
    vals: list[float] = []
    for m in matches:
        v = _parse_amount(m)
        if v is not None:
            vals.append(v)
    return vals


def _detect_currency(text: str) -> str:
    upper = text.upper()
    if (
        "₹" in text
        or re.search(r"\bINR\b", upper)
        or re.search(r"\bRS\.?(?:\s|\d|$)", upper)
        or re.search(r"\b(RUPEES|CGST|SGST|GSTIN)\b", upper)
    ):
        return "INR"
    if re.search(r"\bEUR\b", upper) or "€" in text:
        return "EUR"
    if re.search(r"\bGBP\b", upper) or "£" in text:
        return "GBP"
    if re.search(r"\bAED\b", upper):
        return "AED"
    if re.search(r"\bSGD\b", upper) or "S$" in text:
        return "SGD"
    if re.search(r"\bJPY\b", upper) or "¥" in text:
        return "JPY"
    if re.search(r"\bUSD\b", upper) or "$" in text:
        return "USD"
    return "INR"


def _detect_category(text: str) -> str:
    lower = text.lower()
    mapping = [
        ("Rent", ("rent", "lease", "landlord", "tenancy")),
        ("Utilities", ("electric", "water bill", "internet", "broadband", "telecom", "aws", "azure", "cloud", "power", "gas")),
        ("Software", ("saas", "subscription", "license", "software", "hosting", "domain")),
        ("Travel", ("flight", "airline", "uber", "ola", "cab", "hotel", "rail", "fuel", "petrol", "diesel", "repair", "brake")),
        ("Meals", ("restaurant", "cafe", "coffee", "food", "lunch", "dinner", "bakery", "meal", "dosa", "idli", "biryani", "bistro", "kitchen", "dine in")),
        ("Office Supplies", ("stationery", "paper", "printer", "ink", "toner", "office supplies")),
        ("Assets", ("laptop", "monitor", "hardware", "furniture", "desk", "chair", "equipment")),
        ("Medical", ("pharmacy", "clinic", "hospital", "medical", "diagnostic", "lab")),
        ("Retail", ("hypermarket", "supermarket", "mart", "store", "soap", "tide")),
    ]
    for cat, keywords in mapping:
        if any(kw in lower for kw in keywords):
            return cat
    return "Vendors"


def _extract_date(text: str) -> str:
    # ISO YYYY-MM-DD or YYYY/MM/DD
    m = re.search(r"\b(20\d{2})[-/](0?[1-9]|1[0-2])[-/](0?[1-9]|[12]\d|3[01])\b", text)
    if m:
        return f"{int(m.group(1)):04d}-{int(m.group(2)):02d}-{int(m.group(3)):02d}"

    # DD/MM/YYYY or DD-MM-YYYY
    m = re.search(r"\b(0?[1-9]|[12]\d|3[01])[-/](0?[1-9]|1[0-2])[-/](20\d{2})\b", text)
    if m:
        return f"{int(m.group(3)):04d}-{int(m.group(2)):02d}-{int(m.group(1)):02d}"

    # DD/MM/YY or DD-MM-YY (2-digit year common on POS thermal receipts)
    m = re.search(r"\b(0?[1-9]|[12]\d|3[01])[-/](0?[1-9]|1[0-2])[-/](\d{2})\b", text)
    if m:
        return f"20{int(m.group(3)):02d}-{int(m.group(2)):02d}-{int(m.group(1)):02d}"

    # Textual month formats e.g. 21 May 2025 / Dec 08, 2026
    for fmt_pattern, fmt in (
        (r"\b(\d{1,2}\s+[A-Za-z]{3,9}\s+20\d{2})\b", "%d %b %Y"),
        (r"\b([A-Za-z]{3,9}\s+\d{1,2},?\s+20\d{2})\b", "%b %d %Y"),
    ):
        m = re.search(fmt_pattern, text)
        if m:
            raw_dt = m.group(1).replace(",", "")
            for try_fmt in (fmt, fmt.replace("%b", "%B")):
                try:
                    return datetime.strptime(raw_dt, try_fmt).strftime("%Y-%m-%d")
                except ValueError:
                    continue

    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def _extract_invoice_number(text: str) -> str:
    patterns = [
        r"(?:tax\s+)?invoice\s*(?:no\.?|number|#|id)?\s*[:#\-]?\s*([A-Z0-9][A-Z0-9/_-]{1,24})",
        r"bill\s*(?:no\.?|number|#)\s*[:#\-]?\s*([A-Z0-9][A-Z0-9/_-]{1,24})",
        r"receipt\s*(?:no\.?|number|#)\s*[:#\-]?\s*([A-Z0-9][A-Z0-9/_-]{1,24})",
        r"\b(INV[-_/][0-9A-Z-]{2,24})\b",
        r"\b([A-Z]{1,4}-\d{3,10})\b",
    ]
    for pat in patterns:
        for m in re.finditer(pat, text, re.IGNORECASE):
            candidate = m.group(1).strip(" .:-")
            if candidate.lower() not in {"date", "number", "no", "invoice", "bill", "receipt"} and any(
                ch.isdigit() for ch in candidate
            ):
                return candidate
    return f"INV-{datetime.now(timezone.utc).strftime('%Y%m%d%H%M')}"


def _extract_gstin(text: str) -> Optional[str]:
    upper = text.upper()
    m = re.search(r"\b([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z])\b", upper)
    if m:
        return m.group(1)
    m2 = re.search(r"GSTIN\s*[:#\-]?\s*([A-Z0-9]{15})\b", upper)
    return m2.group(1) if m2 else None


def _extract_vendor_name(lines: list[str]) -> str:
    full_text = "\n".join(lines)
    m = re.search(
        r"(?:vendor|merchant|shop\s*name|sold\s*by|billed\s*by|store)\s*[:\-]\s*(.+)",
        full_text,
        re.IGNORECASE,
    )
    if m:
        cand = m.group(1).strip().split("  ")[0]
        if len(cand) >= 2:
            return cand[:120]

    # Check "FROM" followed by vendor name on next line (common on invoice templates)
    for idx, line in enumerate(lines[:12]):
        if line.strip().lower() == "from" and idx + 1 < len(lines):
            nxt = lines[idx + 1].strip()
            if len(nxt) >= 3:
                return nxt[:120]

    skip_re = re.compile(
        r"^(tax\s*invoice|invoice|receipt|bill|original|duplicate|cash\s*memo|page\s+\d+|date|gstin|tel|phone|email|www\.|http|logo\s*:|powered\s+by|from$|bill\s*to$|ship\s*to$)",
        re.IGNORECASE,
    )
    for line in lines[:10]:
        clean = re.sub(r"\s{2,}", " ", line).strip(" |:-")
        if len(clean) < 3:
            continue
        if skip_re.search(clean):
            continue
        if re.fullmatch(r"[\d\s/.-]+", clean):
            continue
        return clean[:120]
    return "OCR Vendor"


def _is_summary_or_meta_line(line: str) -> bool:
    return bool(
        re.search(
            r"\b(subtotal|sub\s*total|sup\s*total|taxable|cgst|sgst|igst|ugst|vat|gst|tax\b|discount|grand\s*total|total\s*amount|net\s*payable|amount\s*due|balance|total\b|gross\b|round\s*off|invoice|bill\s*no|receipt|date|gstin|phone|tel|email|thank|description\s+qty|item\s+qty|unit\s*price|qty\s+price|hsn\s*:|cess\b|received\b|point\b|saved\b)\b",
            line,
            re.IGNORECASE,
        )
    )


def _strip_html_blocks_to_lines(raw_text: str) -> list[str]:
    """Strip HTML tags and normalize Markdown into clean sequential lines (tables flattened)."""
    no_tables = re.sub(r"<table\b.*?</table>", "\n", raw_text, flags=re.IGNORECASE | re.DOTALL)
    # Also handle tables cleanly into lines for metadata extraction
    text_with_spaces = html.unescape(re.sub(r"<[^>]+>", " ", raw_text))
    lines: list[str] = []
    for source in (no_tables, text_with_spaces):
        for raw_ln in source.splitlines():
            ln = raw_ln.strip()
            if not ln:
                continue
            if re.fullmatch(r"[\s|:\-]+", ln):
                continue
            ln = re.sub(r"^#{1,6}\s+", "", ln)
            ln = ln.replace("**", "").replace("__", "").replace("`", "")
            ln = re.sub(r"\s{2,}", "  ", ln).strip()
            if ln and ln not in lines:
                lines.append(ln)
    return lines


def _extract_tables(raw_text: str) -> list[list[tuple[bool, list[str]]]]:
    parser = _HTMLTableExtractor()
    parser.feed(raw_text)
    parser.close()
    return parser.tables


def _parse_html_tables(
    tables: list[list[tuple[bool, list[str]]]],
) -> tuple[
    list[ParsedLineItem],
    Optional[float],
    float,
    float,
    Optional[float],
    float,
    bool,
    list[str],
]:
    """
    Parse structured HTML tables emitted by LlamaParse.
    Returns (items, subtotal, tax, discount, total, gst_summary_tax, has_gst_summary, kv_lines).
    """
    items: list[ParsedLineItem] = []
    subtotal_val: Optional[float] = None
    tax_val = 0.0
    cgst_sgst_sum = 0.0
    has_split_gst = False
    discount_val = 0.0
    total_val: Optional[float] = None
    gst_summary_tax = 0.0
    has_gst_summary = False
    kv_lines: list[str] = []

    for table in tables:
        if not table:
            continue

        header_row = next((row for is_hdr, row in table if is_hdr), None)
        if header_row is None and len(table) > 1:
            first_cells_lower = [c.lower() for c in table[0][1]]
            if any(
                k in cell
                for cell in first_cells_lower
                for k in ("item", "description", "qty", "rate", "price", "amount", "gst")
            ):
                header_row = table[0][1]

        header_joined = " ".join(c.lower() for c in (header_row or []))

        # 1. Skip GST Summary breakdown table (taxable / cgst / sgst / igst columns)
        if header_row and "taxable" in header_joined and ("cgst" in header_joined or "gst" in header_joined):
            has_gst_summary = True
            gst_idx = next(
                (i for i, c in enumerate(header_row) if c.strip().lower() in ("gst", "tax")),
                None,
            )
            for _is_hdr, row in table:
                if row and row[0].strip().lower().startswith("total") and gst_idx is not None and gst_idx < len(row):
                    nums = _extract_numbers_in_cell(row[gst_idx])
                    if nums:
                        gst_summary_tax = nums[-1]
            continue

        # 2. Detect Line Items table
        is_item_table = False
        col_item: Optional[int] = None
        col_qty: Optional[int] = None
        col_rate: Optional[int] = None
        col_amount: Optional[int] = None

        if header_row:
            for idx, col in enumerate(header_row):
                cl = col.strip().lower()
                if col_item is None and any(k in cl for k in ("item", "description", "particular", "product", "service")):
                    col_item = idx
                elif col_qty is None and any(k in cl for k in ("qty", "quantity", "qnty")):
                    col_qty = idx
                elif "mrp" in cl:
                    continue
                elif "price" in cl and "amount" in cl:
                    # Merged column e.g. "Price Amount" in test bill 3
                    col_rate = idx
                    col_amount = idx
                elif col_rate is None and any(k in cl for k in ("unit price", "rate", "price")):
                    col_rate = idx
                elif col_amount is None and any(k in cl for k in ("amount", "total", "value")):
                    col_amount = idx

            if col_item is not None and (col_amount is not None or col_rate is not None):
                is_item_table = True

        # Headerless item table check e.g. "2 x | Masala Dosa | ₹538.00"
        is_headerless_qty_first = False
        if not is_item_table and header_row is None:
            qty_first_hits = sum(
                1
                for _is_hdr, r in table
                if len(r) >= 3 and re.fullmatch(r"\d+(?:\.\d+)?\s*[x×]?", r[0].strip(), re.IGNORECASE)
            )
            if qty_first_hits >= 1:
                is_item_table = True
                is_headerless_qty_first = True

        if is_item_table:
            for is_hdr, row in table:
                if is_hdr or row == header_row:
                    continue
                row_joined = " ".join(row).lower()
                if re.search(r"\b(total\s*qty|total\s*amount|no\s*of\s*item|sub\s*total|subtotal|grand\s*total)\b", row_joined):
                    continue
                if re.match(r"^\s*hsn\s*:", row_joined):
                    continue

                if is_headerless_qty_first and len(row) >= 3:
                    qty_nums = _extract_numbers_in_cell(row[0])
                    qty = qty_nums[0] if qty_nums and qty_nums[0] > 0 else 1.0
                    name = row[1].strip()
                    amt_nums = _extract_numbers_in_cell(row[-1])
                    if name and amt_nums:
                        line_tot = amt_nums[-1]
                        unit = round(line_tot / qty, 2)
                        items.append(ParsedLineItem(name=name, qty=qty, unit_price=unit, line_total=line_tot))
                    continue

                name = row[col_item].strip() if (col_item is not None and col_item < len(row)) else ""
                # Strip leading numbering like "1.Ghee Rice" -> "Ghee Rice"
                name = re.sub(r"^\d+\.\s*", "", name).strip()

                qty = 1.0
                if col_qty is not None and col_qty < len(row):
                    q_nums = _extract_numbers_in_cell(row[col_qty])
                    if q_nums and q_nums[0] > 0:
                        qty = q_nums[0]

                unit_price: Optional[float] = None
                line_total: Optional[float] = None

                if col_rate is not None and col_rate == col_amount and col_rate < len(row):
                    nums = _extract_numbers_in_cell(row[col_rate])
                    if len(nums) >= 2:
                        unit_price = nums[0]
                        line_total = nums[-1]
                    elif len(nums) == 1:
                        line_total = nums[0]
                        unit_price = round(line_total / qty, 2)
                else:
                    if col_rate is not None and col_rate < len(row):
                        r_nums = _extract_numbers_in_cell(row[col_rate])
                        if r_nums:
                            unit_price = r_nums[-1]
                    if col_amount is not None and col_amount < len(row):
                        a_nums = _extract_numbers_in_cell(row[col_amount])
                        if a_nums:
                            line_total = a_nums[-1]

                # Handle continuation description rows (e.g. "Chat" under "Kalmi Vada Dahl")
                if name and unit_price is None and line_total is None:
                    if (
                        items
                        and not re.fullmatch(r"[\d.,\s]+", name)
                        and not re.search(r"\b(hsn|gst|total|qty)\b", name, re.IGNORECASE)
                    ):
                        items[-1].name = f"{items[-1].name} {name}".strip()
                    continue

                if not name:
                    continue

                if unit_price is None and line_total is not None:
                    unit_price = round(line_total / qty, 2)
                if line_total is None and unit_price is not None:
                    line_total = round(qty * unit_price, 2)

                if unit_price is not None:
                    items.append(
                        ParsedLineItem(
                            name=name,
                            qty=qty,
                            unit_price=unit_price,
                            line_total=line_total,
                        )
                    )
            continue

        # 3. Metadata / Summary Totals Table
        for _is_hdr, row in table:
            if len(row) >= 2:
                # Emit clean key: value lines for invoice/date extraction
                for i in range(0, len(row) - 1, 2):
                    k, v = row[i].strip(), row[i + 1].strip()
                    if k and v:
                        kv_lines.append(f"{k}: {v}")

            # Check each cell and adjacent pair for Subtotal, Tax, Discount, Total
            for idx, cell in enumerate(row):
                cl = cell.lower()
                # Also look at value in the same cell or next cell
                same_nums = _extract_numbers_in_cell(cell)
                next_nums = _extract_numbers_in_cell(row[idx + 1]) if idx + 1 < len(row) else []

                if re.search(r"\b(sub\s*total|subtotal|sup\s*total|taxable\s*value)\b", cl):
                    val = same_nums[-1] if (":" in cell and same_nums) else (next_nums[-1] if next_nums else (same_nums[-1] if same_nums else None))
                    if val is not None:
                        subtotal_val = val
                elif re.search(r"\b(cgst|sgst|ugst)\b", cl):
                    val = next_nums[-1] if next_nums else (same_nums[-1] if ("%" not in cell.split(":")[-1] and same_nums) else None)
                    if val is not None:
                        cgst_sgst_sum += val
                        has_split_gst = True
                elif re.search(r"\b(igst|vat|sales\s*tax|gst|tax)\b", cl) and "gstin" not in cl and "no of" not in cl:
                    val = next_nums[-1] if next_nums else (same_nums[-1] if same_nums else None)
                    if val is not None:
                        tax_val = val
                elif re.search(r"\b(discount|promo|rebate|savings)\b", cl):
                    val = next_nums[-1] if next_nums else (same_nums[-1] if same_nums else None)
                    if val is not None:
                        discount_val = val
                elif re.search(r"\b(grand\s*total|total\s*amount|net\s*payable|amount\s*due|balance\s*due)\b", cl):
                    val = same_nums[-1] if same_nums else (next_nums[-1] if next_nums else None)
                    if val is not None:
                        total_val = val
                elif re.fullmatch(r"total\s*:?", cl) or re.fullmatch(r"gross\s*:?", cl):
                    val = next_nums[-1] if next_nums else (same_nums[-1] if same_nums else None)
                    if val is not None and total_val is None:
                        total_val = val

    if has_split_gst and tax_val == 0.0:
        tax_val = round(cgst_sgst_sum, 2)

    return items, subtotal_val, tax_val, discount_val, total_val, gst_summary_tax, has_gst_summary, kv_lines


def _normalize_lines_for_parsing(raw_text: str) -> list[str]:
    """Normalize plain text and Markdown (headings, bold, pipe tables) into clean lines."""
    normalized: list[str] = []
    for raw_ln in raw_text.splitlines():
        ln = raw_ln.strip()
        if not ln:
            continue
        if re.fullmatch(r"[\s|:\-]+", ln):
            continue
        ln = re.sub(r"^#{1,6}\s+", "", ln)
        ln = ln.replace("**", "").replace("__", "").replace("`", "")
        if "|" in ln:
            cells = [cell.strip() for cell in ln.strip("|").split("|")]
            ln = "  ".join(c for c in cells if c)
        if ln.strip():
            normalized.append(ln.strip())
    return normalized


def parse_receipt_text(raw_text: str, filename: str = "bill") -> ParsedReceiptData:
    """
    Parse raw text, Markdown, or LlamaParse HTML+Markdown tables into structured receipt fields.
    """
    has_html_tables = "<table" in raw_text.lower()
    tables = _extract_tables(raw_text) if has_html_tables else []

    (
        table_items,
        t_subtotal,
        t_tax,
        t_discount,
        t_total,
        gst_summary_tax,
        has_gst_summary,
        kv_lines,
    ) = _parse_html_tables(tables)

    if has_html_tables:
        plain_lines = _strip_html_blocks_to_lines(raw_text)
        # Put kv_lines alongside plain_lines for invoice/date extraction, keeping top lines first
        lines = plain_lines + [kv for kv in kv_lines if kv not in plain_lines]
    else:
        lines = _normalize_lines_for_parsing(raw_text)

    # Collapse "RECEIPT NO \n INV-2026-6016" style separated labels in clean_text
    clean_text = "\n".join(lines)
    clean_text_joined = re.sub(
        r"(receipt\s*no\.?|invoice\s*no\.?|bill\s*no\.?)\s*\n+\s*(?:customer[^\n]*\n+|payment\s*mode[^\n]*\n+)*([A-Z0-9-]*\d[A-Z0-9-]*)",
        r"\1: \2",
        clean_text,
        flags=re.IGNORECASE,
    )

    vendor_name = _extract_vendor_name(lines)
    vendor_gstin = _extract_gstin(clean_text)
    currency = _detect_currency(clean_text)
    invoice_number = _extract_invoice_number(clean_text_joined)
    date_str = _extract_date(clean_text)
    category = _detect_category(clean_text)

    subtotal_val = t_subtotal
    tax_val = t_tax
    discount_val = t_discount
    total_val = t_total

    # Also scan non-table text lines for totals/tax/discount if missing
    cgst_sgst_sum = 0.0
    has_split_gst = False
    amount_tail = r"([₹$€£]?\s*\d[\d,]*(?:\.\d{1,2})?)\s*$"

    scan_lines = _strip_html_blocks_to_lines(re.sub(r"<table\b.*?</table>", "\n", raw_text, flags=re.IGNORECASE | re.DOTALL)) if has_html_tables else lines
    for line in scan_lines:
        m_amt = re.search(amount_tail, line)
        if not m_amt:
            continue
        amt = _parse_amount(m_amt.group(1))
        if amt is None:
            continue

        low = line.lower()
        if subtotal_val is None and re.search(r"\b(sub\s*total|subtotal|sup\s*total|taxable\s*value)\b", low):
            subtotal_val = amt
        elif tax_val == 0.0 and re.search(r"\b(cgst|sgst|ugst)\b", low):
            cgst_sgst_sum += amt
            has_split_gst = True
        elif tax_val == 0.0 and re.search(r"\b(igst|vat|sales\s*tax|gst|tax)\b", low) and "gstin" not in low:
            tax_val = amt
        elif discount_val == 0.0 and re.search(r"\b(discount|promo|rebate|savings|saved)\b", low):
            discount_val = amt
        elif re.search(r"\b(grand\s*total|total\s*amount|net\s*payable|amount\s*due|balance\s*due)\b", low):
            total_val = amt
        elif total_val is None and re.search(r"\btotal\b", low) and "qty" not in low:
            total_val = amt

    if has_split_gst and tax_val == 0.0:
        tax_val = round(cgst_sgst_sum, 2)

    # Fallback line-item extraction from plain text / Markdown if HTML tables didn't yield items
    items: list[ParsedLineItem] = list(table_items)
    if not items:
        pat_4col = re.compile(
            r"^(.+?)\s+(\d+(?:\.\d+)?)\s*(?:x|×|\*)?\s*[₹$€£]?\s*(\d[\d,]*(?:\.\d{1,2})?)\s*[= ]+\s*[₹$€£]?\s*(\d[\d,]*(?:\.\d{1,2})?)$",
            re.IGNORECASE,
        )
        pat_qty_first = re.compile(
            r"^(\d+(?:\.\d+)?)\s*(?:x|×)\s+(.+?)\s+[₹$€£]?\s*(\d[\d,]*(?:\.\d{1,2})?)$",
            re.IGNORECASE,
        )
        pat_2col = re.compile(
            r"^([A-Za-z][A-Za-z0-9\s&().,/_-]{2,60}?)\s{2,}[₹$€£]?\s*(\d[\d,]*(?:\.\d{1,2})?)$"
        )
        pat_2col_loose = re.compile(
            r"^([A-Za-z][A-Za-z0-9\s&().,/_-]{2,60}?)\s+[₹$€£]\s*(\d[\d,]*(?:\.\d{1,2})?)$"
        )

        for line in lines:
            if _is_summary_or_meta_line(line):
                continue

            m4 = pat_4col.match(line)
            if m4:
                name = re.sub(r"\s{2,}", " ", m4.group(1)).strip(" -|")
                qty = float(m4.group(2))
                unit = _parse_amount(m4.group(3))
                tot = _parse_amount(m4.group(4))
                if name and qty > 0 and unit is not None:
                    items.append(ParsedLineItem(name=name, qty=qty, unit_price=unit, line_total=tot))
                    continue

            mq = pat_qty_first.match(line)
            if mq:
                qty = float(mq.group(1))
                name = re.sub(r"\s{2,}", " ", mq.group(2)).strip(" -|")
                amt = _parse_amount(mq.group(3))
                if name and qty > 0 and amt is not None:
                    items.append(ParsedLineItem(name=name, qty=qty, unit_price=round(amt / qty, 2), line_total=amt))
                    continue

            m2 = pat_2col.match(line) or pat_2col_loose.match(line)
            if m2:
                name = re.sub(r"\s{2,}", " ", m2.group(1)).strip(" -|")
                amt = _parse_amount(m2.group(2))
                if name and amt is not None and amt > 0:
                    items.append(ParsedLineItem(name=name, qty=1.0, unit_price=amt, line_total=amt))

    computed_sub = round(sum(it.qty * it.unit_price for it in items), 2)
    effective_sub = subtotal_val if subtotal_val is not None else computed_sub

    # Reconcile tax-inclusive retail bills (e.g. MRP bills where items sum == printed total):
    # avoid adding GST Summary tax on top of already GST-inclusive item prices.
    if total_val is not None and items:
        if abs(computed_sub - discount_val - total_val) <= 0.50:
            if tax_val > 0 and abs(computed_sub + tax_val - discount_val - total_val) > 0.50:
                tax_val = 0.0
        elif tax_val == 0.0 and has_gst_summary and gst_summary_tax > 0:
            if abs(computed_sub + gst_summary_tax - discount_val - total_val) <= 0.50:
                tax_val = gst_summary_tax

    # Note: On retail MRP bills, "Saved 2.00" is MRP savings already reflected in Price (43 vs MRP 45),
    # not an extra discount to subtract from Total! Do not subtract discount if items_sum + tax == total_val.
    if total_val is not None and items and discount_val > 0:
        if abs(computed_sub + tax_val - total_val) <= 0.50 and abs(computed_sub + tax_val - discount_val - total_val) > 0.50:
            discount_val = 0.0

    if total_val is None:
        if effective_sub > 0:
            total_val = round(max(0.0, effective_sub + tax_val - discount_val), 2)
        else:
            total_val = 0.0

    if not items:
        fallback_price = (
            subtotal_val
            if subtotal_val is not None and subtotal_val > 0
            else max(0.0, round(total_val - tax_val + discount_val, 2))
        )
        items = [
            ParsedLineItem(
                name=f"Invoice {invoice_number} ({vendor_name})",
                qty=1.0,
                unit_price=fallback_price,
                line_total=fallback_price,
            )
        ]
        effective_sub = fallback_price

    return ParsedReceiptData(
        vendor_name=vendor_name,
        vendor_gstin=vendor_gstin,
        currency=currency,
        invoice_number=invoice_number,
        date=date_str,
        category=category,
        items=items,
        subtotal=round(effective_sub, 2),
        tax=round(tax_val, 2),
        discount=round(discount_val, 2),
        total=round(total_val, 2),
        raw_text=raw_text,
    )


def extract_and_parse_receipt_locally(
    file_bytes: bytes, mime_type: str, filename: str
) -> tuple[ParsedReceiptData, str]:
    raw_text, engine_label = extract_text_locally(
        file_bytes=file_bytes,
        mime_type=mime_type,
        filename=filename,
    )
    parsed = parse_receipt_text(raw_text, filename=filename)
    return parsed, engine_label
