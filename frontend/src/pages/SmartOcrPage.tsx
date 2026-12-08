import React, { useState } from "react";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  FileText,
  FileUp,
  Plus,
  RefreshCw,
  ScanLine,
  Sparkles,
  Trash2,
} from "lucide-react";
import { api } from "../api/client";
import { CameraScanner } from "../components/CameraScanner";
import type {
  CurrencyCode,
  LineItemInput,
  OcrExtractResponse,
  Transaction,
  TransactionStatus,
  VendorProfile,
} from "../types";
import { CURRENCY_OPTIONS, formatMoney } from "../utils/currency";

interface SmartOcrPageProps {
  ownerUid: string;
  vendorProfile: VendorProfile | null;
  onExpenseSaved: () => Promise<void>;
  onSwitchToManual: () => void;
}

export const SmartOcrPage: React.FC<SmartOcrPageProps> = ({
  ownerUid,
  vendorProfile,
  onExpenseSaved,
  onSwitchToManual,
}) => {
  const [dragOver, setDragOver] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [showRawText, setShowRawText] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [ocrResult, setOcrResult] = useState<OcrExtractResponse | null>(null);
  const [vendorName, setVendorName] = useState("");
  const [vendorGstin, setVendorGstin] = useState("");
  const [currency, setCurrency] = useState<CurrencyCode>(vendorProfile?.default_currency || "INR");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [billDate, setBillDate] = useState("");
  const [category, setCategory] = useState("Vendors");
  const [department, setDepartment] = useState("Operations");
  const [items, setItems] = useState<LineItemInput[]>([]);
  const [tax, setTax] = useState(0);
  const [discount, setDiscount] = useState(0);
  const [status, setStatus] = useState<TransactionStatus>("SUCCESS");
  const [isPaid, setIsPaid] = useState(false);
  const [savedExpense, setSavedExpense] = useState<Transaction | null>(null);

  const processFile = async (file: File) => {
    setSelectedFile(file);
    setExtracting(true);
    setError(null);
    setSavedExpense(null);
    try {
      const res = await api.extractOcr(file);
      setOcrResult(res);
      setVendorName(res.vendor_name);
      setVendorGstin(res.vendor_gstin || "");
      setCurrency(res.currency || vendorProfile?.default_currency || "INR");
      setInvoiceNumber(res.invoice_number);
      setBillDate(res.date);
      setCategory(res.category);
      setDepartment(res.department);
      setItems(
        res.math_validation.items.map((it) => ({
          name: it.name,
          qty: it.qty,
          unit_price: it.unit_price,
        }))
      );
      setTax(res.math_validation.tax);
      setDiscount(res.math_validation.discount);
    } catch (err) {
      setError((err as Error).message);
      setOcrResult(null);
    } finally {
      setExtracting(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) processFile(file);
  };

  const handleApproveAndSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const saved = await api.approveOcrExpense({
        owner_uid: ownerUid,
        vendor_name: vendorName,
        vendor_shop_name: vendorProfile?.shop_name || null,
        vendor_gstin: vendorGstin.trim().toUpperCase() || null,
        currency,
        invoice_number: invoiceNumber,
        category,
        department,
        items,
        tax,
        discount,
        reported_total: ocrResult?.extracted_total ?? null,
        payment_date: billDate ? `${billDate}T12:00:00Z` : null,
        status,
        is_paid: isPaid,
      });
      setSavedExpense(saved);
      await onExpenseSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const liveSubtotal = items.reduce((acc, it) => acc + it.qty * it.unit_price, 0);
  const liveTotal = Math.max(0, liveSubtotal + tax - discount);

  return (
    <div className="space-y-6">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
        className={`corporate-card p-8 border-2 border-dashed transition text-center ${
          dragOver ? "border-[#00C2E8] bg-[#FFFFFF]" : "border-[#D5DFEA] bg-[#FFFFFF]"
        }`}
      >
        <div className="mx-auto h-12 w-12 rounded-2xl bg-[#091E53] text-[#00C2E8] flex items-center justify-center mb-3">
          {extracting ? <ScanLine className="h-6 w-6 animate-pulse" /> : <FileUp className="h-6 w-6" />}
        </div>
        <h2 className="text-base font-bold text-[#091E53]">
          Upload or Scan Receipt (Camera, PNG, JPG, WEBP, PDF)
        </h2>

        <div className="mt-4 flex flex-wrap justify-center gap-3">
          <label className="corporate-btn-primary cursor-pointer">
            <Sparkles className="h-4 w-4" />
            {extracting ? "Extracting..." : "Select File"}
            <input
              type="file"
              accept=".png,.jpg,.jpeg,.webp,.pdf"
              className="hidden"
              disabled={extracting}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) processFile(file);
              }}
            />
          </label>
          <button
            type="button"
            disabled={extracting}
            onClick={() => setCameraOpen((v) => !v)}
            className="corporate-btn-secondary"
          >
            <Camera className="h-4 w-4 text-[#2476D2]" />
            {cameraOpen ? "Close Camera" : "Live Camera Scan"}
          </button>
        </div>

        {selectedFile && (
          <p className="mt-3 text-xs font-medium text-[#174EA6]">
            {selectedFile.name} ({(selectedFile.size / 1024).toFixed(1)} KB)
          </p>
        )}
      </div>

      {cameraOpen && (
        <CameraScanner
          busy={extracting}
          onCapture={(capturedFile) => {
            processFile(capturedFile);
          }}
          onClose={() => setCameraOpen(false)}
        />
      )}

      {error && (
        <div className="rounded-xl border border-[#091E53] bg-[#FFFFFF] p-4 text-sm text-[#091E53] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="h-5 w-5 text-[#091E53] shrink-0 mt-0.5" />
            <div>
              <div className="font-bold">OCR Extraction Error</div>
              <div className="text-xs text-[#174EA6] mt-0.5">{error}</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {selectedFile && (
              <button
                type="button"
                onClick={() => processFile(selectedFile)}
                disabled={extracting}
                className="corporate-btn-secondary text-xs"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Retry
              </button>
            )}
            <button
              type="button"
              onClick={onSwitchToManual}
              className="corporate-btn-primary text-xs"
            >
              Manual Entry
            </button>
          </div>
        </div>
      )}

      {savedExpense && (
        <div className="rounded-xl border border-[#00C2E8] bg-[#FFFFFF] p-4 text-sm text-[#091E53] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="h-5 w-5 text-[#00C2E8]" />
            <span>
              Saved Expense <strong>#{savedExpense.invoice_number}</strong> (
              {formatMoney(savedExpense.total_amount, savedExpense.currency)})
            </span>
          </div>
          {savedExpense.pdf_exists && (
            <a
              href={`/api/transactions/${savedExpense.id}/pdf`}
              target="_blank"
              rel="noreferrer"
              className="corporate-btn-secondary text-xs"
            >
              Download PDF
            </a>
          )}
        </div>
      )}

      {ocrResult && (
        <form onSubmit={handleApproveAndSave} className="corporate-card p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D5DFEA] pb-4">
            <div className="flex items-center gap-2">
              <h3 className="text-base font-bold text-[#091E53]">Review & Approve Expense</h3>
              <span className="rounded-full bg-[#091E53] px-2.5 py-0.5 text-[11px] font-semibold text-[#00C2E8]">
                {ocrResult.model_used}
              </span>
              {ocrResult.raw_text && (
                <button
                  type="button"
                  onClick={() => setShowRawText((v) => !v)}
                  className="corporate-btn-secondary px-2.5 py-1 text-xs"
                >
                  <FileText className="h-3.5 w-3.5" />
                  {showRawText ? "Hide Scanned Text" : "View Scanned Text"}
                </button>
              )}
            </div>
            <div className="text-right text-xs">
              <div className="text-[#174EA6]">Printed Total</div>
              <div className="text-base font-bold text-[#091E53]">
                {formatMoney(ocrResult.extracted_total, currency)}
              </div>
            </div>
          </div>

          {showRawText && ocrResult.raw_text && (
            <pre className="rounded-xl border border-[#D5DFEA] bg-[#F5F8FC] p-3 text-xs text-[#091E53] max-h-48 overflow-auto whitespace-pre-wrap">
              {ocrResult.raw_text}
            </pre>
          )}

          {ocrResult.math_validation.has_discrepancy ? (
            <div className="rounded-xl border border-[#091E53] bg-[#F5F8FC] p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-sm font-bold text-[#091E53]">
                <AlertTriangle className="h-4 w-4 text-[#091E53]" />
                Python Math Discrepancy Warning
              </div>
              <ul className="text-xs text-[#174EA6] space-y-1 pl-6 list-disc">
                {ocrResult.math_validation.discrepancies.map((msg, i) => (
                  <li key={i}>{msg}</li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="rounded-xl border border-[#00C2E8] bg-[#00C2E8]/10 p-3 text-xs font-semibold text-[#091E53] flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-[#00C2E8]" />
              Line items verified against printed total (
              {formatMoney(ocrResult.math_validation.computed_total, currency)}).
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#091E53] mb-1">Vendor Name *</label>
              <input
                required
                value={vendorName}
                onChange={(e) => setVendorName(e.target.value)}
                className="corporate-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#091E53] mb-1">Vendor GSTIN</label>
              <input
                value={vendorGstin}
                onChange={(e) => setVendorGstin(e.target.value.toUpperCase())}
                maxLength={15}
                placeholder="Optional"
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
              <label className="block text-xs font-semibold text-[#091E53] mb-1">Bill Date</label>
              <input
                type="date"
                value={billDate}
                onChange={(e) => setBillDate(e.target.value)}
                className="corporate-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#091E53] mb-1">Category *</label>
              <input
                required
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="corporate-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#091E53] mb-1">Department *</label>
              <input
                required
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="corporate-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#091E53] mb-1">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as TransactionStatus)}
                className="corporate-input"
              >
                <option value="SUCCESS">SUCCESS</option>
                <option value="PENDING">PENDING</option>
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase text-[#174EA6]">Line Items</h4>
              <button
                type="button"
                onClick={() => setItems([...items, { name: "", qty: 1, unit_price: 0 }])}
                className="corporate-btn-secondary text-xs px-2.5 py-1"
              >
                <Plus className="h-3.5 w-3.5" /> Add Item
              </button>
            </div>
            {items.map((it, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <input
                  required
                  value={it.name}
                  onChange={(e) =>
                    setItems(items.map((row, i) => (i === idx ? { ...row, name: e.target.value } : row)))
                  }
                  className="corporate-input col-span-6"
                />
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={it.qty}
                  onChange={(e) =>
                    setItems(
                      items.map((row, i) => (i === idx ? { ...row, qty: Number(e.target.value) } : row))
                    )
                  }
                  className="corporate-input col-span-2"
                />
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={it.unit_price}
                  onChange={(e) =>
                    setItems(
                      items.map((row, i) =>
                        i === idx ? { ...row, unit_price: Number(e.target.value) } : row
                      )
                    )
                  }
                  className="corporate-input col-span-3"
                />
                <button
                  type="button"
                  disabled={items.length === 1}
                  onClick={() => setItems(items.filter((_, i) => i !== idx))}
                  className="col-span-1 p-2 rounded-lg border border-[#D5DFEA] text-[#174EA6] disabled:opacity-40"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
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
            <label className="flex items-center gap-2 text-sm text-[#091E53] pb-2 cursor-pointer">
              <input
                type="checkbox"
                checked={isPaid}
                onChange={(e) => setIsPaid(e.target.checked)}
                className="h-4 w-4 accent-[#2476D2]"
              />
              <span>Mark as PAID</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#D5DFEA] pt-4">
            <div className="text-sm">
              <span className="text-[#174EA6]">Total: </span>
              <span className="text-lg font-bold text-[#091E53]">
                {formatMoney(liveTotal, currency)}
              </span>
            </div>
            <button type="submit" disabled={saving} className="corporate-btn-primary px-6">
              {saving ? "Saving..." : "Approve & Save EXPENSE"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
