from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import VendorProduct, VendorProfile
from app.schemas import (
    VendorProductOut,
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
