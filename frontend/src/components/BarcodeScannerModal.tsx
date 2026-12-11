import React, { useCallback, useEffect, useRef, useState } from "react";
import { BrowserMultiFormatReader, type IScannerControls } from "@zxing/browser";
import {
  Barcode,
  Camera,
  CheckCircle2,
  ImageUp,
  Plus,
  RefreshCw,
  SwitchCamera,
  Trash2,
  X,
} from "lucide-react";
import { api } from "../api/client";
import type { CurrencyCode, VendorProduct } from "../types";
import { formatMoney } from "../utils/currency";

export interface ScannedItemPreview {
  name: string;
  qty: string;
  unit_price: string;
}

interface BarcodeScannerModalProps {
  ownerUid: string;
  currency: CurrencyCode;
  currentItems: ScannedItemPreview[];
  onAddItem: (item: { name: string; qty: number; unit_price: number; barcode?: string }) => void;
  onRemoveItem: (idx: number) => void;
  onOpenCatalog?: () => void;
  onClose: () => void;
}

interface ScannedDraft {
  barcode: string;
  name: string;
  unit_price: string;
  qty: string;
  isNew: boolean;
}

function parseInlineBarcodePayload(raw: string): { name: string; unit_price: number } | null {
  const trimmed = raw.trim();
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      const obj = JSON.parse(trimmed);
      const name = String(obj.name || obj.item || obj.title || "").trim();
      const price = Number(obj.price ?? obj.unit_price ?? obj.amount ?? 0);
      if (name && Number.isFinite(price) && price >= 0) {
        return { name, unit_price: price };
      }
    } catch {
      // ignore invalid JSON
    }
  }
  if (trimmed.includes("|")) {
    const [left, right] = trimmed.split("|", 2);
    const price = Number((right || "").trim());
    if (left.trim() && Number.isFinite(price) && price >= 0) {
      return { name: left.trim(), unit_price: price };
    }
  }
  return null;
}

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  ownerUid,
  currency,
  currentItems,
  onAddItem,
  onRemoveItem,
  onOpenCatalog,
  onClose,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const readerRef = useRef<BrowserMultiFormatReader | null>(null);
  const qtyInputRef = useRef<HTMLInputElement | null>(null);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: "", at: 0 });

  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [manualCode, setManualCode] = useState("");
  const [catalog, setCatalog] = useState<VendorProduct[]>([]);
  const [scannedDraft, setScannedDraft] = useState<ScannedDraft | null>(null);
  const [savingProduct, setSavingProduct] = useState(false);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const loadCatalog = useCallback(async () => {
    try {
      const list = await api.listVendorProducts(ownerUid);
      setCatalog(list);
    } catch {
      // ignore catalog load failure
    }
  }, [ownerUid]);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    if (scannedDraft && qtyInputRef.current) {
      qtyInputRef.current.focus();
      qtyInputRef.current.select();
    }
  }, [scannedDraft]);

  const stopCamera = useCallback(() => {
    if (controlsRef.current) {
      try {
        controlsRef.current.stop();
      } catch {
        // ignore stop errors
      }
      controlsRef.current = null;
    }
    setCameraActive(false);
  }, []);

  const handleDetectedBarcode = useCallback(
    async (rawCode: string) => {
      const code = rawCode.trim();
      if (!code) return;

      const now = Date.now();
      if (lastScanRef.current.code === code && now - lastScanRef.current.at < 1600) {
        return;
      }
      lastScanRef.current = { code, at: now };

      const inline = parseInlineBarcodePayload(code);
      if (inline) {
        setScannedDraft({
          barcode: code,
          name: inline.name,
          unit_price: String(inline.unit_price),
          qty: "",
          isNew: false,
        });
        setNotice({
          type: "ok",
          text: `Scanned "${inline.name}" (${formatMoney(inline.unit_price, currency)}). Enter quantity below.`,
        });
        return;
      }

      const localMatch = catalog.find((p) => p.barcode === code);
      if (localMatch) {
        setScannedDraft({
          barcode: code,
          name: localMatch.name,
          unit_price: String(localMatch.unit_price),
          qty: "",
          isNew: false,
        });
        setNotice({
          type: "ok",
          text: `Scanned #${code}: "${localMatch.name}" (${formatMoney(localMatch.unit_price, currency)}). Enter quantity below.`,
        });
        return;
      }

      try {
        const found = await api.lookupVendorProduct(ownerUid, code);
        setScannedDraft({
          barcode: code,
          name: found.name,
          unit_price: String(found.unit_price),
          qty: "",
          isNew: false,
        });
        setNotice({
          type: "ok",
          text: `Scanned #${code}: "${found.name}" (${formatMoney(found.unit_price, currency)}). Enter quantity below.`,
        });
        loadCatalog();
      } catch {
        setScannedDraft({
          barcode: code,
          name: "",
          unit_price: "",
          qty: "",
          isNew: true,
        });
        setNotice({
          type: "ok",
          text: `New barcode #${code} detected. Enter name, value & quantity to save and add.`,
        });
      }
    },
    [catalog, currency, loadCatalog, ownerUid]
  );

  const startCamera = useCallback(async () => {
    stopCamera();
    setCameraError(null);

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        "Camera access is not supported in this browser. Use USB/manual entry or upload a barcode image."
      );
      return;
    }

    try {
      const reader = new BrowserMultiFormatReader();
      readerRef.current = reader;
      if (!videoRef.current) return;

      const controls = await reader.decodeFromConstraints(
        {
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        },
        videoRef.current,
        (result) => {
          if (result) {
            handleDetectedBarcode(result.getText());
          }
        }
      );
      controlsRef.current = controls;
      setCameraActive(true);
    } catch (err) {
      setCameraError(
        `Camera unavailable: ${(err as Error)?.message || "permission denied"}. Use USB scanner, manual entry, or image upload.`
      );
    }
  }, [facingMode, handleDetectedBarcode, stopCamera]);

  useEffect(() => {
    startCamera();
    return () => {
      stopCamera();
    };
  }, [startCamera, stopCamera]);

  const handleImageScan = async (file: File | undefined) => {
    if (!file) return;
    setNotice(null);
    const objUrl = URL.createObjectURL(file);
    try {
      const reader = readerRef.current || new BrowserMultiFormatReader();
      const res = await reader.decodeFromImageUrl(objUrl);
      await handleDetectedBarcode(res.getText());
    } catch {
      setNotice({
        type: "err",
        text: "Could not read a barcode from that image. Try a clearer photo or enter the barcode manually.",
      });
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  };

  const handleConfirmAddItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scannedDraft) return;
    const price = parseFloat(scannedDraft.unit_price);
    const qty = parseFloat(scannedDraft.qty);
    if (!scannedDraft.name.trim() || !Number.isFinite(price) || price < 0 || !Number.isFinite(qty) || qty <= 0) {
      setNotice({ type: "err", text: "Enter a valid item name, price, and quantity (> 0)." });
      return;
    }

    setSavingProduct(true);
    try {
      if (scannedDraft.isNew) {
        await api.upsertVendorProduct({
          owner_uid: ownerUid,
          barcode: scannedDraft.barcode,
          name: scannedDraft.name.trim(),
          unit_price: price,
        });
        await loadCatalog();
      }
      onAddItem({
        name: scannedDraft.name.trim(),
        qty,
        unit_price: price,
        barcode: scannedDraft.barcode,
      });
      setNotice({
        type: "ok",
        text: `Added ${qty} x "${scannedDraft.name.trim()}" (${formatMoney(price * qty, currency)}) to receipt.`,
      });
      setScannedDraft(null);
    } catch (err) {
      setNotice({ type: "err", text: (err as Error).message });
    } finally {
      setSavingProduct(false);
    }
  };

  const visibleReceiptItems = currentItems
    .map((item, idx) => ({ item, idx }))
    .filter(
      ({ item }) =>
        item.name.trim() !== "" || item.qty.trim() !== "" || item.unit_price.trim() !== ""
    );

  return (
    <div className="corporate-card p-5 space-y-4">
      <div className="flex items-center justify-between border-b border-[#D5DFEA] pb-3">
        <div className="flex items-center gap-2.5">
          <span className="p-2 rounded-xl bg-[#091E53] text-[#00C2E8]">
            <Barcode className="h-4 w-4" />
          </span>
          <div>
            <h3 className="text-sm font-bold text-[#091E53]">Barcode Scanner</h3>
            <p className="text-[11px] text-[#475569]">
              Scan item &rarr; enter quantity &rarr; view live list
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            stopCamera();
            onClose();
          }}
          className="rounded-lg p-1.5 text-[#174EA6] hover:bg-[#F5F8FC]"
          aria-label="Close barcode scanner"
          title="Back to Live Receipt Preview"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* USB / Manual Barcode Gun Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (manualCode.trim()) {
            handleDetectedBarcode(manualCode);
            setManualCode("");
          }
        }}
        className="flex flex-wrap gap-2"
      >
        <input
          autoFocus
          value={manualCode}
          onChange={(e) => setManualCode(e.target.value)}
          placeholder="Scan USB barcode or enter code"
          className="corporate-input flex-1 min-w-[160px] text-xs"
        />
        <button type="submit" className="corporate-btn-primary text-xs px-3 py-1.5">
          Scan
        </button>
        <label className="corporate-btn-secondary text-xs px-2.5 py-1.5 cursor-pointer" title="Scan barcode from image">
          <ImageUp className="h-3.5 w-3.5" />
          <input
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              handleImageScan(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
      </form>

      {notice && (
        <div
          className={`rounded-xl border px-3 py-2 text-xs flex items-center gap-2 ${
            notice.type === "ok"
              ? "border-[#00C2E8] bg-[#F5F8FC] text-[#091E53]"
              : "border-red-400/60 bg-red-500/10 text-red-700 dark:text-red-300"
          }`}
        >
          <CheckCircle2 className="h-3.5 w-3.5 text-[#00C2E8] shrink-0" />
          <span>{notice.text}</span>
        </div>
      )}

      {/* Scanned Item Quantity Prompt */}
      {scannedDraft && (
        <form
          onSubmit={handleConfirmAddItem}
          className="rounded-xl border-2 border-[#00C2E8] bg-[#F5F8FC] p-3.5 space-y-2.5"
        >
          <div className="flex items-center justify-between text-xs font-bold text-[#091E53]">
            <span>
              {scannedDraft.isNew ? "New Barcode" : "Scanned Item"}: #{scannedDraft.barcode}
            </span>
            <button
              type="button"
              onClick={() => setScannedDraft(null)}
              className="text-[#174EA6] hover:underline"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-12 gap-2">
            <div className="col-span-12">
              <label className="block text-[10px] font-bold uppercase text-[#174EA6] mb-0.5">
                Item Name *
              </label>
              <input
                required
                value={scannedDraft.name}
                onChange={(e) => setScannedDraft({ ...scannedDraft, name: e.target.value })}
                placeholder="Item Name"
                className="corporate-input text-xs py-1.5"
              />
            </div>
            <div className="col-span-6">
              <label className="block text-[10px] font-bold uppercase text-[#174EA6] mb-0.5">
                Unit Price ({currency}) *
              </label>
              <input
                required
                type="number"
                step="0.01"
                min="0"
                value={scannedDraft.unit_price}
                onChange={(e) => setScannedDraft({ ...scannedDraft, unit_price: e.target.value })}
                placeholder="0.00"
                className="corporate-input text-xs py-1.5"
              />
            </div>
            <div className="col-span-6">
              <label className="block text-[10px] font-bold uppercase text-[#174EA6] mb-0.5">
                Enter Quantity *
              </label>
              <input
                ref={qtyInputRef}
                required
                type="number"
                step="0.01"
                min="0.01"
                value={scannedDraft.qty}
                onChange={(e) => setScannedDraft({ ...scannedDraft, qty: e.target.value })}
                placeholder="Qty"
                className="corporate-input text-xs py-1.5 font-bold"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={savingProduct}
            className="corporate-btn-primary w-full text-xs py-2"
          >
            <Plus className="h-3.5 w-3.5" />
            {savingProduct
              ? "Saving..."
              : scannedDraft.isNew
              ? "Save to Catalog & Add to Receipt"
              : "Add to Receipt"}
          </button>
        </form>
      )}

      {/* Live Camera View */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-[#174EA6] flex items-center gap-1.5">
            <Camera className="h-3.5 w-3.5" />
            {cameraActive ? "Camera Active" : "Camera"}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                setFacingMode((prev) => (prev === "environment" ? "user" : "environment"))
              }
              className="corporate-btn-secondary text-[11px] px-2 py-1"
            >
              <SwitchCamera className="h-3 w-3" /> Flip
            </button>
            <button
              type="button"
              onClick={() => startCamera()}
              className="corporate-btn-secondary text-[11px] px-2 py-1"
            >
              <RefreshCw className="h-3 w-3" /> Restart
            </button>
          </div>
        </div>

        {cameraError ? (
          <div className="rounded-xl border border-[#D5DFEA] bg-[#F5F8FC] p-4 text-center text-xs text-[#475569]">
            {cameraError}
          </div>
        ) : (
          <div className="relative rounded-xl overflow-hidden bg-black aspect-video border border-[#D5DFEA]">
            <video ref={videoRef} muted playsInline className="w-full h-full object-cover" />
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="w-4/5 h-20 border-2 border-[#00C2E8] rounded-lg shadow-[0_0_0_9999px_rgba(7,17,38,0.35)]" />
            </div>
          </div>
        )}
      </div>

      {/* Live Scanned Items List on Receipt */}
      <div className="space-y-2 pt-2 border-t border-[#D5DFEA]">
        <div className="flex items-center justify-between text-xs">
          <span className="font-bold uppercase text-[#174EA6]">
            Receipt Items List ({visibleReceiptItems.length})
          </span>
        </div>
        {visibleReceiptItems.length === 0 ? (
          <p className="text-xs text-[#475569]">
            No items added yet. Scan a barcode above to add items.
          </p>
        ) : (
          <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
            {visibleReceiptItems.map(({ item, idx }) => {
              const qtyNum = parseFloat(item.qty) || 0;
              const priceNum = parseFloat(item.unit_price) || 0;
              return (
                <div
                  key={idx}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[#D5DFEA] bg-[#F5F8FC] px-2.5 py-1.5 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-[#091E53] truncate">
                      {item.name || `Item #${idx + 1}`}
                    </div>
                    <div className="text-[11px] text-[#174EA6]">
                      {qtyNum || 0} &times; {formatMoney(priceNum, currency)} ={" "}
                      <strong>{formatMoney(qtyNum * priceNum, currency)}</strong>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveItem(idx)}
                    className="p-1.5 rounded-md border border-[#D5DFEA] bg-white text-[#174EA6] hover:text-red-500 transition shrink-0"
                    title="Delete item"
                    aria-label={`Delete ${item.name || "item"}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Saved Barcode Quick-Tap Catalog */}
      <div className="space-y-2 pt-2 border-t border-[#D5DFEA]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold uppercase text-[#174EA6]">
            Catalog Quick-Select ({catalog.length})
          </span>
          {onOpenCatalog && (
            <button
              type="button"
              onClick={() => {
                stopCamera();
                onClose();
                onOpenCatalog();
              }}
              className="text-[11px] font-semibold text-[#2476D2] hover:underline"
            >
              Bulk Import / Edit Prices &rarr;
            </button>
          )}
        </div>
        {catalog.length > 0 && (
          <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
            {catalog.map((prod) => (
              <button
                key={prod.id}
                type="button"
                onClick={() => {
                  setScannedDraft({
                    barcode: prod.barcode,
                    name: prod.name,
                    unit_price: String(prod.unit_price),
                    qty: "",
                    isNew: false,
                  });
                  setNotice({
                    type: "ok",
                    text: `Selected "${prod.name}" (${formatMoney(prod.unit_price, currency)}). Enter quantity.`,
                  });
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-[#D5DFEA] bg-[#F5F8FC] px-2 py-1 text-[11px] font-semibold text-[#091E53] hover:border-[#00C2E8] transition"
              >
                <Plus className="h-3 w-3 text-[#2476D2]" />
                <span>{prod.name}</span>
                <span className="text-[#174EA6]">({formatMoney(prod.unit_price, currency)})</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
