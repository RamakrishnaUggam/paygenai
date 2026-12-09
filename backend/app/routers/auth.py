from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from sqlalchemy import case
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.models import User, VendorProfile
from app.schemas import UserOut, UserSyncRequest

router = APIRouter(prefix="/api/auth", tags=["Auth & Vendor Approval"])


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _require_owner(
    owner_uid: Optional[str],
    x_user_uid: Optional[str],
    db: Session,
) -> User:
    uid = (owner_uid or x_user_uid or "").strip()
    if not uid:
        raise HTTPException(status_code=403, detail="Owner authentication UID is required.")
    caller = db.query(User).filter(User.firebase_uid == uid).first()
    if not caller or caller.role != "OWNER" or caller.approval_status != "APPROVED":
        raise HTTPException(status_code=403, detail="Only the PayGen AI Owner can perform this action.")
    return caller


@router.post("/sync", response_model=UserOut)
def sync_firebase_user(payload: UserSyncRequest, db: Session = Depends(get_db)):
    """
    Sync a Firebase-authenticated user into the users table.
    - Matches OWNER_EMAIL -> role='OWNER', approval_status='APPROVED', first_login_accepted=True.
    - New vendors -> role='VENDOR', approval_status='PENDING', first_login_accepted=False.
    - Previously approved vendors (first_login_accepted=True) pass through immediately.
    """
    norm_email = payload.email.strip().lower()
    owner_email = (settings.OWNER_EMAIL or "").strip().lower()
    is_owner_email = bool(owner_email and norm_email == owner_email)

    user = (
        db.query(User)
        .filter((User.firebase_uid == payload.firebase_uid) | (User.email == norm_email))
        .first()
    )

    now = _utc_now()
    if not user:
        user = User(
            firebase_uid=payload.firebase_uid.strip(),
            email=norm_email,
            display_name=payload.display_name.strip() if payload.display_name else None,
            role="OWNER" if is_owner_email else "VENDOR",
            approval_status="APPROVED" if is_owner_email else "PENDING",
            first_login_accepted=True if is_owner_email else False,
            created_at=now,
            updated_at=now,
        )
        db.add(user)
    else:
        user.firebase_uid = payload.firebase_uid.strip()
        if payload.display_name and payload.display_name.strip():
            user.display_name = payload.display_name.strip()

        if is_owner_email:
            user.role = "OWNER"
            user.approval_status = "APPROVED"
            user.first_login_accepted = True
        elif not user.first_login_accepted and user.approval_status != "REJECTED":
            user.approval_status = "PENDING"
        user.updated_at = now

    db.commit()
    db.refresh(user)

    # Ensure every newly registered/synced user starts with their own isolated clean VendorProfile
    existing_profile = (
        db.query(VendorProfile).filter(VendorProfile.owner_uid == user.firebase_uid).first()
    )
    if not existing_profile:
        clean_profile = VendorProfile(
            owner_uid=user.firebase_uid,
            shop_name=(user.display_name or "PayGen Enterprise").strip() or "PayGen Enterprise",
            gstin=None,
            default_currency="INR",
            business_email=norm_email,
            business_address=None,
            upi_id=None,
            logo_data=None,
            updated_at=now,
        )
        db.add(clean_profile)
        db.commit()

    return user


@router.get("/vendors", response_model=list[UserOut])
def list_vendors_for_owner(
    owner_uid: Optional[str] = Query(default=None),
    x_user_uid: Optional[str] = Header(default=None, alias="X-User-UID"),
    db: Session = Depends(get_db),
):
    _require_owner(owner_uid, x_user_uid, db)
    status_order = case(
        (User.approval_status == "PENDING", 0),
        (User.approval_status == "APPROVED", 1),
        else_=2,
    )
    return (
        db.query(User)
        .filter(User.role == "VENDOR")
        .order_by(status_order, User.created_at.desc())
        .all()
    )


@router.post("/vendors/{user_id}/approve", response_model=UserOut)
def approve_vendor(
    user_id: int,
    owner_uid: Optional[str] = Query(default=None),
    x_user_uid: Optional[str] = Header(default=None, alias="X-User-UID"),
    db: Session = Depends(get_db),
):
    _require_owner(owner_uid, x_user_uid, db)
    target = db.query(User).filter(User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=404, detail=f"User #{user_id} not found.")

    target.approval_status = "APPROVED"
    target.first_login_accepted = True
    target.updated_at = _utc_now()
    db.commit()
    db.refresh(target)
    return target


@router.post("/vendors/{user_id}/reject", response_model=UserOut)
def reject_vendor(
    user_id: int,
    owner_uid: Optional[str] = Query(default=None),
    x_user_uid: Optional[str] = Header(default=None, alias="X-User-UID"),
    db: Session = Depends(get_db),
):
    _require_owner(owner_uid, x_user_uid, db)
    target = db.query(User).filter(User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=404, detail=f"User #{user_id} not found.")
    if target.role == "OWNER":
        raise HTTPException(status_code=400, detail="Cannot reject the Owner account.")

    target.approval_status = "REJECTED"
    target.first_login_accepted = False
    target.updated_at = _utc_now()
    db.commit()
    db.refresh(target)
    return target
