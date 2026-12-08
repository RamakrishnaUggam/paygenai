from __future__ import annotations

from datetime import datetime, timezone
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import VendorProfile
from app.schemas import VendorProfileOut, VendorProfileUpsert

router = APIRouter(prefix="/api/vendors", tags=["Vendor Profiles"])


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
def upsert_vendor_profile(payload: VendorProfileUpsert, db: Session = Depends(get_db)):
    profile = db.query(VendorProfile).filter(VendorProfile.owner_uid == payload.owner_uid).first()
    if profile:
        profile.shop_name = payload.shop_name.strip()
        profile.gstin = payload.gstin
        profile.default_currency = payload.default_currency
        profile.business_email = payload.business_email
        profile.business_address = payload.business_address
        profile.updated_at = datetime.now(timezone.utc)
    else:
        profile = VendorProfile(
            owner_uid=payload.owner_uid,
            shop_name=payload.shop_name.strip(),
            gstin=payload.gstin,
            default_currency=payload.default_currency,
            business_email=payload.business_email,
            business_address=payload.business_address,
            updated_at=datetime.now(timezone.utc),
        )
        db.add(profile)
    db.commit()
    db.refresh(profile)
    return profile
