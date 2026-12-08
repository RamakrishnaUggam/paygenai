import React, { useEffect, useState } from "react";
import { CheckCircle2, Store } from "lucide-react";
import { api } from "../api/client";
import type { CurrencyCode, VendorProfile } from "../types";
import { CURRENCY_OPTIONS } from "../utils/currency";

interface VendorProfilePageProps {
  ownerUid: string;
  profile: VendorProfile | null;
  onSaved: (updated: VendorProfile) => void;
}

export const VendorProfilePage: React.FC<VendorProfilePageProps> = ({
  ownerUid,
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
    }
  }, [profile]);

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
      });
      onSaved(updated);
      setMessage("Vendor profile saved.");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-2xl">
      <form onSubmit={handleSave} className="corporate-card p-6 space-y-5">
        <div className="flex items-center gap-3 border-b border-[#D5DFEA] pb-4">
          <span className="p-2 rounded-xl bg-[#091E53] text-[#00C2E8]">
            <Store className="h-5 w-5" />
          </span>
          <h2 className="text-base font-bold text-[#091E53]">Vendor Shop & GSTIN Settings</h2>
        </div>

        {message && (
          <div className="rounded-xl border border-[#00C2E8] bg-[#00C2E8]/10 px-4 py-3 text-xs font-semibold text-[#091E53] flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-[#00C2E8]" />
            <span>{message}</span>
          </div>
        )}
        {error && (
          <div className="rounded-xl border border-[#091E53] bg-[#F5F8FC] px-4 py-3 text-xs text-[#091E53]">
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
