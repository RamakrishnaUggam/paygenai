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
  X,
} from "lucide-react";
import { api } from "../api/client";
import type { CurrencyCode, VendorProduct } from "../types";
import { formatMoney } from "../utils/currency";

interface BarcodeScannerModalProps {
  ownerUid: string;
  currency: CurrencyCode;
  onAddItem: (item: { name: string; unit_price: number; barcode?: string }) => void;
  onOpenCatalog?: () => void;
  onClose: () => void;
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
  onAddItem,
  onOpenCatalog,
  onClose,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const readerRef = useRef<BrowserMultiFormatReader | null>(null);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: "", at: 0 });

  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [manualCode, setManualCode] = useState("");
  const [catalog, setCatalog] = useState<VendorProduct[]>([]);
  const [pendingCode, setPendingCode] = useState<string | null>(null);
  const [newItemName, setNewItemName] = useState("");
  const [newItemPrice, setNewItemPrice] = useState("");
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
        onAddItem({ name: inline.name, unit_price: inline.unit_price, barcode: code });
        setNotice({
          type: "ok",
          text: `Added "${inline.name}" (${formatMoney(inline.unit_price, currency)}) from barcode.`,
        });
        setPendingCode(null);
        return;
      }

      const localMatch = catalog.find((p) => p.barcode === code);
      if (localMatch) {
        onAddItem({
          name: localMatch.name,
          unit_price: localMatch.unit_price,
          barcode: code,
        });
        setNotice({
          type: "ok",
          text: `Scanned #${code}: added "${localMatch.name}" (${formatMoney(localMatch.unit_price, currency)}).`,
        });
        setPendingCode(null);
        return;
      }

      try {
        const found = await api.lookupVendorProduct(ownerUid, code);
        onAddItem({ name: found.name, unit_price: found.unit_price, barcode: code });
        setNotice({
          type: "ok",
          text: `Scanned #${code}: added "${found.name}" (${formatMoney(found.unit_price, currency)}).`,
        });
        setPendingCode(null);
        loadCatalog();
      } catch {
        setPendingCode(code);
        setNewItemName("");
        setNewItemPrice("");
        setNotice({
          type: "ok",
          text: `Detected barcode #${code}. Enter item name & value once to save and add it.`,
        });
      }
    },
    [catalog, currency, loadCatalog, onAddItem, ownerUid]
  );

  const startCamera = useCallback(async () => {
    stopCamera();
    setCameraError(null);

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError("Camera access is not supported in this browser. Use USB/manual entry or upload a barcode image.");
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

  const handleSaveNewProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingCode) return;
    const price = parseFloat(newItemPrice);
    if (!newItemName.trim() || !Number.isFinite(price) || price < 0) {
      setNotice({ type: "err", text: "Enter a valid item name and unit price." });
      return;
    }
    setSavingProduct(true);
    try {
      const saved = await api.upsertVendorProduct({
        owner_uid: ownerUid,
        barcode: pendingCode,
        name: newItemName.trim(),
        unit_price: price,
      });
      await loadCatalog();
      onAddItem({ name: saved.name, unit_price: saved.unit_price, barcode: saved.barcode });
      setNotice({
        type: "ok",
        text: `Saved & added "${saved.name}" (${formatMoney(saved.unit_price, currency)}) — future scans auto-add!`,
      });
      setPendingCode(null);
      setNewItemName("");
      setNewItemPrice("");
    } catch (err) {
      setNotice({ type: "err", text: (err as Error).message });
    } finally {
      setSavingProduct(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#071126]/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Scan Item Barcode"
    >
      <div className="corporate-card max-w-2xl w-full max-h-[92vh] overflow-y-auto p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-[#D5DFEA] pb-3">
          <div className="flex items-center gap-2.5">
            <span className="p-2 rounded-xl bg-[#091E53] text-[#00C2E8]">
              <Barcode className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-base font-bold text-[#091E53]">Scan Item Barcode</h3>
              <p className="text-[11px] text-[#475569]">
                Point your camera at a barcode, use a USB/Bluetooth scanner, or upload a barcode image.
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
            placeholder="Scan with USB barcode gun or type barcode (e.g. 8901234567890) & press Enter"
            className="corporate-input flex-1 text-xs"
          />
          <button type="submit" className="corporate-btn-primary text-xs px-4">
            Lookup / Add
          </button>
          <label className="corporate-btn-secondary text-xs px-3 cursor-pointer">
            <ImageUp className="h-3.5 w-3.5" />
            <span>From Image</span>
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => handleImageScan(e.target.files?.[0])}
            />
          </label>
        </form>

        {notice && (
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-center gap-2 ${
              notice.type === "ok"
                ? "border-[#00C2E8] bg-[#F5F8FC] text-[#091E53]"
                : "border-red-400/60 bg-red-500/10 text-red-700 dark:text-red-300"
            }`}
          >
            <CheckCircle2 className="h-4 w-4 text-[#00C2E8] shrink-0" />
            <span>{notice.text}</span>
          </div>
        )}

        {/* Register Unknown Scanned Barcode Once */}
        {pendingCode && (
          <form
            onSubmit={handleSaveNewProduct}
            className="rounded-xl border border-[#2476D2] bg-[#F5F8FC] p-4 space-y-3"
          >
            <div className="flex items-center justify-between text-xs font-bold text-[#091E53]">
              <span>New Barcode Detected: #{pendingCode}</span>
              <button
                type="button"
                onClick={() => setPendingCode(null)}
                className="text-[#174EA6] hover:underline"
              >
                Cancel
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <div className="sm:col-span-6">
                <input
                  required
                  value={newItemName}
                  onChange={(e) => setNewItemName(e.target.value)}
                  placeholder="Item Name (e.g. Wireless Mouse)"
                  className="corporate-input text-xs"
                />
              </div>
              <div className="sm:col-span-3">
                <input
                  required
                  type="number"
                  step="0.01"
                  min="0"
                  value={newItemPrice}
                  onChange={(e) => setNewItemPrice(e.target.value)}
                  placeholder={`Price (${currency})`}
                  className="corporate-input text-xs"
                />
              </div>
              <div className="sm:col-span-3">
                <button
                  type="submit"
                  disabled={savingProduct}
                  className="corporate-btn-primary w-full text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {savingProduct ? "Saving..." : "Save & Add"}
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Live Camera View */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[#174EA6] flex items-center gap-1.5">
              <Camera className="h-3.5 w-3.5" />
              {cameraActive ? "Live Barcode Camera Active" : "Camera Preview"}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setFacingMode((prev) => (prev === "environment" ? "user" : "environment"))
                }
                className="corporate-btn-secondary text-xs px-2.5 py-1"
              >
                <SwitchCamera className="h-3.5 w-3.5" /> Flip Camera
              </button>
              <button
                type="button"
                onClick={() => startCamera()}
                className="corporate-btn-secondary text-xs px-2.5 py-1"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Restart
              </button>
            </div>
          </div>

          {cameraError ? (
            <div className="rounded-xl border border-[#D5DFEA] bg-[#F5F8FC] p-5 text-center text-xs text-[#475569]">
              {cameraError}
            </div>
          ) : (
            <div className="relative rounded-xl overflow-hidden bg-black aspect-video border border-[#D5DFEA]">
              <video
                ref={videoRef}
                muted
                playsInline
                className="w-full h-full object-cover"
              />
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="w-3/4 h-24 border-2 border-[#00C2E8] rounded-lg shadow-[0_0_0_9999px_rgba(7,17,38,0.35)]" />
              </div>
            </div>
          )}
        </div>

        {/* Saved Barcode Quick-Tap Catalog */}
        <div className="space-y-2 pt-2 border-t border-[#D5DFEA]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase text-[#174EA6]">
              Saved Barcode Catalog ({catalog.length})
            </span>
            {onOpenCatalog && (
              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  onClose();
                  onOpenCatalog();
                }}
                className="text-xs font-semibold text-[#2476D2] hover:underline"
              >
                Bulk CSV/Excel Import & Edit Prices &rarr;
              </button>
            )}
          </div>
          {catalog.length > 0 && (
            <div className="flex flex-wrap gap-2 max-h-32 overflow-y-auto">
              {catalog.map((prod) => (
                <button
                  key={prod.id}
                  type="button"
                  onClick={() => {
                    onAddItem({
                      name: prod.name,
                      unit_price: prod.unit_price,
                      barcode: prod.barcode,
                    });
                    setNotice({
                      type: "ok",
                      text: `Added "${prod.name}" (${formatMoney(prod.unit_price, currency)}).`,
                    });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#D5DFEA] bg-[#F5F8FC] px-2.5 py-1.5 text-xs font-semibold text-[#091E53] hover:border-[#00C2E8] transition"
                >
                  <Plus className="h-3 w-3 text-[#2476D2]" />
                  <span>{prod.name}</span>
                  <span className="text-[#174EA6]">
                    ({formatMoney(prod.unit_price, currency)})
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
