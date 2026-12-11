from __future__ import annotations

import csv
import io
import re
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import VendorProduct, VendorProfile
from app.schemas import (
    VendorProductImportResult,
    VendorProductOut,
    VendorProductUpdate,
    VendorProductUpsert,
    VendorProfileOut,
    VendorProfileUpsert,
)

router = APIRouter(prefix="/api/vendors", tags=["Vendor Profiles"])


def get_vendor_branding(db: Session, owner_uid: str | None) -> tuple[str | None, str | None, str | None]:
    """Return `(shop_name, upi_id, logo_data)` strictly for the specified vendor (or default-vendor when omitted)."""
    target_uid = (owner_uid or "").strip() or "default-vendor"
    prof = db.query(VendorProfile).filter(VendorProfile.owner_uid == target_uid).first()
    if prof:
        return prof.shop_name, prof.upi_id, prof.logo_data
    return None, None, None


@router.get("/profile", response_model=VendorProfileOut)
def get_vendor_profile(
    owner_uid: str = Query(default="default-vendor"),
    db: Session = Depends(get_db),
):
    profile = db.query(VendorProfile).filter(VendorProfile.owner_uid == owner_uid).first()
    if not profile:
        profile = VendorProfile(
            owner_uid=owner_uid,
            shop_name="PayGen Enterprise",
            gstin=None,
            default_currency="INR",
        )
        db.add(profile)
        db.commit()
        db.refresh(profile)
    return profile


@router.put("/profile", response_model=VendorProfileOut)
@router.post("/profile", response_model=VendorProfileOut)
def upsert_vendor_profile(payload: VendorProfileUpsert, db: Session = Depends(get_db)):
    profile = db.query(VendorProfile).filter(VendorProfile.owner_uid == payload.owner_uid).first()
    if profile:
        profile.shop_name = payload.shop_name.strip()
        profile.gstin = payload.gstin
        profile.default_currency = payload.default_currency
        profile.business_email = payload.business_email
        profile.business_address = payload.business_address
        profile.upi_id = payload.upi_id
        if "logo_data" in payload.model_fields_set:
            profile.logo_data = payload.logo_data
        profile.updated_at = datetime.now(timezone.utc)
    else:
        profile = VendorProfile(
            owner_uid=payload.owner_uid,
            shop_name=payload.shop_name.strip(),
            gstin=payload.gstin,
            default_currency=payload.default_currency,
            business_email=payload.business_email,
            business_address=payload.business_address,
            upi_id=payload.upi_id,
            logo_data=payload.logo_data,
            updated_at=datetime.now(timezone.utc),
        )
        db.add(profile)
    db.commit()
    db.refresh(profile)
    return profile


@router.get("/products", response_model=list[VendorProductOut])
def list_vendor_products(
    owner_uid: str = Query(default="default-vendor"),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(VendorProduct)
        .filter(VendorProduct.owner_uid == owner_uid)
        .order_by(VendorProduct.updated_at.desc(), VendorProduct.id.desc())
        .all()
    )
    return rows


@router.get("/products/lookup", response_model=VendorProductOut)
def lookup_vendor_product_by_barcode(
    barcode: str = Query(..., min_length=1),
    owner_uid: str = Query(default="default-vendor"),
    db: Session = Depends(get_db),
):
    cleaned = barcode.strip()
    row = (
        db.query(VendorProduct)
        .filter(VendorProduct.owner_uid == owner_uid, VendorProduct.barcode == cleaned)
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail=f"Barcode '{cleaned}' not found in catalog.")
    return row


@router.post("/products", response_model=VendorProductOut)
def upsert_vendor_product(payload: VendorProductUpsert, db: Session = Depends(get_db)):
    cleaned_barcode = payload.barcode.strip()
    now = datetime.now(timezone.utc)
    row = (
        db.query(VendorProduct)
        .filter(
            VendorProduct.owner_uid == payload.owner_uid,
            VendorProduct.barcode == cleaned_barcode,
        )
        .first()
    )
    if row:
        row.name = payload.name.strip()
        row.unit_price = Decimal(f"{payload.unit_price:.2f}")
        row.updated_at = now
    else:
        row = VendorProduct(
            owner_uid=payload.owner_uid,
            barcode=cleaned_barcode,
            name=payload.name.strip(),
            unit_price=Decimal(f"{payload.unit_price:.2f}"),
            created_at=now,
            updated_at=now,
        )
        db.add(row)
    db.commit()
    db.refresh(row)
    return row


@router.put("/products/{product_id}", response_model=VendorProductOut)
def update_vendor_product(
    product_id: int,
    payload: VendorProductUpdate,
    db: Session = Depends(get_db),
):
    row = db.query(VendorProduct).filter(VendorProduct.id == product_id).first()
    if not row:
        raise HTTPException(status_code=404, detail=f"Product #{product_id} not found.")

    if payload.barcode is not None:
        cleaned_code = payload.barcode.strip()
        conflict = (
            db.query(VendorProduct)
            .filter(
                VendorProduct.owner_uid == row.owner_uid,
                VendorProduct.barcode == cleaned_code,
                VendorProduct.id != row.id,
            )
            .first()
        )
        if conflict:
            raise HTTPException(
                status_code=400,
                detail=f"Barcode '{cleaned_code}' already exists for another item in your catalog.",
            )
        row.barcode = cleaned_code

    if payload.name is not None:
        row.name = payload.name.strip()
    if payload.unit_price is not None:
        row.unit_price = Decimal(f"{payload.unit_price:.2f}")

    row.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(row)
    return row


@router.delete("/products/{product_id}")
def delete_vendor_product(product_id: int, db: Session = Depends(get_db)):
    row = db.query(VendorProduct).filter(VendorProduct.id == product_id).first()
    if not row:
        raise HTTPException(status_code=404, detail=f"Product #{product_id} not found.")
    db.delete(row)
    db.commit()
    return {"deleted": True, "id": product_id}


@router.get("/products/template.csv")
def download_products_template_csv():
    csv_body = (
        "barcode,name,unit_price\n"
        "8901234567890,Wireless Mouse,799.00\n"
        "8909876543210,USB-C Fast Cable,299.00\n"
    )
    return Response(
        content=csv_body,
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=paygen_barcode_catalog_template.csv"},
    )


def _clean_header(raw: object) -> str:
    return re.sub(r"[^a-z0-9]+", "_", str(raw or "").strip().lower()).strip("_")


def _parse_price(raw: object) -> float:
    if isinstance(raw, (int, float)):
        return float(raw)
    cleaned = re.sub(r"[^0-9.-]+", "", str(raw or "").strip())
    if not cleaned:
        raise ValueError("Missing unit price")
    val = float(cleaned)
    if val < 0:
        raise ValueError("Negative unit price")
    return val


def _extract_rows_from_spreadsheet(file_bytes: bytes, ext: str) -> list[list[object]]:
    if ext == ".csv":
        decoded: str | None = None
        for enc in ("utf-8-sig", "utf-8", "latin-1"):
            try:
                decoded = file_bytes.decode(enc)
                break
            except UnicodeDecodeError:
                continue
        if decoded is None:
            raise ValueError("Unable to decode CSV file encoding.")
        return [row for row in csv.reader(io.StringIO(decoded)) if any(str(c).strip() for c in row)]

    if ext in (".xlsx", ".xlsm"):
        from openpyxl import load_workbook

        wb = load_workbook(filename=io.BytesIO(file_bytes), read_only=True, data_only=True)
        try:
            ws = wb.active
            if ws is None:
                return []
            return [
                list(row)
                for row in ws.iter_rows(values_only=True)
                if row and any(c is not None and str(c).strip() for c in row)
            ]
        finally:
            wb.close()

    raise ValueError("Unsupported file format. Upload a .csv or .xlsx Excel file.")


@router.post("/products/import", response_model=VendorProductImportResult)
async def bulk_import_vendor_products(
    file: UploadFile = File(...),
    owner_uid: str = Form(default="default-vendor"),
    db: Session = Depends(get_db),
):
    ext = Path(file.filename or "").suffix.lower()
    if ext not in {".csv", ".xlsx", ".xlsm"}:
        raise HTTPException(
            status_code=400,
            detail="Unsupported file type. Please upload a .csv or .xlsx spreadsheet.",
        )

    file_bytes = await file.read()
    if not file_bytes:
        raise HTTPException(status_code=400, detail="Uploaded spreadsheet is empty.")
    if len(file_bytes) > 5 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="File size must not exceed 5 MB.")

    try:
        raw_rows = _extract_rows_from_spreadsheet(file_bytes, ext)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Failed to read spreadsheet: {exc}") from exc

    if not raw_rows:
        raise HTTPException(status_code=400, detail="Spreadsheet contains no rows.")

    barcode_aliases = {"barcode", "sku", "code", "ean", "upc", "item_code", "product_code"}
    name_aliases = {"name", "item", "item_name", "product", "product_name", "description", "title"}
    price_aliases = {"unit_price", "price", "rate", "mrp", "selling_price", "amount", "value"}

    header_norm = [_clean_header(col) for col in raw_rows[0]]
    idx_barcode = next((i for i, h in enumerate(header_norm) if h in barcode_aliases), None)
    idx_name = next((i for i, h in enumerate(header_norm) if h in name_aliases), None)
    idx_price = next((i for i, h in enumerate(header_norm) if h in price_aliases), None)

    has_header = idx_barcode is not None or idx_name is not None or idx_price is not None
    if has_header:
        if idx_barcode is None or idx_name is None or idx_price is None:
            raise HTTPException(
                status_code=400,
                detail="Spreadsheet header must include barcode, name, and price/unit_price columns.",
            )
        data_rows = raw_rows[1:]
        row_offset = 2
    else:
        # Assume positional columns: [barcode, name, unit_price]
        if len(raw_rows[0]) < 3:
            raise HTTPException(
                status_code=400,
                detail="Spreadsheet needs at least 3 columns: barcode, name, unit_price.",
            )
        idx_barcode, idx_name, idx_price = 0, 1, 2
        data_rows = raw_rows
        row_offset = 1

    existing_map = {
        row.barcode: row
        for row in db.query(VendorProduct).filter(VendorProduct.owner_uid == owner_uid).all()
    }

    created = 0
    updated = 0
    skipped = 0
    errors: list[str] = []
    touched: list[VendorProduct] = []
    now = datetime.now(timezone.utc)

    for rel_idx, row in enumerate(data_rows):
        row_num = rel_idx + row_offset
        if max(idx_barcode, idx_name, idx_price) >= len(row):
            skipped += 1
            errors.append(f"Row {row_num}: missing columns.")
            continue

        raw_code = row[idx_barcode]
        if isinstance(raw_code, float) and raw_code.is_integer():
            barcode_val = str(int(raw_code))
        else:
            barcode_val = str(raw_code or "").strip()

        name_val = str(row[idx_name] or "").strip()
        if not barcode_val or not name_val:
            skipped += 1
            errors.append(f"Row {row_num}: empty barcode or item name.")
            continue

        try:
            price_val = _parse_price(row[idx_price])
        except ValueError as exc:
            skipped += 1
            errors.append(f"Row {row_num} ({barcode_val}): {exc}.")
            continue

        existing = existing_map.get(barcode_val)
        if existing:
            existing.name = name_val[:255]
            existing.unit_price = Decimal(f"{price_val:.2f}")
            existing.updated_at = now
            updated += 1
            touched.append(existing)
        else:
            new_row = VendorProduct(
                owner_uid=owner_uid,
                barcode=barcode_val[:128],
                name=name_val[:255],
                unit_price=Decimal(f"{price_val:.2f}"),
                created_at=now,
                updated_at=now,
            )
            db.add(new_row)
            existing_map[barcode_val] = new_row
            created += 1
            touched.append(new_row)

    db.commit()
    for item in touched:
        db.refresh(item)

    return VendorProductImportResult(
        created=created,
        updated=updated,
        skipped=skipped,
        errors=errors[:20],
        products=[VendorProductOut.model_validate(p) for p in touched],
    )
