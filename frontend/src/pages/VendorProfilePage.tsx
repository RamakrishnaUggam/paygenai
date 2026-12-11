import React, { useEffect, useState } from "react";
import { CheckCircle2, ImagePlus, QrCode, Store, Trash2 } from "lucide-react";
import { api } from "../api/client";
import type { CurrencyCode, VendorProfile } from "../types";
import { CURRENCY_OPTIONS } from "../utils/currency";

interface VendorProfilePageProps {
  ownerUid: string;
  isOwner?: boolean;
  profile: VendorProfile | null;
  onSaved: (updated: VendorProfile) => void;
}

export const VendorProfilePage: React.FC<VendorProfilePageProps> = ({
  ownerUid,
  isOwner = false,
  profile,
  onSaved,
}) => {
  const [shopName, setShopName] = useState(profile?.shop_name || "PayGen Enterprise");
  const [gstin, setGstin] = useState(profile?.gstin || "");
  const [defaultCurrency, setDefaultCurrency] = useState<CurrencyCode>(
    profile?.default_currency || "INR"
  );
  const [businessEmail, setBusinessEmail] = useState(profile?.business_email || "");
  const [businessAddress, setBusinessAddress] = useState(profile?.business_address || "");
  const [upiId, setUpiId] = useState(profile?.upi_id || "");
  const [logoData, setLogoData] = useState<string | null>(profile?.logo_data || null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (profile) {
      setShopName(profile.shop_name);
      setGstin(profile.gstin || "");
      setDefaultCurrency(profile.default_currency);
      setBusinessEmail(profile.business_email || "");
      setBusinessAddress(profile.business_address || "");
      setUpiId(profile.upi_id || "");
      setLogoData(profile.logo_data || null);
    }
  }, [profile]);

  const handleLogoFileChange = (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (!["image/png", "image/jpeg", "image/jpg", "image/webp"].includes(file.type)) {
      setError("Logo must be a PNG, JPG, or WEBP image.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("Logo size must be 5 MB or less.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setLogoData(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      const updated = await api.saveVendorProfile({
        owner_uid: ownerUid,
        shop_name: shopName,
        gstin: gstin.trim().toUpperCase() || null,
        default_currency: defaultCurrency,
        business_email: businessEmail.trim() || null,
        business_address: businessAddress.trim() || null,
        upi_id: upiId.trim() || null,
        logo_data: logoData,
      });
      onSaved(updated);
      setMessage("Vendor profile saved to PostgreSQL.");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-2xl">
      <form onSubmit={handleSave} className="corporate-card p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D5DFEA] pb-4">
          <div className="flex items-center gap-3">
            <span className="p-2 rounded-xl bg-[#091E53] text-[#00C2E8]">
              <Store className="h-5 w-5" />
            </span>
            <h2 className="text-base font-bold text-[#091E53]">
              {isOwner ? "Profile, UPI & Logo Settings" : "Vendor Shop, UPI & Logo Settings"}
            </h2>
          </div>

          {profile?.upi_id ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/40 px-3 py-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
              <QrCode className="h-3.5 w-3.5" />
              UPI Active: {profile.upi_id}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 border border-amber-500/40 px-3 py-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
              Add UPI ID for pending bill QR
            </span>
          )}
        </div>

        {message && (
          <div className="rounded-xl border border-[#00C2E8] bg-[#00C2E8]/10 px-4 py-3 text-xs font-semibold text-[#091E53] flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-[#00C2E8]" />
            <span>{message}</span>
          </div>
        )}
        {error && (
          <div className="rounded-xl border border-red-400/50 bg-red-500/10 px-4 py-3 text-xs font-semibold text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-[#091E53] mb-1">
              Vendor Shop / Business Name *
            </label>
            <input
              required
              value={shopName}
              onChange={(e) => setShopName(e.target.value)}
              placeholder="Samrat Electronics Pvt Ltd"
              className="corporate-input"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#091E53] mb-1">
              Vendor GSTIN
            </label>
            <input
              value={gstin}
              onChange={(e) => setGstin(e.target.value.toUpperCase())}
              maxLength={15}
              placeholder="27AABCU9603R1ZM"
              className="corporate-input uppercase"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#091E53] mb-1">
              Default Currency *
            </label>
            <select
              value={defaultCurrency}
              onChange={(e) => setDefaultCurrency(e.target.value as CurrencyCode)}
              className="corporate-input"
            >
              {CURRENCY_OPTIONS.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-[#091E53] mb-1">
              UPI ID (Used for Scan-to-Pay QR on PENDING INCOME Bills)
            </label>
            <input
              value={upiId}
              onChange={(e) => setUpiId(e.target.value)}
              placeholder="yourname@okaxis"
              className="corporate-input"
            />
            <p className="text-[11px] text-[#475569] mt-1">
              Uses your Business Name above as the UPI payee name. QR codes appear only on pending customer bills and are automatically removed once paid.
            </p>
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-[#091E53] mb-1">
              Business Email
            </label>
            <input
              type="email"
              value={businessEmail}
              onChange={(e) => setBusinessEmail(e.target.value)}
              placeholder="accounts@shop.com"
              className="corporate-input"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-[#091E53] mb-1">
              Business Address
            </label>
            <textarea
              rows={2}
              value={businessAddress}
              onChange={(e) => setBusinessAddress(e.target.value)}
              placeholder="Shop No. 12, MG Road, Pune, Maharashtra 411001"
              className="corporate-input"
            />
          </div>

          {/* Persistent Vendor Logo Upload */}
          <div className="sm:col-span-2 rounded-xl border border-[#D5DFEA] bg-[#F5F8FC] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-[#091E53]">
                  Business Logo (Persisted in PostgreSQL)
                </div>
                <div className="text-[11px] text-[#475569]">
                  PNG, JPG, or WEBP up to 5 MB. Embedded automatically in all receipts & PDFs.
                </div>
              </div>
              <div className="flex items-center gap-2">
                <label className="corporate-btn-secondary cursor-pointer text-xs px-3 py-1.5">
                  <ImagePlus className="h-3.5 w-3.5" />
                  <span>{logoData ? "Replace Logo" : "Upload Logo"}</span>
                  <input
                    type="file"
                    accept=".png,.jpg,.jpeg,.webp"
                    className="hidden"
                    onChange={(e) => handleLogoFileChange(e.target.files?.[0])}
                  />
                </label>
                {logoData && (
                  <button
                    type="button"
                    onClick={() => setLogoData(null)}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-400/50 px-3 py-1.5 text-xs font-semibold text-red-600 dark:text-red-300 hover:bg-red-500/10 transition"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remove Logo
                  </button>
                )}
              </div>
            </div>

            {logoData && (
              <div className="flex items-center gap-3 pt-1">
                <div className="h-16 w-16 rounded-lg border border-[#D5DFEA] bg-white p-1.5 flex items-center justify-center overflow-hidden">
                  <img
                    src={logoData}
                    alt="Saved vendor logo preview"
                    className="max-h-full max-w-full object-contain"
                  />
                </div>
                <span className="text-xs font-semibold text-[#174EA6]">
                  Logo ready — click &ldquo;Save Vendor Profile&rdquo; to persist changes.
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="flex justify-end pt-2 border-t border-[#D5DFEA]">
          <button type="submit" disabled={saving} className="corporate-btn-primary px-6">
            {saving ? "Saving..." : "Save Vendor Profile"}
          </button>
        </div>
      </form>
    </div>
  );
};
