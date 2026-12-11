import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  BookmarkPlus,
  CheckCircle2,
  Palette,
  RefreshCw,
  Sparkles,
  Trash2,
} from "lucide-react";
import { api } from "../api/client";
import { ReceiptPreviewCard } from "../components/ReceiptPreviewCard";
import type {
  DesignCategory,
  ReceiptThemeConfig,
  SavedDesign,
  VendorProfile,
} from "../types";

interface ReceiptDesignerPageProps {
  ownerUid?: string;
  vendorProfile: VendorProfile | null;
  onUseSavedDesign?: (designId: number) => void;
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

const SAMPLE_ITEMS = [
  { name: "School Books Kit", qty: 1, unit_price: 2500, line_total: 2500 },
  { name: "Annual Tuition Fee", qty: 1, unit_price: 12000, line_total: 12000 },
  { name: "Bus Transport Fee", qty: 1, unit_price: 3500, line_total: 3500 },
];

export const ReceiptDesignerPage: React.FC<ReceiptDesignerPageProps> = ({
  ownerUid = "default-vendor",
  vendorProfile,
  onUseSavedDesign,
}) => {
  const [category, setCategory] = useState<DesignCategory>("Education");
  const [stylePrompt, setStylePrompt] = useState(
    "red and green colour receipt for school books, annual fee, and bus fee receipts"
  );
  const [theme, setTheme] = useState<ReceiptThemeConfig>(DEFAULT_THEME);
  const [recommending, setRecommending] = useState(false);

  const [designName, setDesignName] = useState("");
  const [setAsDefault, setSetAsDefault] = useState(false);
  const [savingReusable, setSavingReusable] = useState(false);
  const [savedDesigns, setSavedDesigns] = useState<SavedDesign[]>([]);
  const [message, setMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const loadSavedDesigns = useCallback(async () => {
    try {
      const list = await api.listSavedDesigns(ownerUid);
      setSavedDesigns(list);
    } catch {
      // ignore initial fetch error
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
        text: `Generated new template '${rec.layout_type}' + '${rec.header_style}' (${rec.table_style}): ${rec.rationale}`,
      });
    } catch (err) {
      setMessage({ type: "err", text: (err as Error).message });
    } finally {
      setRecommending(false);
    }
  };

  const handleSaveReusable = async (andUseInCreate = false) => {
    const cleanName = designName.trim() || theme.category_badge_label || `${category} Theme`;
    setSavingReusable(true);
    setMessage(null);
    try {
      const saved = await api.createSavedDesign({
        vendor_id: ownerUid,
        name: cleanName,
        prompt: stylePrompt,
        theme_config: theme,
        is_default: setAsDefault,
      });
      await loadSavedDesigns();
      setDesignName("");
      if (andUseInCreate && onUseSavedDesign) {
        onUseSavedDesign(saved.id);
        return;
      }
      setMessage({
        type: "ok",
        text: `Saved template "${saved.name}". Select it anytime in Create Receipt.`,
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

  const previewCurrency = vendorProfile?.default_currency || "INR";
  const previewShop = vendorProfile?.shop_name || "PayGen Enterprise";

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* LEFT PANE: Design New Reusable Receipt Template */}
      <div className="xl:col-span-5 space-y-5">
        <div className="corporate-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D5DFEA] pb-3">
            <div className="flex items-center gap-2.5">
              <span className="p-2 rounded-xl bg-[#091E53] text-[#00C2E8]">
                <Palette className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-base font-bold text-[#091E53]">AI Receipt Template Designer</h2>
                <p className="text-[11px] text-[#475569]">
                  Design & save reusable templates to apply when creating new receipts.
                </p>
              </div>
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
          </div>

          {/* Save Reusable Design */}
          <div className="rounded-xl border border-[#2476D2]/30 bg-[#F5F8FC] p-3.5 space-y-2.5">
            <div className="text-xs font-bold text-[#091E53]">
              Save Reusable Design (For New Receipts)
            </div>
            <input
              value={designName}
              onChange={(e) => setDesignName(e.target.value)}
              placeholder="e.g., School Red & Green Theme"
              className="corporate-input text-xs"
            />
            <label className="flex items-center gap-2 text-xs text-[#091E53] cursor-pointer">
              <input
                type="checkbox"
                checked={setAsDefault}
                onChange={(e) => setSetAsDefault(e.target.checked)}
                className="h-3.5 w-3.5 accent-[#2476D2]"
              />
              <span>Set as default design in Create Receipt</span>
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => handleSaveReusable(false)}
                disabled={savingReusable}
                className="corporate-btn-secondary flex-1 text-xs"
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                {savingReusable ? "Saving..." : "Save Design"}
              </button>
              {onUseSavedDesign && (
                <button
                  type="button"
                  onClick={() => handleSaveReusable(true)}
                  disabled={savingReusable}
                  className="corporate-btn-primary flex-1 text-xs"
                >
                  <span>Save & Create Receipt</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Saved Designs List */}
        <div className="corporate-card p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase text-[#174EA6]">
              Saved Designs ({savedDesigns.length})
            </span>
          </div>
          {savedDesigns.length === 0 ? (
            <p className="text-xs text-[#475569]">
              No saved designs yet. Generate a style above and click &ldquo;Save Design&rdquo;.
            </p>
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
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
                      setMessage({ type: "ok", text: `Loaded template "${sd.name}" into preview.` });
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
                    {sd.is_default && (
                      <span className="rounded bg-[#00C2E8]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#091E53]">
                        DEFAULT
                      </span>
                    )}
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    {onUseSavedDesign && (
                      <button
                        type="button"
                        onClick={() => onUseSavedDesign(sd.id)}
                        className="rounded-md bg-[#2476D2] hover:bg-[#174EA6] px-2 py-1 text-[11px] font-semibold text-white transition"
                        title="Use this saved design in Create Receipt"
                      >
                        Use
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeleteSavedDesign(sd.id)}
                      className="p-1 text-[#475569] hover:text-red-500 transition"
                      title="Delete saved design"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* RIGHT PANE: Sticky Template Preview */}
      <div className="xl:col-span-7 xl:sticky xl:top-6 corporate-card p-6 bg-[#F5F8FC]">
        <div className="flex items-center justify-between mb-3 text-xs text-[#174EA6] font-semibold">
          <span>NEW TEMPLATE PREVIEW (SAMPLE RECEIPT)</span>
          <span>
            {theme.layout_type} &bull; {theme.table_style} &bull; {previewCurrency}
          </span>
        </div>

        <ReceiptPreviewCard
          theme={theme}
          shopName={previewShop}
          vendorGstin={vendorProfile?.gstin}
          logoSrc={vendorProfile?.logo_data}
          category={category}
          department="Academics"
          invoiceNumber="INV-TEMPLATE"
          txType="INCOME"
          status="SUCCESS"
          partyName="Sample Customer / Student"
          partyEmail="billing@customer.com"
          currency={previewCurrency}
          items={SAMPLE_ITEMS}
          subtotal={18000}
          tax={0}
          discount={0}
          totalAmount={18000}
        />
      </div>
    </div>
  );
};
