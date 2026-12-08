from __future__ import annotations

import base64
import re
from google import genai

from app.config import settings
from app.schemas import GeminiOcrExtraction, ReceiptThemeConfig


class GeminiServiceError(RuntimeError):
    """Raised when Gemini API is misconfigured or fails to respond."""


class GeminiRateLimitError(GeminiServiceError):
    """Raised when all configured Gemini models hit API quota/rate limits (HTTP 429)."""


def _get_client() -> genai.Client:
    api_key = settings.GEMINI_API_KEY
    if not api_key or api_key == "your_gemini_api_key_here":
        raise GeminiServiceError(
            "GEMINI_API_KEY is not configured in backend/.env. "
            "Set a valid Google Gemini API key to run live AI OCR and layout recommendations."
        )
    return genai.Client(api_key=api_key)


def _candidate_models() -> list[str]:
    ordered = [
        settings.GEMINI_MODEL,
        "gemini-3.5-flash-lite",
        "gemini-3.1-flash-lite",
        "gemini-4-hydrogen",
        "gemini-4-argon",
    ]
    seen: set[str] = set()
    result: list[str] = []
    for m in ordered:
        if m and m not in seen:
            seen.add(m)
            result.append(m)
    return result


def _is_retryable_model_error(exc: Exception) -> bool:
    msg = str(exc).lower()
    return any(
        token in msg
        for token in (
            "429",
            "too_many_requests",
            "rate limit",
            "resource_exhausted",
            "quota",
            "503",
            "service_unavailable",
            "high demand",
            "overloaded",
            "502",
            "504",
        )
    )


_is_rate_limit_error = _is_retryable_model_error


def _format_rate_limit_message(models_tried: list[str], last_err: Exception) -> str:
    err_str = str(last_err)
    retry_match = re.search(r"retry in ([0-9hms.\s]+)", err_str, re.IGNORECASE)
    retry_hint = f" Please retry in {retry_match.group(1).strip()}." if retry_match else ""
    if "503" in err_str or "service_unavailable" in err_str.lower() or "high demand" in err_str.lower():
        return (
            f"Gemini models temporarily unavailable due to high demand ({', '.join(models_tried)}).{retry_hint} "
            "Please retry shortly or enter the bill in Create Receipt."
        )
    return (
        f"Free-tier Gemini quota exceeded across models ({', '.join(models_tried)}).{retry_hint} "
        "You can retry shortly, upgrade your Google AI Studio tier, or enter the bill in Create Receipt."
    )


def extract_receipt_with_gemini(
    file_bytes: bytes, mime_type: str, filename: str
) -> tuple[GeminiOcrExtraction, str]:
    """
    Send an uploaded bill/invoice image or PDF to the Google Gemini API
    with automatic fallback across models if 429 rate-limit is encountered.
    Returns (GeminiOcrExtraction, model_used).
    """
    client = _get_client()
    encoded_data = base64.b64encode(file_bytes).decode("utf-8")

    if mime_type == "application/pdf":
        media_block = {
            "type": "document",
            "data": encoded_data,
            "mime_type": "application/pdf",
        }
    elif mime_type in {"image/png", "image/jpeg", "image/jpg", "image/webp"}:
        normalized_mime = "image/jpeg" if mime_type == "image/jpg" else mime_type
        media_block = {
            "type": "image",
            "data": encoded_data,
            "mime_type": normalized_mime,
        }
    else:
        raise GeminiServiceError(
            f"Unsupported file type '{mime_type}' for '{filename}'. Upload PNG, JPG, WEBP, or PDF."
        )

    prompt = (
        "You are an enterprise financial OCR extraction engine for PayGen AI. "
        "Carefully inspect the attached invoice, bill, or receipt and extract every visible field accurately. "
        "Rules:\n"
        "1. Extract vendor_name, vendor_gstin (15-character GSTIN/Tax ID if printed, else null), currency (3-letter ISO code like INR, USD, EUR, GBP; default INR if ₹/Rs is shown), "
        "invoice_number (if missing, use 'INV-UNKNOWN'), date (YYYY-MM-DD), and category "
        "(choose best fit from: Rent, Utilities, Vendors, Assets, Software, Travel, Meals, Office Supplies, Professional Services).\n"
        "2. Extract every line item with exact name, numeric qty, and unit_price. If only a line total is printed and qty=1, set qty=1 and unit_price=line_total.\n"
        "3. Extract tax, discount, and printed total exactly as shown on the document (use 0.0 if not shown).\n"
        "Do not invent items that are not on the document."
    )

    models_tried: list[str] = []
    last_rate_err: Exception | None = None

    for model_name in _candidate_models():
        models_tried.append(model_name)
        try:
            interaction = client.interactions.create(
                model=model_name,
                input=[
                    media_block,
                    {"type": "text", "text": prompt},
                ],
                response_format={
                    "type": "text",
                    "mime_type": "application/json",
                    "schema": GeminiOcrExtraction.model_json_schema(),
                },
            )
            if not interaction.output_text:
                raise GeminiServiceError("Gemini returned an empty response during OCR extraction.")
            return GeminiOcrExtraction.model_validate_json(interaction.output_text), model_name
        except GeminiServiceError:
            raise
        except Exception as exc:
            if _is_retryable_model_error(exc):
                last_rate_err = exc
                continue
            raise GeminiServiceError(f"Gemini Vision OCR request failed: {exc}") from exc

    assert last_rate_err is not None
    raise GeminiRateLimitError(_format_rate_limit_message(models_tried, last_rate_err))


def recommend_receipt_design_with_gemini(
    category: str = "General",
    purpose: str = "",
    brand_name: str = "PayGen Enterprise",
    prompt: str | None = None,
) -> ReceiptThemeConfig:
    """
    Ask Gemini AI for a prompt-driven receipt layout, colors, table style, font style,
    header style, and section visibility JSON configuration, with model failover.
    """
    client = _get_client()

    style_request = (prompt or "").strip() or (purpose or "").strip() or f"{category} receipt"
    prompt_text = (
        f"You are the PayGen AI Adaptive Receipt Designer.\n"
        f"Design a distinctive, clean, high-contrast enterprise receipt configuration for:\n"
        f"- User Style Prompt: {style_request}\n"
        f"- Category: {category}\n"
        f"- Purpose: {purpose or style_request}\n"
        f"- Brand Name: {brand_name}\n\n"
        "Strict Rules:\n"
        "- Carefully honor any colors, themes, domain vocabulary, and structure requested in 'User Style Prompt'. "
        "For example, if the user asks for red and green for school books/fees, make primary_color a rich red, "
        "secondary_color/accent_color clean green, and keep surface_color light/readable with matching border_color.\n"
        "- If the user does not specify custom colors, default to the Corporate AI palette: "
        "primary '#091E53', secondary '#174EA6', accent '#00C2E8', surface '#FFFFFF', border '#D5DFEA'.\n"
        "- All hex colors MUST start with '#' followed by 6 hex characters.\n"
        "- Ensure strong readability contrast between surface_color, primary_color, and accent_color.\n"
        "- Choose layout_type from: corporate_modern, classic_ledger, minimal_compact, executive_split.\n"
        "- Choose header_style from: banner_solid, accent_stripe, minimal_bordered, split_badge.\n"
        "- Choose table_style from: solid_header, striped_ledger, bordered_grid, minimal_clean.\n"
        "- Choose font_style from: modern_sans, classic_serif, technical_mono.\n"
        "- Provide tailored category_badge_label matching the prompt (e.g., 'SCHOOL FEE RECEIPT', 'TUITION & BOOKS BILL', 'CLINICAL INVOICE').\n"
        "- Provide a concise, domain-appropriate footer_note and brief rationale."
    )

    models_tried: list[str] = []
    last_rate_err: Exception | None = None

    for model_name in _candidate_models():
        models_tried.append(model_name)
        try:
            interaction = client.interactions.create(
                model=model_name,
                input=prompt_text,
                response_format={
                    "type": "text",
                    "mime_type": "application/json",
                    "schema": ReceiptThemeConfig.model_json_schema(),
                },
            )
            if not interaction.output_text:
                raise GeminiServiceError("Gemini returned an empty design configuration.")
            return ReceiptThemeConfig.model_validate_json(interaction.output_text)
        except GeminiServiceError:
            raise
        except Exception as exc:
            if _is_retryable_model_error(exc):
                last_rate_err = exc
                continue
            raise GeminiServiceError(f"Gemini AI Designer request failed: {exc}") from exc

    assert last_rate_err is not None
    raise GeminiRateLimitError(_format_rate_limit_message(models_tried, last_rate_err))
