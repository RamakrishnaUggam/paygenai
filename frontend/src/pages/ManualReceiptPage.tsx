import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  Calculator,
  CheckCircle2,
  Download,
  ExternalLink,
  Plus,
  QrCode,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { api } from "../api/client";
import { StatusBadge } from "../components/StatusBadge";
import type {
  CurrencyCode,
  LineItemInput,
  MathValidationResult,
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
  onCreated: () => Promise<void>;
}

export const ManualReceiptPage: React.FC<ManualReceiptPageProps> = ({
  ownerUid,
  vendorProfile,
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
  const [tax, setTax] = useState<number>(0);
  const [discount, setDiscount] = useState<number>(0);
  const [reportedTotal, setReportedTotal] = useState<string>("");
  const [autoSendEmail, setAutoSendEmail] = useState(true);
  const [items, setItems] = useState<LineItemInput[]>([
    { name: "Product / Service", qty: 1, unit_price: 1000 },
  ]);

  const [mathCheck, setMathCheck] = useState<MathValidationResult | null>(null);
  const [createdTx, setCreatedTx] = useState<Transaction | null>(null);
  const [savedDesigns, setSavedDesigns] = useState<SavedDesign[]>([]);
  const [selectedDesignId, setSelectedDesignId] = useState<number | "">("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .listSavedDesigns(ownerUid)
      .then((list) => {
        setSavedDesigns(list);
        const def = list.find((d) => d.is_default);
        if (def) setSelectedDesignId(def.id);
      })
      .catch(() => {
        // ignore
      });
  }, [ownerUid]);

  useEffect(() => {
    if (vendorProfile) {
      setVendorShopName(vendorProfile.shop_name);
      setVendorGstin(vendorProfile.gstin || "");
      setCurrency(vendorProfile.default_currency);
    }
  }, [vendorProfile]);

  const addItem = () => setItems([...items, { name: "", qty: 1, unit_price: 0 }]);
  const removeItem = (idx: number) => {
    if (items.length > 1) setItems(items.filter((_, i) => i !== idx));
  };
  const updateItem = (idx: number, patch: Partial<LineItemInput>) => {
    setItems(items.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
  };

  const handleRunPythonMathCheck = async () => {
    setError(null);
    try {
      const res = await api.validateMath({
        items,
        tax,
        discount,
        reported_total: reportedTotal.trim() ? Number(reportedTotal) : null,
      });
      setMathCheck(res);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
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
        items,
        tax,
        discount,
        reported_total: reportedTotal.trim() ? Number(reportedTotal) : null,
        is_paid: status === "SUCCESS",
        auto_send_email: autoSendEmail,
        saved_design_id: selectedDesignId === "" ? null : Number(selectedDesignId),
      });
      setCreatedTx(created);
      if (created.math_validation) setMathCheck(created.math_validation);
      setInvoiceNumber(`INV-${Date.now().toString().slice(-6)}`);
      await onCreated();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
      <form onSubmit={handleSubmit} className="xl:col-span-2 corporate-card p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#D5DFEA]">
          <h2 className="text-lg font-bold text-[#091E53]">Create Receipt</h2>
          <div className="flex rounded-lg border border-[#D5DFEA] overflow-hidden text-xs font-bold">
            <button
              type="button"
              onClick={() => setTxType("INCOME")}
              className={`px-3.5 py-2 ${
                txType === "INCOME"
                  ? "bg-[#091E53] text-[#FFFFFF]"
                  : "bg-[#FFFFFF] text-[#091E53] hover:bg-[#F5F8FC]"
              }`}
            >
              INCOME
            </button>
            <button
              type="button"
              onClick={() => setTxType("EXPENSE")}
              className={`px-3.5 py-2 ${
                txType === "EXPENSE"
                  ? "bg-[#091E53] text-[#FFFFFF]"
                  : "bg-[#FFFFFF] text-[#091E53] hover:bg-[#F5F8FC]"
              }`}
            >
              EXPENSE
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-[#091E53] bg-[#F5F8FC] px-4 py-3 text-sm text-[#091E53] flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-[#091E53] shrink-0" />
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
              {selectedDesignId !== "" && (
                <div className="flex items-center gap-1">
                  {(() => {
                    const sd = savedDesigns.find((d) => d.id === selectedDesignId);
                    if (!sd) return null;
                    return (
                      <>
                        <span
                          className="h-3.5 w-3.5 rounded-full border border-white/60"
                          style={{ backgroundColor: sd.theme_config.primary_color }}
                        />
                        <span
                          className="h-3.5 w-3.5 rounded-full border border-white/60"
                          style={{ backgroundColor: sd.theme_config.secondary_color }}
                        />
                        <span
                          className="h-3.5 w-3.5 rounded-full border border-white/60"
                          style={{ backgroundColor: sd.theme_config.accent_color }}
                        />
                      </>
                    );
                  })()}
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
                        ? "border-[#2476D2] bg-[#2476D2]/10 text-[#091E53]"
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

        {/* Line Items */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#091E53]">Line Items</h3>
            <button type="button" onClick={addItem} className="corporate-btn-secondary text-xs px-3 py-1.5">
              <Plus className="h-3.5 w-3.5" /> Add Line Item
            </button>
          </div>

          <div className="space-y-2.5">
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
                <div className="col-span-4 sm:col-span-2">
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={item.qty}
                    onChange={(e) => updateItem(idx, { qty: Number(e.target.value) })}
                    className="corporate-input"
                  />
                </div>
                <div className="col-span-6 sm:col-span-3">
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={item.unit_price}
                    onChange={(e) => updateItem(idx, { unit_price: Number(e.target.value) })}
                    className="corporate-input"
                  />
                </div>
                <div className="col-span-2 sm:col-span-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() => removeItem(idx)}
                    disabled={items.length === 1}
                    className="p-2 rounded-lg border border-[#D5DFEA] bg-[#FFFFFF] text-[#174EA6] hover:text-[#091E53] disabled:opacity-40"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#091E53] mb-1">
              Tax / GST ({currency})
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={tax}
              onChange={(e) => setTax(Number(e.target.value))}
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
              value={discount}
              onChange={(e) => setDiscount(Number(e.target.value))}
              className="corporate-input"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#091E53] mb-1">
              Reported Total Check
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={reportedTotal}
              onChange={(e) => setReportedTotal(e.target.value)}
              placeholder="Optional"
              className="corporate-input"
            />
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
            <span>Auto-send Gmail SMTP receipt on SUCCESS</span>
          </label>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[#D5DFEA]">
          <button type="button" onClick={handleRunPythonMathCheck} className="corporate-btn-secondary">
            <Calculator className="h-4 w-4 text-[#2476D2]" />
            Verify Math
          </button>
          <button type="submit" disabled={submitting} className="corporate-btn-primary px-6">
            {submitting ? "Processing..." : `Save ${txType}`}
          </button>
        </div>
      </form>

      <div className="space-y-4">
        <div className="corporate-card p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-[#D5DFEA] pb-3">
            <ShieldCheck className="h-5 w-5 text-[#00C2E8]" />
            <h3 className="text-sm font-bold text-[#091E53]">Python Math Verification</h3>
          </div>

          {mathCheck ? (
            <div className="space-y-3 text-sm">
              <div className="flex justify-between">
                <span className="text-[#174EA6]">Subtotal</span>
                <span className="font-semibold">
                  {formatMoney(mathCheck.computed_subtotal, currency)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#174EA6]">Tax / GST</span>
                <span className="font-semibold">{formatMoney(mathCheck.tax, currency)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#174EA6]">Discount</span>
                <span className="font-semibold">-{formatMoney(mathCheck.discount, currency)}</span>
              </div>
              <div className="flex justify-between border-t border-[#D5DFEA] pt-2 text-base font-bold text-[#091E53]">
                <span>Verified Total</span>
                <span>{formatMoney(mathCheck.computed_total, currency)}</span>
              </div>

              {mathCheck.has_discrepancy ? (
                <div className="rounded-lg border border-[#091E53] bg-[#F5F8FC] p-3 text-xs space-y-1">
                  <div className="font-bold text-[#091E53]">Discrepancy Detected:</div>
                  {mathCheck.discrepancies.map((d, i) => (
                    <div key={i} className="text-[#174EA6]">
                      &bull; {d}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-lg border border-[#00C2E8] bg-[#00C2E8]/10 p-3 text-xs font-semibold text-[#091E53] flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-[#00C2E8]" />
                  Totals verified cleanly.
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-[#174EA6]">Run Verify Math or save to view totals.</p>
          )}
        </div>

        {createdTx && (
          <div className="corporate-card p-5 space-y-3 border-[#00C2E8]">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-[#091E53]">Saved #{createdTx.invoice_number}</span>
              <StatusBadge status={createdTx.status} />
            </div>
            <p className="text-xs text-[#174EA6]">
              {createdTx.type} &bull; {createdTx.vendor_or_customer_name} &bull;{" "}
              {formatMoney(createdTx.total_amount, createdTx.currency)}
            </p>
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
                  <ExternalLink className="h-4 w-4" /> View
                </a>
              </div>
            )}

            {createdTx.status === "PENDING" && createdTx.type === "INCOME" && (
              <div className="rounded-xl border border-[#D5DFEA] bg-[#F5F8FC] p-3 text-center space-y-1.5">
                {vendorProfile?.upi_id ? (
                  <>
                    <img
                      src={api.getPublicQrUrl(createdTx.id)}
                      alt={`UPI Scan-to-Pay QR for #${createdTx.invoice_number}`}
                      className="h-28 w-28 mx-auto rounded-lg bg-white p-1 border border-[#D5DFEA]"
                    />
                    <div className="flex items-center justify-center gap-1 text-xs font-bold text-[#174EA6]">
                      <QrCode className="h-3.5 w-3.5" />
                      <span>Scan to Pay via UPI</span>
                    </div>
                    <div className="text-[11px] text-[#475569]">
                      {formatMoney(createdTx.total_amount, createdTx.currency)} &bull; Invoice #
                      {createdTx.invoice_number}
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-[#475569]">
                    Set your <strong>UPI ID</strong> in <strong>Vendor Profile</strong> to generate a Scan-to-Pay QR on pending bills.
                  </p>
                )}
              </div>
            )}
            {createdTx.email_log && (
              <div className="rounded-lg bg-[#F5F8FC] border border-[#D5DFEA] p-2.5 text-xs space-y-1">
                <div className="font-semibold text-[#091E53]">
                  SMTP: {createdTx.email_log.status}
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
