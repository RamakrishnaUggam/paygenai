import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  BookmarkPlus,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  ImagePlus,
  Palette,
  QrCode,
  RefreshCw,
  Sparkles,
  Trash2,
} from "lucide-react";
import { api } from "../api/client";
import type {
  DesignCategory,
  ReceiptThemeConfig,
  SavedDesign,
  Transaction,
  VendorProfile,
} from "../types";
import { formatMoney } from "../utils/currency";
import { fontStyleToCss, getContrastTextColor, getReadableOnSurface } from "../utils/theme";

interface ReceiptDesignerPageProps {
  ownerUid?: string;
  transactions: Transaction[];
  vendorProfile: VendorProfile | null;
  onRefresh: () => Promise<void>;
}

const DEFAULT_THEME: ReceiptThemeConfig = {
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
  footer_note: "Thank you for your business.",
  category_badge_label: "VERIFIED RECEIPT",
  rationale: "",
};

const CATEGORIES: DesignCategory[] = [
  "Education",
  "Retail",
  "Medical",
  "Professional Services",
  "Subscriptions",
];

export const ReceiptDesignerPage: React.FC<ReceiptDesignerPageProps> = ({
  ownerUid = "default-vendor",
  transactions,
  vendorProfile,
  onRefresh,
}) => {
  const printableTransactions = transactions.filter(
    (t) => t.status === "SUCCESS" || (t.status === "PENDING" && t.type === "INCOME")
  );
  const [selectedTxId, setSelectedTxId] = useState<number>(
    printableTransactions[0]?.id ?? transactions[0]?.id ?? 0
  );
  const [category, setCategory] = useState<DesignCategory>("Education");
  const [stylePrompt, setStylePrompt] = useState(
    "red and green colour receipt for school books, annual fee, and bus fee receipts"
  );
  const [theme, setTheme] = useState<ReceiptThemeConfig>(DEFAULT_THEME);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [recommending, setRecommending] = useState(false);
  const [saving, setSaving] = useState(false);

  const [designName, setDesignName] = useState("");
  const [savingReusable, setSavingReusable] = useState(false);
  const [savedDesigns, setSavedDesigns] = useState<SavedDesign[]>([]);
  const [message, setMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const activeTx = transactions.find((t) => t.id === selectedTxId) || printableTransactions[0];

  const loadSavedDesigns = useCallback(async () => {
    try {
      const list = await api.listSavedDesigns(ownerUid);
      setSavedDesigns(list);
    } catch {
      // ignore load failure on initial render
    }
  }, [ownerUid]);

  useEffect(() => {
    loadSavedDesigns();
  }, [loadSavedDesigns]);

  const handleAskGemini = async () => {
    setRecommending(true);
    setMessage(null);
    try {
      const rec = await api.recommendDesign({
        category,
        purpose: stylePrompt,
        prompt: stylePrompt,
        brand_name: vendorProfile?.shop_name || "PayGen Enterprise",
      });
      setTheme({ ...DEFAULT_THEME, ...rec });
      if (!designName.trim()) {
        setDesignName(rec.category_badge_label || `${category} AI Design`);
      }
      setMessage({
        type: "ok",
        text: `Generated '${rec.layout_type}' + '${rec.header_style}' (${rec.table_style}): ${rec.rationale}`,
      });
    } catch (err) {
      setMessage({ type: "err", text: (err as Error).message });
    } finally {
      setRecommending(false);
    }
  };

  const handleUploadLogo = async (file: File) => {
    setMessage(null);
    try {
      const res = await api.uploadLogo(file);
      setLogoUrl(res.logo_url);
      setMessage({ type: "ok", text: "Logo uploaded for this receipt." });
    } catch (err) {
      setMessage({ type: "err", text: (err as Error).message });
    }
  };

  const handleSaveAndRenderPdf = async () => {
    if (!activeTx) {
      setMessage({ type: "err", text: "Create at least one receipt first." });
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      await api.saveDesign({
        transaction_id: activeTx.id,
        category,
        theme,
        logo_url: logoUrl,
        regenerate_pdf: true,
      });
      await onRefresh();
      setMessage({
        type: "ok",
        text: `Saved theme & generated ReportLab PDF for #${activeTx.invoice_number}.`,
      });
    } catch (err) {
      setMessage({ type: "err", text: (err as Error).message });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveReusable = async () => {
    const cleanName = designName.trim() || theme.category_badge_label || `${category} Theme`;
    setSavingReusable(true);
    setMessage(null);
    try {
      const saved = await api.createSavedDesign({
        vendor_id: ownerUid,
        name: cleanName,
        prompt: stylePrompt,
        theme_config: theme,
        is_default: false,
      });
      await loadSavedDesigns();
      setDesignName("");
      setMessage({
        type: "ok",
        text: `Saved reusable design "${saved.name}" — now selectable in Create Receipt.`,
      });
    } catch (err) {
      setMessage({ type: "err", text: (err as Error).message });
    } finally {
      setSavingReusable(false);
    }
  };

  const handleDeleteSavedDesign = async (id: number) => {
    try {
      await api.deleteSavedDesign(id);
      await loadSavedDesigns();
    } catch (err) {
      setMessage({ type: "err", text: (err as Error).message });
    }
  };

  const previewCurrency = activeTx?.currency || vendorProfile?.default_currency || "INR";
  const previewShop = activeTx?.vendor_shop_name || vendorProfile?.shop_name || "PayGen Enterprise";
  const previewGstin = activeTx?.vendor_gstin || vendorProfile?.gstin;
  const previewLogoSrc = logoUrl
    ? api.resolveAssetUrl(logoUrl)
    : vendorProfile?.logo_data || null;
  const previewItems = activeTx?.items?.length
    ? activeTx.items
    : [
        { name: "School Books Kit", qty: 1, unit_price: 2500, line_total: 2500 },
        { name: "Annual Tuition Fee", qty: 1, unit_price: 12000, line_total: 12000 },
        { name: "Bus Transport Fee", qty: 1, unit_price: 3500, line_total: 3500 },
      ];
  const previewSub = activeTx ? activeTx.subtotal : 18000;
  const previewTax = activeTx ? activeTx.tax : 0;
  const previewDisc = activeTx ? activeTx.discount : 0;
  const previewTotal = activeTx ? activeTx.total_amount : 18000;

  // Contrast-aware preview styling
  const isBannerOrSplit =
    theme.header_style === "banner_solid" || theme.header_style === "split_badge";
  const headerTextColor = isBannerOrSplit
    ? getContrastTextColor(
        theme.header_style === "split_badge" ? theme.secondary_color : theme.primary_color
      )
    : getReadableOnSurface(theme.primary_color, theme.surface_color);
  const badgeTextColor = getContrastTextColor(theme.accent_color);
  const surfaceText = getContrastTextColor(theme.surface_color, "#0F172A", "#F1F5F9");
  const surfaceMuted = getContrastTextColor(theme.surface_color, "#475569", "#CBD5E1");
  const headingAccent = getReadableOnSurface(theme.primary_color, theme.surface_color);
  const secondaryAccent = getReadableOnSurface(theme.secondary_color, theme.surface_color);
  const useLightTableHeader =
    theme.layout_type === "classic_ledger" ||
    theme.table_style === "striped_ledger" ||
    theme.table_style === "minimal_clean";

  const showPendingUpiSection = activeTx?.status === "PENDING" && activeTx?.type === "INCOME";

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* LEFT PANE: Prompt, AI Generator, Theme Tweaks, Reusable Designs */}
      <div className="xl:col-span-5 space-y-5">
        <div className="corporate-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D5DFEA] pb-3">
            <div className="flex items-center gap-2.5">
              <span className="p-2 rounded-xl bg-[#091E53] text-[#00C2E8]">
                <Palette className="h-4 w-4" />
              </span>
              <h2 className="text-base font-bold text-[#091E53]">AI Receipt Designer</h2>
            </div>
            <button
              type="button"
              onClick={() => setTheme(DEFAULT_THEME)}
              className="corporate-btn-secondary text-xs px-3 py-1.5"
            >
              Reset
            </button>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#091E53] mb-1">
              Target Receipt / Bill
            </label>
            <select
              value={selectedTxId}
              onChange={(e) => setSelectedTxId(Number(e.target.value))}
              className="corporate-input"
            >
              {transactions.length === 0 && <option value={0}>Sample Preview Mode</option>}
              {transactions.map((t) => (
                <option key={t.id} value={t.id}>
                  #{t.invoice_number} — {t.vendor_or_customer_name} (
                  {formatMoney(t.total_amount, t.currency)}) [{t.type}/{t.status}]
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#091E53] mb-1">
              Describe Your Receipt Style Prompt *
            </label>
            <textarea
              rows={3}
              value={stylePrompt}
              onChange={(e) => setStylePrompt(e.target.value)}
              placeholder="e.g., red and green colour receipt for school books, annual fee, and bus fee receipts"
              className="corporate-input"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <div>
              <label className="block text-xs font-semibold text-[#091E53] mb-1">Domain Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as DesignCategory)}
                className="corporate-input"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={handleAskGemini}
              disabled={recommending || !stylePrompt.trim()}
              className="corporate-btn-primary w-full"
            >
              {recommending ? (
                <RefreshCw className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              {recommending ? "Generating..." : "Generate / Remix AI"}
            </button>
          </div>

          {message && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-center gap-2 ${
                message.type === "ok"
                  ? "border-[#00C2E8] bg-[#F5F8FC] text-[#091E53]"
                  : "border-red-400/60 bg-red-500/10 text-red-700 dark:text-red-300"
              }`}
            >
              {message.type === "ok" ? (
                <CheckCircle2 className="h-4 w-4 text-[#00C2E8] shrink-0" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0" />
              )}
              <span>{message.text}</span>
            </div>
          )}

          {/* Layout, Header, Table & Font Controls */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#091E53] mb-1">Layout Type</label>
              <select
                value={theme.layout_type}
                onChange={(e) =>
                  setTheme({
                    ...theme,
                    layout_type: e.target.value as ReceiptThemeConfig["layout_type"],
                  })
                }
                className="corporate-input text-xs"
              >
                <option value="corporate_modern">corporate_modern</option>
                <option value="classic_ledger">classic_ledger</option>
                <option value="minimal_compact">minimal_compact</option>
                <option value="executive_split">executive_split</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#091E53] mb-1">Header Style</label>
              <select
                value={theme.header_style}
                onChange={(e) =>
                  setTheme({
                    ...theme,
                    header_style: e.target.value as ReceiptThemeConfig["header_style"],
                  })
                }
                className="corporate-input text-xs"
              >
                <option value="banner_solid">banner_solid</option>
                <option value="accent_stripe">accent_stripe</option>
                <option value="minimal_bordered">minimal_bordered</option>
                <option value="split_badge">split_badge</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#091E53] mb-1">Table Style</label>
              <select
                value={theme.table_style}
                onChange={(e) =>
                  setTheme({
                    ...theme,
                    table_style: e.target.value as ReceiptThemeConfig["table_style"],
                  })
                }
                className="corporate-input text-xs"
              >
                <option value="solid_header">solid_header</option>
                <option value="striped_ledger">striped_ledger</option>
                <option value="bordered_grid">bordered_grid</option>
                <option value="minimal_clean">minimal_clean</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#091E53] mb-1">Font Style</label>
              <select
                value={theme.font_style}
                onChange={(e) =>
                  setTheme({
                    ...theme,
                    font_style: e.target.value as ReceiptThemeConfig["font_style"],
                  })
                }
                className="corporate-input text-xs"
              >
                <option value="modern_sans">modern_sans</option>
                <option value="classic_serif">classic_serif</option>
                <option value="technical_mono">technical_mono</option>
              </select>
            </div>
          </div>

          {/* Color Palette */}
          <div>
            <div className="text-xs font-bold uppercase text-[#174EA6] mb-2">Colors</div>
            <div className="grid grid-cols-3 gap-2 text-xs">
              {(
                [
                  ["Primary", "primary_color"],
                  ["Secondary", "secondary_color"],
                  ["Accent", "accent_color"],
                  ["Surface", "surface_color"],
                  ["Border", "border_color"],
                ] as const
              ).map(([label, key]) => (
                <label
                  key={key}
                  className="flex items-center justify-between rounded-lg border border-[#D5DFEA] bg-[#F5F8FC] px-2.5 py-1.5"
                >
                  <span className="font-medium text-[#091E53]">{label}</span>
                  <input
                    type="color"
                    value={theme[key]}
                    onChange={(e) => setTheme({ ...theme, [key]: e.target.value })}
                    className="h-6 w-7 cursor-pointer border-0 bg-transparent p-0"
                  />
                </label>
              ))}
            </div>
          </div>

          {/* Toggles */}
          <div className="grid grid-cols-2 gap-2 text-xs">
            {(
              [
                ["Show Logo", "show_logo"],
                ["Tax Breakdown", "show_tax_breakdown"],
                ["Discount Row", "show_discount_row"],
                ["Dept Badge", "show_department_badge"],
                ["Verified Stamp", "show_payment_stamp"],
                ["Footer Note", "show_notes_footer"],
              ] as const
            ).map(([label, key]) => (
              <label
                key={key}
                className="flex items-center gap-2 rounded-lg border border-[#D5DFEA] px-3 py-1.5 cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={theme[key]}
                  onChange={(e) => setTheme({ ...theme, [key]: e.target.checked })}
                  className="h-4 w-4 accent-[#2476D2]"
                />
                <span>{label}</span>
              </label>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#091E53] mb-1">Badge Label</label>
              <input
                value={theme.category_badge_label}
                onChange={(e) => setTheme({ ...theme, category_badge_label: e.target.value })}
                className="corporate-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#091E53] mb-1">Footer Note</label>
              <textarea
                rows={2}
                value={theme.footer_note}
                onChange={(e) => setTheme({ ...theme, footer_note: e.target.value })}
                className="corporate-input"
              />
            </div>
            <div>
              <label className="corporate-btn-secondary w-full cursor-pointer text-xs">
                <ImagePlus className="h-4 w-4" />
                {logoUrl ? "Override Receipt Logo" : "Upload Custom Logo (Optional)"}
                <input
                  type="file"
                  accept=".png,.jpg,.jpeg,.webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleUploadLogo(f);
                  }}
                />
              </label>
            </div>
          </div>

          {/* Save PDF & Save Reusable Template */}
          <div className="space-y-3 pt-2 border-t border-[#D5DFEA]">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleSaveAndRenderPdf}
                disabled={saving || !activeTx}
                className="corporate-btn-primary flex-1"
              >
                {saving ? "Rendering..." : "Save & Generate PDF"}
              </button>
              {activeTx &&
                (activeTx.status === "SUCCESS" ||
                  (activeTx.status === "PENDING" && activeTx.type === "INCOME")) && (
                  <>
                    <a
                      href={api.getPdfUrl(activeTx.id)}
                      target="_blank"
                      rel="noreferrer"
                      className="corporate-btn-secondary text-xs px-3"
                    >
                      <Download className="h-4 w-4" /> PDF
                    </a>
                    <a
                      href={`/receipt/${activeTx.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="corporate-btn-secondary text-xs px-3"
                    >
                      <ExternalLink className="h-4 w-4" /> View
                    </a>
                  </>
                )}
            </div>

            <div className="rounded-xl border border-[#D5DFEA] bg-[#F5F8FC] p-3 space-y-2">
              <div className="text-xs font-bold text-[#091E53]">
                Save as Reusable Design (Use in Create Receipt)
              </div>
              <div className="flex gap-2">
                <input
                  value={designName}
                  onChange={(e) => setDesignName(e.target.value)}
                  placeholder="e.g., School Red & Green Theme"
                  className="corporate-input text-xs"
                />
                <button
                  type="button"
                  onClick={handleSaveReusable}
                  disabled={savingReusable}
                  className="corporate-btn-secondary text-xs shrink-0 px-3"
                >
                  <BookmarkPlus className="h-3.5 w-3.5" />
                  {savingReusable ? "Saving..." : "Save Design"}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Saved Designs List */}
        {savedDesigns.length > 0 && (
          <div className="corporate-card p-4 space-y-2.5">
            <div className="text-xs font-bold uppercase text-[#174EA6]">
              Saved Designs ({savedDesigns.length})
            </div>
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {savedDesigns.map((sd) => (
                <div
                  key={sd.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[#D5DFEA] bg-[#F5F8FC] px-3 py-2 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setTheme({ ...DEFAULT_THEME, ...sd.theme_config });
                      if (sd.prompt) setStylePrompt(sd.prompt);
                      setMessage({ type: "ok", text: `Loaded saved design "${sd.name}".` });
                    }}
                    className="flex items-center gap-2.5 text-left min-w-0 flex-1"
                  >
                    <span className="flex items-center gap-1 shrink-0">
                      <span
                        className="h-3.5 w-3.5 rounded-full border border-white/50"
                        style={{ backgroundColor: sd.theme_config.primary_color }}
                      />
                      <span
                        className="h-3.5 w-3.5 rounded-full border border-white/50"
                        style={{ backgroundColor: sd.theme_config.secondary_color }}
                      />
                      <span
                        className="h-3.5 w-3.5 rounded-full border border-white/50"
                        style={{ backgroundColor: sd.theme_config.accent_color }}
                      />
                    </span>
                    <span className="font-semibold text-[#091E53] truncate">{sd.name}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteSavedDesign(sd.id)}
                    className="p-1 text-[#475569] hover:text-red-500 transition shrink-0"
                    title="Delete saved design"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* RIGHT PANE: Sticky Live Receipt Preview */}
      <div className="xl:col-span-7 xl:sticky xl:top-6 corporate-card p-6 bg-[#F5F8FC]">
        <div className="flex items-center justify-between mb-3 text-xs text-[#174EA6] font-semibold">
          <span>LIVE RECEIPT PREVIEW</span>
          <span>
            {theme.layout_type} &bull; {theme.table_style} &bull; {previewCurrency}
          </span>
        </div>

        <div
          className="receipt-paper rounded-xl overflow-hidden shadow-md mx-auto max-w-2xl"
          style={{
            backgroundColor: theme.surface_color,
            border: `1px solid ${theme.border_color}`,
            fontFamily: fontStyleToCss(theme.font_style),
            color: surfaceText,
          }}
        >
          <div
            className="p-6 flex items-center justify-between gap-4"
            style={{
              background:
                theme.header_style === "banner_solid"
                  ? theme.primary_color
                  : theme.header_style === "split_badge"
                  ? `linear-gradient(90deg, ${theme.secondary_color} 62%, ${theme.primary_color} 62%)`
                  : theme.surface_color,
              color: headerTextColor,
              borderLeft:
                theme.header_style === "accent_stripe"
                  ? `8px solid ${theme.primary_color}`
                  : undefined,
              borderBottom: `3px solid ${theme.accent_color}`,
            }}
          >
            <div className="flex items-center gap-3">
              {theme.show_logo &&
                (previewLogoSrc ? (
                  <img
                    src={previewLogoSrc}
                    alt="Brand Logo"
                    className="h-11 w-11 object-contain rounded bg-white p-1"
                  />
                ) : (
                  <div
                    className="h-10 w-10 rounded-lg flex items-center justify-center font-bold text-sm"
                    style={{ backgroundColor: theme.accent_color, color: badgeTextColor }}
                  >
                    {previewShop.slice(0, 2).toUpperCase()}
                  </div>
                ))}
              <div>
                <div className="text-xl font-bold leading-tight">{previewShop}</div>
                <div className="text-xs opacity-90">
                  {category}
                  {previewGstin ? ` • GSTIN: ${previewGstin}` : ""}
                </div>
              </div>
            </div>

            <div className="text-right">
              <span
                className="inline-block rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wider"
                style={{ backgroundColor: theme.accent_color, color: badgeTextColor }}
              >
                {theme.category_badge_label}
              </span>
              <div className="mt-2 text-sm font-bold">
                Invoice #{activeTx?.invoice_number || "INV-PREVIEW"}
              </div>
            </div>
          </div>

          <div className="p-6 space-y-5 text-sm">
            <div
              className={`grid grid-cols-2 gap-4 ${
                theme.layout_type === "executive_split" ? "rounded-lg p-3.5" : ""
              }`}
              style={{
                backgroundColor:
                  theme.layout_type === "executive_split" ? "rgba(245, 248, 252, 0.7)" : undefined,
                border:
                  theme.layout_type === "executive_split"
                    ? `1px solid ${theme.border_color}`
                    : undefined,
              }}
            >
              <div>
                <div className="text-[10px] font-bold uppercase" style={{ color: secondaryAccent }}>
                  Billed Party
                </div>
                <div className="font-bold mt-0.5" style={{ color: headingAccent }}>
                  {activeTx?.vendor_or_customer_name || "Enterprise Client"}
                </div>
                <div className="text-xs" style={{ color: surfaceMuted }}>
                  {activeTx?.email || "finance@client.com"}
                </div>
                {activeTx?.party_gstin && (
                  <div className="text-xs" style={{ color: surfaceMuted }}>
                    GSTIN: {activeTx.party_gstin}
                  </div>
                )}
              </div>
              <div className="text-right">
                <div className="text-[10px] font-bold uppercase" style={{ color: secondaryAccent }}>
                  Metadata
                </div>
                <div className="text-xs mt-0.5" style={{ color: surfaceText }}>
                  Date:{" "}
                  {activeTx
                    ? new Date(activeTx.payment_date).toLocaleDateString()
                    : new Date().toLocaleDateString()}
                </div>
                {theme.show_department_badge && (
                  <div className="text-xs" style={{ color: surfaceMuted }}>
                    Dept: {activeTx?.department || "Academics"} &bull;{" "}
                    {activeTx?.status || "SUCCESS"}
                  </div>
                )}
              </div>
            </div>

            <div className="rounded-lg overflow-hidden" style={{ border: `1px solid ${theme.border_color}` }}>
              <table className="w-full text-left text-xs">
                <thead
                  style={{
                    backgroundColor: useLightTableHeader ? "#F5F8FC" : theme.primary_color,
                    color: useLightTableHeader
                      ? headingAccent
                      : getContrastTextColor(theme.primary_color),
                  }}
                >
                  <tr>
                    <th className="px-3 py-2.5">Description</th>
                    <th className="px-3 py-2.5 text-right">Qty</th>
                    <th className="px-3 py-2.5 text-right">Unit</th>
                    <th className="px-3 py-2.5 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {previewItems.map((it, i) => (
                    <tr
                      key={i}
                      style={{
                        backgroundColor:
                          theme.table_style !== "minimal_clean" && i % 2 === 1
                            ? "rgba(245, 248, 252, 0.7)"
                            : theme.surface_color,
                        borderTop: `1px solid ${theme.border_color}`,
                      }}
                    >
                      <td
                        className={`px-3 py-2 ${
                          theme.table_style === "bordered_grid" ? "border-r" : ""
                        }`}
                        style={{ borderColor: theme.border_color }}
                      >
                        {it.name}
                      </td>
                      <td
                        className={`px-3 py-2 text-right ${
                          theme.table_style === "bordered_grid" ? "border-r" : ""
                        }`}
                        style={{ borderColor: theme.border_color }}
                      >
                        {it.qty}
                      </td>
                      <td
                        className={`px-3 py-2 text-right ${
                          theme.table_style === "bordered_grid" ? "border-r" : ""
                        }`}
                        style={{ borderColor: theme.border_color }}
                      >
                        {formatMoney(it.unit_price, previewCurrency)}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold">
                        {formatMoney(it.line_total, previewCurrency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                {theme.show_payment_stamp && (!activeTx || activeTx.status === "SUCCESS") && (
                  <div
                    className="rounded-lg px-3.5 py-2 text-xs"
                    style={{ border: `2px solid ${theme.accent_color}`, color: headingAccent }}
                  >
                    <div className="font-bold">PAYMENT VERIFIED: SUCCESS</div>
                    <div className="text-[10px]" style={{ color: secondaryAccent }}>
                      PayGen AI Verified Invoice
                    </div>
                  </div>
                )}
                {theme.show_payment_stamp && activeTx?.status === "PENDING" && (
                  <div
                    className="rounded-lg px-3.5 py-2 text-xs inline-flex items-center gap-2"
                    style={{ border: `2px solid ${theme.accent_color}`, color: headingAccent }}
                  >
                    <Clock className="h-4 w-4 text-amber-600" />
                    <div>
                      <div className="font-bold">PAYMENT STATUS: PENDING</div>
                      <div className="text-[10px]" style={{ color: secondaryAccent }}>
                        Scan UPI QR below to pay
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="w-56 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span style={{ color: surfaceMuted }}>Subtotal</span>
                  <span className="font-semibold">{formatMoney(previewSub, previewCurrency)}</span>
                </div>
                {theme.show_tax_breakdown && (
                  <div className="flex justify-between">
                    <span style={{ color: surfaceMuted }}>Tax / GST</span>
                    <span className="font-semibold">{formatMoney(previewTax, previewCurrency)}</span>
                  </div>
                )}
                {theme.show_discount_row && previewDisc > 0 && (
                  <div className="flex justify-between">
                    <span style={{ color: surfaceMuted }}>Discount</span>
                    <span className="font-semibold">-{formatMoney(previewDisc, previewCurrency)}</span>
                  </div>
                )}
                <div
                  className="flex justify-between rounded-md px-3 py-2 text-sm font-bold"
                  style={{
                    backgroundColor: theme.primary_color,
                    color: getContrastTextColor(theme.primary_color),
                  }}
                >
                  <span>TOTAL</span>
                  <span>{formatMoney(previewTotal, previewCurrency)}</span>
                </div>
              </div>
            </div>

            {theme.show_notes_footer && (
              <div
                className="pt-3 text-xs"
                style={{ borderTop: `1px solid ${theme.border_color}`, color: surfaceMuted }}
              >
                {theme.footer_note}
              </div>
            )}

            {/* Dynamic UPI Scan-to-Pay QR strictly ONLY for PENDING INCOME bills */}
            {showPendingUpiSection && activeTx && (
              <div
                className="pt-4 flex flex-col items-center justify-center text-center gap-1"
                style={{ borderTop: `1px dashed ${theme.border_color}` }}
              >
                {vendorProfile?.upi_id ? (
                  <>
                    <div
                      className="p-1.5 rounded-lg bg-white inline-block"
                      style={{ border: `1px solid ${theme.border_color}` }}
                    >
                      <img
                        src={api.getPublicQrUrl(activeTx.id)}
                        alt={`UPI QR for invoice #${activeTx.invoice_number}`}
                        className="h-24 w-24 object-contain"
                      />
                    </div>
                    <div
                      className="flex items-center gap-1 text-xs font-bold"
                      style={{ color: secondaryAccent }}
                    >
                      <QrCode className="h-3.5 w-3.5" />
                      <span>Scan to Pay via UPI</span>
                    </div>
                    <div className="text-[11px]" style={{ color: surfaceMuted }}>
                      {formatMoney(activeTx.total_amount, previewCurrency)} &bull; Invoice #
                      {activeTx.invoice_number}
                    </div>
                  </>
                ) : (
                  <div
                    className="text-xs px-3 py-2 rounded-lg"
                    style={{ border: `1px dashed ${theme.border_color}`, color: surfaceMuted }}
                  >
                    Add your UPI ID in <strong>Vendor Profile</strong> to display the Scan-to-Pay UPI QR code.
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
