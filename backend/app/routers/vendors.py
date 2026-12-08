from __future__ import annotations

from datetime import datetime, timezone
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import VendorProfile
from app.schemas import VendorProfileOut, VendorProfileUpsert

router = APIRouter(prefix="/api/vendors", tags=["Vendor Profiles"])


def get_vendor_branding(db: Session, owner_uid: str | None) -> tuple[str | None, str | None, str | None]:
    """Return `(shop_name, upi_id, logo_data)` for the vendor, falling back to default-vendor."""
    candidates = [owner_uid] if owner_uid else []
    if "default-vendor" not in candidates:
        candidates.append("default-vendor")
    for uid in candidates:
        prof = db.query(VendorProfile).filter(VendorProfile.owner_uid == uid).first()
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
