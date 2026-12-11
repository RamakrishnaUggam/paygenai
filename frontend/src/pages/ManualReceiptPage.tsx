import React, { Suspense, lazy, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Barcode,
  Download,
  ExternalLink,
  Plus,
  Trash2,
} from "lucide-react";

const BarcodeScannerModal = lazy(() =>
  import("../components/BarcodeScannerModal").then((m) => ({
    default: m.BarcodeScannerModal,
  }))
);
import { api } from "../api/client";
import { ReceiptPreviewCard } from "../components/ReceiptPreviewCard";
import { StatusBadge } from "../components/StatusBadge";
import type {
  CurrencyCode,
  ReceiptThemeConfig,
  SavedDesign,
  Transaction,
  TransactionStatus,
  TransactionType,
  VendorProfile,
} from "../types";
import { CURRENCY_OPTIONS, formatMoney } from "../utils/currency";

interface ManualReceiptPageProps {
  ownerUid: string;
  vendorProfile: VendorProfile | null;
  preselectedDesignId?: number | null;
  onOpenCatalog?: () => void;
  onCreated: () => Promise<void>;
}

interface DraftLineItem {
  name: string;
  qty: string;
  unit_price: string;
}

const DEFAULT_PREVIEW_THEME: ReceiptThemeConfig = {
  layout_type: "corporate_modern",
  header_style: "banner_solid",
  table_style: "solid_header",
  font_style: "modern_sans",
  primary_color: "#091E53",
  secondary_color: "#174EA6",
  accent_color: "#00C2E8",
  surface_color: "#FFFFFF",
  border_color: "#D5DFEA",
  show_logo: true,
  show_tax_breakdown: true,
  show_discount_row: true,
  show_department_badge: true,
  show_payment_stamp: true,
  show_notes_footer: true,
  footer_note: "Thank you for your business. Generated and verified by PayGen AI.",
  category_badge_label: "OFFICIAL RECEIPT",
  rationale: "",
};

const roundMoney = (val: number) => Math.round(val * 100) / 100;

export const ManualReceiptPage: React.FC<ManualReceiptPageProps> = ({
  ownerUid,
  vendorProfile,
  preselectedDesignId,
  onOpenCatalog,
  onCreated,
}) => {
  const [txType, setTxType] = useState<TransactionType>("INCOME");
  const [status, setStatus] = useState<TransactionStatus>("SUCCESS");
  const [currency, setCurrency] = useState<CurrencyCode>(vendorProfile?.default_currency || "INR");
  const [vendorShopName, setVendorShopName] = useState(vendorProfile?.shop_name || "PayGen Enterprise");
  const [vendorGstin, setVendorGstin] = useState(vendorProfile?.gstin || "");
  const [partyGstin, setPartyGstin] = useState("");
  const [partyName, setPartyName] = useState("");
  const [email, setEmail] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState(`INV-${Date.now().toString().slice(-6)}`);
  const [category, setCategory] = useState("Professional Services");
  const [department, setDepartment] = useState("Finance");
  const [taxInput, setTaxInput] = useState<string>("");
  const [discountInput, setDiscountInput] = useState<string>("");
  const [autoSendEmail, setAutoSendEmail] = useState(true);
  const [items, setItems] = useState<DraftLineItem[]>([
    { name: "", qty: "", unit_price: "" },
  ]);

  const [createdTx, setCreatedTx] = useState<Transaction | null>(null);
  const [savedDesigns, setSavedDesigns] = useState<SavedDesign[]>([]);
  const [selectedDesignId, setSelectedDesignId] = useState<number | "">("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showBarcodeScanner, setShowBarcodeScanner] = useState(false);

  useEffect(() => {
    api
      .listSavedDesigns(ownerUid)
      .then((list) => {
        setSavedDesigns(list);
        if (preselectedDesignId && list.some((d) => d.id === preselectedDesignId)) {
          setSelectedDesignId(preselectedDesignId);
        } else {
          const def = list.find((d) => d.is_default);
          if (def) setSelectedDesignId(def.id);
        }
      })
      .catch(() => {
        // ignore
      });
  }, [ownerUid, preselectedDesignId]);

  useEffect(() => {
    if (vendorProfile) {
      setVendorShopName(vendorProfile.shop_name);
      setVendorGstin(vendorProfile.gstin || "");
      setCurrency(vendorProfile.default_currency);
    }
  }, [vendorProfile]);

  const addItem = () => setItems([...items, { name: "", qty: "", unit_price: "" }]);
  const removeItem = (idx: number) => {
    setItems((prev) => {
      if (prev.length <= 1) {
        return [{ name: "", qty: "", unit_price: "" }];
      }
      return prev.filter((_, i) => i !== idx);
    });
  };
  const updateItem = (idx: number, patch: Partial<DraftLineItem>) => {
    setItems(items.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
  };

  const handleAddScannedItem = (scanned: { name: string; qty: number; unit_price: number }) => {
    setItems((prev) => {
      const targetName = scanned.name.trim().toLowerCase();
      const targetPrice = roundMoney(scanned.unit_price);
      const addedQty = roundMoney(scanned.qty);
      const existingIdx = prev.findIndex(
        (it) =>
          it.name.trim().toLowerCase() === targetName &&
          roundMoney(parseFloat(it.unit_price) || 0) === targetPrice
      );
      if (existingIdx >= 0) {
        return prev.map((it, idx) =>
          idx === existingIdx
            ? { ...it, qty: String(roundMoney((parseFloat(it.qty) || 0) + addedQty)) }
            : it
        );
      }
      const nextItem: DraftLineItem = {
        name: scanned.name.trim(),
        qty: String(addedQty),
        unit_price: String(targetPrice),
      };
      if (
        prev.length === 1 &&
        !prev[0].name.trim() &&
        !prev[0].qty.trim() &&
        !prev[0].unit_price.trim()
      ) {
        return [nextItem];
      }
      return [...prev, nextItem];
    });
  };

  // Real-time automatic calculation
  const liveCalc = useMemo(() => {
    const computedItems = items.map((item) => {
      const qtyNum = Math.max(0, parseFloat(item.qty) || 0);
      const priceNum = Math.max(0, parseFloat(item.unit_price) || 0);
      const lineTotal = roundMoney(qtyNum * priceNum);
      return {
        name: item.name,
        qty: qtyNum,
        unit_price: roundMoney(priceNum),
        line_total: lineTotal,
      };
    });
    const subtotal = roundMoney(computedItems.reduce((sum, it) => sum + it.line_total, 0));
    const tax = roundMoney(Math.max(0, parseFloat(taxInput) || 0));
    const discount = roundMoney(Math.max(0, parseFloat(discountInput) || 0));
    const total = roundMoney(Math.max(0, subtotal + tax - discount));
    return { computedItems, subtotal, tax, discount, total };
  }, [items, taxInput, discountInput]);

  const selectedDesign = useMemo(
    () => savedDesigns.find((d) => d.id === selectedDesignId) || null,
    [savedDesigns, selectedDesignId]
  );

  const activePreviewTheme: ReceiptThemeConfig = useMemo(() => {
    if (selectedDesign) {
      return { ...DEFAULT_PREVIEW_THEME, ...selectedDesign.theme_config };
    }
    return {
      ...DEFAULT_PREVIEW_THEME,
      category_badge_label:
        status === "PENDING" ? "PENDING PAYMENT" : `${category.toUpperCase()} RECEIPT`,
    };
  }, [selectedDesign, status, category]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const normalizedItems = items.map((item) => ({
      name: item.name.trim(),
      qty: parseFloat(item.qty),
      unit_price: parseFloat(item.unit_price),
    }));

    if (
      normalizedItems.some(
        (it) => !it.name || !Number.isFinite(it.qty) || it.qty <= 0 || !Number.isFinite(it.unit_price) || it.unit_price < 0
      )
    ) {
      setError("Please fill every line item with a description, quantity (> 0), and unit value.");
      return;
    }

    setSubmitting(true);
    setCreatedTx(null);
    try {
      const created = await api.createTransaction({
        owner_uid: ownerUid,
        type: txType,
        status,
        vendor_or_customer_name: partyName,
        vendor_shop_name: vendorShopName.trim() || null,
        vendor_gstin: vendorGstin.trim().toUpperCase() || null,
        party_gstin: partyGstin.trim().toUpperCase() || null,
        currency,
        email: email.trim() || null,
        invoice_number: invoiceNumber,
        category,
        department,
        items: normalizedItems,
        tax: liveCalc.tax,
        discount: liveCalc.discount,
        is_paid: status === "SUCCESS",
        auto_send_email: autoSendEmail,
        saved_design_id: selectedDesignId === "" ? null : Number(selectedDesignId),
      });
      setCreatedTx(created);
      setInvoiceNumber(`INV-${Date.now().toString().slice(-6)}`);
      await onCreated();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* LEFT: Create Receipt Form */}
      <form onSubmit={handleSubmit} className="xl:col-span-7 corporate-card p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#D5DFEA]">
          <h2 className="text-lg font-bold text-[#091E53]">Create Receipt</h2>
          <div className="flex rounded-lg border border-[#D5DFEA] overflow-hidden text-xs font-bold">
            <button
              type="button"
              onClick={() => setTxType("INCOME")}
              className={`px-3.5 py-2 transition ${
                txType === "INCOME"
                  ? "bg-gradient-to-r from-[#1D4ED8] to-[#0EA5E9] text-[#FFFFFF]"
                  : "bg-[#FFFFFF] text-[#091E53] hover:bg-[#F5F8FC]"
              }`}
            >
              INCOME
            </button>
            <button
              type="button"
              onClick={() => setTxType("EXPENSE")}
              className={`px-3.5 py-2 transition ${
                txType === "EXPENSE"
                  ? "bg-gradient-to-r from-[#1D4ED8] to-[#0EA5E9] text-[#FFFFFF]"
                  : "bg-[#FFFFFF] text-[#091E53] hover:bg-[#F5F8FC]"
              }`}
            >
              EXPENSE
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-red-400/60 bg-red-500/10 px-4 py-3 text-xs font-semibold text-red-700 dark:text-red-300 flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Vendor & Currency Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 rounded-xl border border-[#D5DFEA] bg-[#F5F8FC] p-4">
          <div>
            <label className="block text-xs font-semibold text-[#091E53] mb-1">
              Vendor Shop Name
            </label>
            <input
              value={vendorShopName}
              onChange={(e) => setVendorShopName(e.target.value)}
              placeholder="Samrat Electronics"
              className="corporate-input"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#091E53] mb-1">
              Vendor GSTIN
            </label>
            <input
              value={vendorGstin}
              onChange={(e) => setVendorGstin(e.target.value.toUpperCase())}
              maxLength={15}
              placeholder="27AABCU9603R1ZM"
              className="corporate-input uppercase"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#091E53] mb-1">Currency *</label>
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
              className="corporate-input"
            >
              {CURRENCY_OPTIONS.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#091E53] mb-1">
              {txType === "INCOME" ? "Customer Name *" : "Supplier / Payee Name *"}
            </label>
            <input
              required
              value={partyName}
              onChange={(e) => setPartyName(e.target.value)}
              placeholder={txType === "INCOME" ? "Acme Global Corp" : "Cloud Infrastructure Ltd"}
              className="corporate-input"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#091E53] mb-1">
              Customer / Party GSTIN
            </label>
            <input
              value={partyGstin}
              onChange={(e) => setPartyGstin(e.target.value.toUpperCase())}
              maxLength={15}
              placeholder="Optional 15-char GSTIN"
              className="corporate-input uppercase"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#091E53] mb-1">Email Address</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="billing@company.com"
              className="corporate-input"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#091E53] mb-1">Invoice Number *</label>
            <input
              required
              value={invoiceNumber}
              onChange={(e) => setInvoiceNumber(e.target.value)}
              className="corporate-input"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#091E53] mb-1">Payment Status *</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as TransactionStatus)}
              className="corporate-input"
            >
              <option value="SUCCESS">SUCCESS</option>
              <option value="PENDING">PENDING</option>
              <option value="FAILED">FAILED</option>
              <option value="REFUNDED">REFUNDED</option>
              <option value="CANCELLED">CANCELLED</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#091E53] mb-1">Category *</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="corporate-input"
            >
              <option value="Professional Services">Professional Services</option>
              <option value="Education">Education</option>
              <option value="Retail">Retail</option>
              <option value="Medical">Medical</option>
              <option value="Subscriptions">Subscriptions</option>
              <option value="Rent">Rent</option>
              <option value="Utilities">Utilities</option>
              <option value="Vendors">Vendors</option>
              <option value="Assets">Assets</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-[#091E53] mb-1">Department *</label>
            <input
              required
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              className="corporate-input"
            />
          </div>

          <div className="sm:col-span-2 rounded-xl border border-[#D5DFEA] bg-[#F5F8FC] p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-[#091E53]">
                Receipt Design Template
              </label>
              {selectedDesign && (
                <div className="flex items-center gap-1">
                  <span
                    className="h-3.5 w-3.5 rounded-full border border-white/60"
                    style={{ backgroundColor: selectedDesign.theme_config.primary_color }}
                  />
                  <span
                    className="h-3.5 w-3.5 rounded-full border border-white/60"
                    style={{ backgroundColor: selectedDesign.theme_config.secondary_color }}
                  />
                  <span
                    className="h-3.5 w-3.5 rounded-full border border-white/60"
                    style={{ backgroundColor: selectedDesign.theme_config.accent_color }}
                  />
                </div>
              )}
            </div>
            <select
              value={selectedDesignId}
              onChange={(e) =>
                setSelectedDesignId(e.target.value === "" ? "" : Number(e.target.value))
              }
              className="corporate-input text-xs"
            >
              <option value="">Default (PayGen Corporate Blue)</option>
              {savedDesigns.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.theme_config.primary_color} / {d.theme_config.accent_color})
                </option>
              ))}
            </select>
            {savedDesigns.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {savedDesigns.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => setSelectedDesignId(d.id)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                      selectedDesignId === d.id
                        ? "border-[#2476D2] bg-[#2476D2]/15 text-[#091E53]"
                        : "border-[#D5DFEA] bg-white text-[#475569]"
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: d.theme_config.primary_color }}
                    />
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: d.theme_config.accent_color }}
                    />
                    <span>{d.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Line Items with Blank Numeric Containers */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#091E53]">Line Items</h3>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowBarcodeScanner(true)}
                className="corporate-btn-secondary text-xs px-3 py-1.5"
              >
                <Barcode className="h-3.5 w-3.5 text-[#2476D2]" /> Scan Barcode
              </button>
              <button type="button" onClick={addItem} className="corporate-btn-secondary text-xs px-3 py-1.5">
                <Plus className="h-3.5 w-3.5" /> Add Line Item
              </button>
            </div>
          </div>

          <div className="hidden sm:grid grid-cols-12 gap-2.5 px-3 text-[11px] font-bold uppercase text-[#174EA6]">
            <div className="col-span-6">Item Description</div>
            <div className="col-span-2">Qty</div>
            <div className="col-span-3">Value ({currency})</div>
            <div className="col-span-1 text-right">Del</div>
          </div>

          <div className="space-y-2">
            {items.map((item, idx) => (
              <div
                key={idx}
                className="grid grid-cols-12 gap-2.5 items-center rounded-xl border border-[#D5DFEA] bg-[#F5F8FC] p-3"
              >
                <div className="col-span-12 sm:col-span-6">
                  <input
                    required
                    value={item.name}
                    onChange={(e) => updateItem(idx, { name: e.target.value })}
                    placeholder="Item or service description"
                    className="corporate-input"
                  />
                </div>
                <div className="col-span-5 sm:col-span-2">
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={item.qty}
                    onChange={(e) => updateItem(idx, { qty: e.target.value })}
                    placeholder="Qty"
                    className="corporate-input"
                  />
                </div>
                <div className="col-span-5 sm:col-span-3">
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={item.unit_price}
                    onChange={(e) => updateItem(idx, { unit_price: e.target.value })}
                    placeholder="Value"
                    className="corporate-input"
                  />
                </div>
                <div className="col-span-2 sm:col-span-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() => removeItem(idx)}
                    disabled={
                      items.length === 1 &&
                      !item.name.trim() &&
                      !item.qty.trim() &&
                      !item.unit_price.trim()
                    }
                    className="p-2 rounded-lg border border-[#D5DFEA] bg-[#FFFFFF] text-[#174EA6] hover:text-red-500 disabled:opacity-40 transition"
                    title="Delete item"
                    aria-label="Delete line item"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#091E53] mb-1">
              Tax / GST ({currency})
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={taxInput}
              onChange={(e) => setTaxInput(e.target.value)}
              placeholder="0.00"
              className="corporate-input"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#091E53] mb-1">
              Discount ({currency})
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={discountInput}
              onChange={(e) => setDiscountInput(e.target.value)}
              placeholder="0.00"
              className="corporate-input"
            />
          </div>
        </div>

        {/* Instant Live Total Bar */}
        <div className="rounded-xl border border-[#2476D2]/30 bg-gradient-to-r from-[#091E53] to-[#174EA6] text-white px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs space-x-3 opacity-90">
            <span>Subtotal: <strong>{formatMoney(liveCalc.subtotal, currency)}</strong></span>
            <span>&bull;</span>
            <span>Tax: <strong>{formatMoney(liveCalc.tax, currency)}</strong></span>
            {liveCalc.discount > 0 && (
              <>
                <span>&bull;</span>
                <span>Discount: <strong>-{formatMoney(liveCalc.discount, currency)}</strong></span>
              </>
            )}
          </div>
          <div className="text-base font-bold text-[#38BDF8]">
            Total: {formatMoney(liveCalc.total, currency)}
          </div>
        </div>

        {txType === "INCOME" && (
          <label className="flex items-center gap-2.5 text-sm text-[#091E53] cursor-pointer">
            <input
              type="checkbox"
              checked={autoSendEmail}
              onChange={(e) => setAutoSendEmail(e.target.checked)}
              className="h-4 w-4 rounded border-[#D5DFEA] accent-[#2476D2]"
            />
            <span>Auto-send receipt email on SUCCESS</span>
          </label>
        )}

        <div className="flex justify-end pt-3 border-t border-[#D5DFEA]">
          <button type="submit" disabled={submitting} className="corporate-btn-primary px-6 py-2.5">
            {submitting ? "Generating Receipt..." : `Save & Generate ${txType} Receipt`}
          </button>
        </div>
      </form>

      {/* RIGHT: Sticky Barcode Scanner OR Live Receipt Preview + Saved Result Actions */}
      <div className="xl:col-span-5 xl:sticky xl:top-6 space-y-4">
        <div className="flex rounded-xl border border-[#D5DFEA] bg-[#FFFFFF] p-1 gap-1">
          <button
            type="button"
            onClick={() => setShowBarcodeScanner(false)}
            className={`flex-1 rounded-lg py-2 text-xs font-bold transition ${
              !showBarcodeScanner
                ? "bg-gradient-to-r from-[#1D4ED8] to-[#0EA5E9] text-white"
                : "text-[#091E53] hover:bg-[#F5F8FC]"
            }`}
          >
            Live Receipt Preview
          </button>
          <button
            type="button"
            onClick={() => setShowBarcodeScanner(true)}
            className={`flex-1 rounded-lg py-2 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition ${
              showBarcodeScanner
                ? "bg-gradient-to-r from-[#1D4ED8] to-[#0EA5E9] text-white"
                : "text-[#091E53] hover:bg-[#F5F8FC]"
            }`}
          >
            <Barcode className="h-3.5 w-3.5" />
            Scan Barcode
          </button>
        </div>

        {showBarcodeScanner ? (
          <Suspense
            fallback={
              <div className="corporate-card p-6 text-center text-xs font-semibold text-[#174EA6]">
                Loading barcode scanner...
              </div>
            }
          >
            <BarcodeScannerModal
              ownerUid={ownerUid}
              currency={currency}
              currentItems={items}
              onAddItem={handleAddScannedItem}
              onRemoveItem={removeItem}
              onOpenCatalog={onOpenCatalog}
              onClose={() => setShowBarcodeScanner(false)}
            />
          </Suspense>
        ) : (
          <div className="corporate-card p-5 bg-[#F5F8FC] space-y-3">
            <div className="flex items-center justify-between text-xs font-bold text-[#174EA6]">
              <span>LIVE RECEIPT PREVIEW</span>
              <span>
                {txType} &bull; {status}
              </span>
            </div>

            <ReceiptPreviewCard
              theme={activePreviewTheme}
              shopName={vendorShopName}
              vendorGstin={vendorGstin}
              logoSrc={vendorProfile?.logo_data}
              category={category}
              department={department}
              invoiceNumber={createdTx ? createdTx.invoice_number : invoiceNumber}
              txType={createdTx ? createdTx.type : txType}
              status={createdTx ? createdTx.status : status}
              partyName={createdTx ? createdTx.vendor_or_customer_name : partyName}
              partyEmail={createdTx ? createdTx.email : email}
              partyGstin={createdTx ? createdTx.party_gstin : partyGstin}
              currency={createdTx ? createdTx.currency : currency}
              items={createdTx ? createdTx.items : liveCalc.computedItems}
              subtotal={createdTx ? createdTx.subtotal : liveCalc.subtotal}
              tax={createdTx ? createdTx.tax : liveCalc.tax}
              discount={createdTx ? createdTx.discount : liveCalc.discount}
              totalAmount={createdTx ? createdTx.total_amount : liveCalc.total}
              upiId={vendorProfile?.upi_id}
              savedTransactionId={createdTx?.id || null}
            />
          </div>
        )}

        {createdTx && (
          <div className="corporate-card p-4 space-y-3 border-[#00C2E8]">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-[#091E53]">Saved #{createdTx.invoice_number}</span>
              <StatusBadge status={createdTx.status} />
            </div>
            {(createdTx.pdf_exists ||
              createdTx.status === "SUCCESS" ||
              (createdTx.status === "PENDING" && createdTx.type === "INCOME")) && (
              <div className="flex gap-2">
                <a
                  href={api.getPdfUrl(createdTx.id)}
                  target="_blank"
                  rel="noreferrer"
                  className="corporate-btn-primary flex-1 text-xs"
                >
                  <Download className="h-4 w-4" /> Download PDF
                </a>
                <a
                  href={`/receipt/${createdTx.id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="corporate-btn-secondary text-xs px-3"
                >
                  <ExternalLink className="h-4 w-4" /> Open Live View
                </a>
              </div>
            )}
            {createdTx.email_log && (
              <div className="rounded-lg bg-[#F5F8FC] border border-[#D5DFEA] p-2.5 text-xs space-y-1">
                <div className="font-semibold text-[#091E53]">
                  Email: {createdTx.email_log.status}
                </div>
                <div className="text-[#174EA6] break-all">{createdTx.email_log.smtp_response}</div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
