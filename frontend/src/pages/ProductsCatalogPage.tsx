import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Barcode,
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { api } from "../api/client";
import type { CurrencyCode, VendorProduct, VendorProductImportResult } from "../types";
import { formatMoney } from "../utils/currency";

interface ProductsCatalogPageProps {
  ownerUid: string;
  currency: CurrencyCode;
}

export const ProductsCatalogPage: React.FC<ProductsCatalogPageProps> = ({
  ownerUid,
  currency,
}) => {
  const [products, setProducts] = useState<VendorProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");

  // Add single product form
  const [newBarcode, setNewBarcode] = useState("");
  const [newName, setNewName] = useState("");
  const [newPrice, setNewPrice] = useState("");
  const [adding, setAdding] = useState(false);

  // Bulk CSV/Excel import
  const [importing, setImporting] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [importResult, setImportResult] = useState<VendorProductImportResult | null>(null);

  // Inline row editing
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editBarcode, setEditBarcode] = useState("");
  const [editName, setEditName] = useState("");
  const [editPrice, setEditPrice] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.listVendorProducts(ownerUid);
      setProducts(list);
    } catch (err) {
      setFeedback({ type: "err", text: (err as Error).message });
    } finally {
      setLoading(false);
    }
  }, [ownerUid]);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.barcode.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        String(p.unit_price).includes(q)
    );
  }, [products, searchQuery]);

  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const priceNum = parseFloat(newPrice);
    if (!newBarcode.trim() || !newName.trim() || !Number.isFinite(priceNum) || priceNum < 0) {
      setFeedback({ type: "err", text: "Enter a valid barcode, item name, and unit price." });
      return;
    }
    setAdding(true);
    setFeedback(null);
    try {
      const saved = await api.upsertVendorProduct({
        owner_uid: ownerUid,
        barcode: newBarcode.trim(),
        name: newName.trim(),
        unit_price: priceNum,
      });
      setNewBarcode("");
      setNewName("");
      setNewPrice("");
      setFeedback({
        type: "ok",
        text: `Saved "${saved.name}" (#${saved.barcode}) at ${formatMoney(saved.unit_price, currency)}.`,
      });
      await loadProducts();
    } catch (err) {
      setFeedback({ type: "err", text: (err as Error).message });
    } finally {
      setAdding(false);
    }
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    setImporting(true);
    setFeedback(null);
    setImportResult(null);
    try {
      const res = await api.importVendorProducts(ownerUid, file);
      setImportResult(res);
      setFeedback({
        type: "ok",
        text: `Imported spreadsheet: ${res.created} added, ${res.updated} updated, ${res.skipped} skipped.`,
      });
      await loadProducts();
    } catch (err) {
      setFeedback({ type: "err", text: (err as Error).message });
    } finally {
      setImporting(false);
    }
  };

  const startEditing = (prod: VendorProduct) => {
    setEditingId(prod.id);
    setEditBarcode(prod.barcode);
    setEditName(prod.name);
    setEditPrice(String(prod.unit_price));
  };

  const cancelEditing = () => {
    setEditingId(null);
    setEditBarcode("");
    setEditName("");
    setEditPrice("");
  };

  const handleSaveEdit = async (productId: number) => {
    const priceNum = parseFloat(editPrice);
    if (!editBarcode.trim() || !editName.trim() || !Number.isFinite(priceNum) || priceNum < 0) {
      setFeedback({ type: "err", text: "Barcode, name, and valid price are required." });
      return;
    }
    setSavingEdit(true);
    setFeedback(null);
    try {
      const updated = await api.updateVendorProduct(productId, {
        barcode: editBarcode.trim(),
        name: editName.trim(),
        unit_price: priceNum,
      });
      setProducts((prev) => prev.map((p) => (p.id === productId ? updated : p)));
      cancelEditing();
      setFeedback({
        type: "ok",
        text: `Updated "${updated.name}" price to ${formatMoney(updated.unit_price, currency)}.`,
      });
    } catch (err) {
      setFeedback({ type: "err", text: (err as Error).message });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async (prod: VendorProduct) => {
    setFeedback(null);
    try {
      await api.deleteVendorProduct(prod.id);
      setProducts((prev) => prev.filter((p) => p.id !== prod.id));
      setFeedback({ type: "ok", text: `Deleted "${prod.name}" (#${prod.barcode}).` });
    } catch (err) {
      setFeedback({ type: "err", text: (err as Error).message });
    }
  };

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-semibold flex items-center justify-between gap-2 ${
            feedback.type === "ok"
              ? "border-[#00C2E8] bg-[#FFFFFF] text-[#091E53]"
              : "border-red-400/60 bg-red-500/10 text-red-700 dark:text-red-300"
          }`}
        >
          <span className="flex items-center gap-2">
            {feedback.type === "ok" ? (
              <CheckCircle2 className="h-4 w-4 text-[#00C2E8] shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-[#174EA6] hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Top Row: Bulk CSV/Excel Import + Add Single Barcode Item */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Bulk CSV / Excel Import Card */}
        <div className="lg:col-span-6 corporate-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D5DFEA] pb-3">
            <div className="flex items-center gap-2.5">
              <span className="p-2 rounded-xl bg-[#091E53] text-[#00C2E8]">
                <FileSpreadsheet className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-base font-bold text-[#091E53]">Bulk CSV / Excel Import</h2>
                <p className="text-[11px] text-[#475569]">
                  Upload <code>.csv</code> or <code>.xlsx</code> with columns{" "}
                  <code>barcode, name, unit_price</code>
                </p>
              </div>
            </div>
            <a
              href={api.getProductsTemplateUrl()}
              download="paygen_barcode_catalog_template.csv"
              className="corporate-btn-secondary text-xs px-3 py-1.5"
            >
              <Download className="h-3.5 w-3.5" /> Template CSV
            </a>
          </div>

          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              handleImportFile(e.dataTransfer.files?.[0]);
            }}
            className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-6 text-center cursor-pointer transition ${
              dragOver
                ? "border-[#00C2E8] bg-[#00C2E8]/10"
                : "border-[#D5DFEA] bg-[#F5F8FC] hover:border-[#2476D2]"
            }`}
          >
            <Upload className="h-7 w-7 text-[#2476D2] mb-2" />
            <div className="text-xs font-bold text-[#091E53]">
              {importing
                ? "Importing products into PostgreSQL..."
                : "Drop CSV or Excel (.xlsx) file here, or click to browse"}
            </div>
            <div className="text-[11px] text-[#475569] mt-1">
              Existing barcodes automatically update to the new price; new barcodes are inserted.
            </div>
            <input
              type="file"
              accept=".csv,.xlsx,.xlsm"
              disabled={importing}
              className="hidden"
              onChange={(e) => {
                handleImportFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>

          {importResult && importResult.errors.length > 0 && (
            <div className="rounded-lg border border-amber-400/60 bg-amber-500/10 p-3 text-xs space-y-1">
              <div className="font-bold text-amber-800 dark:text-amber-200">
                Skipped Row Notes ({importResult.skipped}):
              </div>
              {importResult.errors.slice(0, 5).map((err, i) => (
                <div key={i} className="text-[11px] text-amber-700 dark:text-amber-300">
                  &bull; {err}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Add Single Barcode Item */}
        <form onSubmit={handleAddProduct} className="lg:col-span-6 corporate-card p-5 space-y-4">
          <div className="flex items-center gap-2.5 border-b border-[#D5DFEA] pb-3">
            <span className="p-2 rounded-xl bg-[#091E53] text-[#00C2E8]">
              <Barcode className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-base font-bold text-[#091E53]">Add / Update Barcode Item</h2>
              <p className="text-[11px] text-[#475569]">
                Scanned items in Create Receipt pull their dynamic price straight from here.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[#091E53] mb-1">
                Barcode / SKU *
              </label>
              <input
                required
                value={newBarcode}
                onChange={(e) => setNewBarcode(e.target.value)}
                placeholder="8901234567890"
                className="corporate-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#091E53] mb-1">
                Item Name *
              </label>
              <input
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="LED Bulb 9W"
                className="corporate-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#091E53] mb-1">
                Unit Price ({currency}) *
              </label>
              <input
                required
                type="number"
                step="0.01"
                min="0"
                value={newPrice}
                onChange={(e) => setNewPrice(e.target.value)}
                placeholder="0.00"
                className="corporate-input"
              />
            </div>
          </div>

          <div className="flex justify-end pt-1">
            <button type="submit" disabled={adding} className="corporate-btn-primary text-xs px-5">
              <Plus className="h-3.5 w-3.5" />
              {adding ? "Saving..." : "Save Catalog Item"}
            </button>
          </div>
        </form>
      </div>

      {/* Searchable Catalog Table with Inline Price Editing */}
      <div className="corporate-card overflow-hidden">
        <div className="px-5 py-4 border-b border-[#D5DFEA] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <h3 className="text-sm font-bold text-[#091E53]">Product Barcode Catalog</h3>
            <span className="rounded-full bg-[#F5F8FC] border border-[#D5DFEA] px-3 py-0.5 text-xs font-semibold text-[#091E53]">
              {filteredProducts.length} / {products.length} Items
            </span>
          </div>

          <div className="relative w-full sm:w-80">
            <Search className="h-3.5 w-3.5 text-[#174EA6] absolute left-3 top-2.5" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by barcode, item name, or price..."
              className="corporate-input pl-8 pr-8 py-1.5 text-xs"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-2 text-[#475569] hover:text-[#091E53]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F5F8FC] border-b border-[#D5DFEA] text-xs uppercase text-[#174EA6]">
              <tr>
                <th className="px-4 py-3 font-semibold">Barcode</th>
                <th className="px-4 py-3 font-semibold">Item Name</th>
                <th className="px-4 py-3 font-semibold">Unit Price ({currency})</th>
                <th className="px-4 py-3 font-semibold">Updated</th>
                <th className="px-4 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D5DFEA]">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-xs text-[#174EA6]">
                    Loading barcode catalog...
                  </td>
                </tr>
              ) : filteredProducts.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-sm text-[#174EA6]">
                    {products.length === 0
                      ? "No catalog items yet. Upload a CSV/Excel sheet or add your first barcode above."
                      : "No items match your search."}
                  </td>
                </tr>
              ) : (
                filteredProducts.map((prod) => {
                  const isEditing = editingId === prod.id;
                  return (
                    <tr key={prod.id} className="hover:bg-[#F5F8FC]/60">
                      <td className="px-4 py-2.5 font-mono text-xs text-[#091E53]">
                        {isEditing ? (
                          <input
                            value={editBarcode}
                            onChange={(e) => setEditBarcode(e.target.value)}
                            className="corporate-input py-1 text-xs font-mono"
                          />
                        ) : (
                          prod.barcode
                        )}
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-[#091E53]">
                        {isEditing ? (
                          <input
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            className="corporate-input py-1 text-xs"
                          />
                        ) : (
                          prod.name
                        )}
                      </td>
                      <td className="px-4 py-2.5 font-bold text-[#091E53]">
                        {isEditing ? (
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={editPrice}
                            onChange={(e) => setEditPrice(e.target.value)}
                            className="corporate-input py-1 text-xs w-32"
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() => startEditing(prod)}
                            className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 hover:bg-[#2476D2]/10 transition"
                            title="Click to edit price"
                          >
                            <span>{formatMoney(prod.unit_price, currency)}</span>
                            <Pencil className="h-3 w-3 text-[#2476D2] opacity-70" />
                          </button>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-[#174EA6] whitespace-nowrap">
                        {new Date(prod.updated_at).toLocaleString()}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        {isEditing ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={savingEdit}
                              onClick={() => handleSaveEdit(prod.id)}
                              className="corporate-btn-primary px-2.5 py-1 text-xs"
                            >
                              <Check className="h-3.5 w-3.5" /> Save
                            </button>
                            <button
                              type="button"
                              onClick={cancelEditing}
                              className="corporate-btn-secondary px-2.5 py-1 text-xs"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => startEditing(prod)}
                              className="corporate-btn-secondary px-2.5 py-1 text-xs"
                            >
                              <Pencil className="h-3 w-3" /> Edit Price
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(prod)}
                              className="rounded-lg border border-[#D5DFEA] p-1.5 text-[#174EA6] hover:text-red-500"
                              title="Delete product"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
