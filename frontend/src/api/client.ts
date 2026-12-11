import type {
  AnalyticsOverview,
  AppUser,
  CurrencyCode,
  DesignCategory,
  EmailLog,
  LineItemInput,
  MathValidationResult,
  OcrExtractResponse,
  PublicReceiptResponse,
  ReceiptThemeConfig,
  SavedDesign,
  Transaction,
  TransactionStatus,
  TransactionType,
  VendorProduct,
  VendorProductImportResult,
  VendorProfile,
} from "../types";

export const API_BASE_URL = (
  import.meta.env.VITE_API_URL ||
  import.meta.env.VITE_BACKEND_URL ||
  ""
)
  .trim()
  .replace(/\/+$/, "");

export function apiUrl(path: string): string {
  if (!path) return API_BASE_URL;
  if (path.startsWith("http://") || path.startsWith("https://")) return path;
  return `${API_BASE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(apiUrl(url), options);
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body?.detail) {
        detail = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail);
      }
    } catch {
      // fallback
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getPdfUrl: (transactionId: number) => apiUrl(`/api/transactions/${transactionId}/pdf`),
  getPublicQrUrl: (transactionId: number) =>
    apiUrl(`/api/transactions/public/${transactionId}/qr`),
  getPublicReceipt: (transactionId: number) =>
    request<PublicReceiptResponse>(`/api/transactions/public/${transactionId}`),
  resolveAssetUrl: (path: string) => apiUrl(path),

  syncUser: (payload: { firebase_uid: string; email: string; display_name?: string | null }) =>
    request<AppUser>("/api/auth/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  listVendorsForOwner: (ownerUid: string) =>
    request<AppUser[]>(`/api/auth/vendors?owner_uid=${encodeURIComponent(ownerUid)}`),

  approveVendor: (userId: number, ownerUid: string) =>
    request<AppUser>(
      `/api/auth/vendors/${userId}/approve?owner_uid=${encodeURIComponent(ownerUid)}`,
      { method: "POST" }
    ),

  rejectVendor: (userId: number, ownerUid: string) =>
    request<AppUser>(
      `/api/auth/vendors/${userId}/reject?owner_uid=${encodeURIComponent(ownerUid)}`,
      { method: "POST" }
    ),

  getVendorProfile: (ownerUid = "default-vendor") =>
    request<VendorProfile>(`/api/vendors/profile?owner_uid=${encodeURIComponent(ownerUid)}`),

  saveVendorProfile: (payload: {
    owner_uid: string;
    shop_name: string;
    gstin?: string | null;
    default_currency: CurrencyCode;
    business_email?: string | null;
    business_address?: string | null;
    upi_id?: string | null;
    logo_data?: string | null;
  }) =>
    request<VendorProfile>("/api/vendors/profile", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  listVendorProducts: (ownerUid = "default-vendor") =>
    request<VendorProduct[]>(`/api/vendors/products?owner_uid=${encodeURIComponent(ownerUid)}`),

  lookupVendorProduct: (ownerUid: string, barcode: string) =>
    request<VendorProduct>(
      `/api/vendors/products/lookup?owner_uid=${encodeURIComponent(ownerUid)}&barcode=${encodeURIComponent(barcode)}`
    ),

  upsertVendorProduct: (payload: {
    owner_uid: string;
    barcode: string;
    name: string;
    unit_price: number;
  }) =>
    request<VendorProduct>("/api/vendors/products", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  updateVendorProduct: (
    productId: number,
    payload: { barcode?: string; name?: string; unit_price?: number }
  ) =>
    request<VendorProduct>(`/api/vendors/products/${productId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  deleteVendorProduct: (productId: number) =>
    request<{ deleted: boolean; id: number }>(`/api/vendors/products/${productId}`, {
      method: "DELETE",
    }),

  importVendorProducts: (ownerUid: string, file: File) => {
    const form = new FormData();
    form.append("owner_uid", ownerUid);
    form.append("file", file);
    return request<VendorProductImportResult>("/api/vendors/products/import", {
      method: "POST",
      body: form,
    });
  },

  getProductsTemplateUrl: () => apiUrl("/api/vendors/products/template.csv"),

  listTransactions: (params?: {
    type?: TransactionType;
    status?: TransactionStatus;
    owner_uid?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params?.type) qs.set("type", params.type);
    if (params?.status) qs.set("status", params.status);
    if (params?.owner_uid) qs.set("owner_uid", params.owner_uid);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<Transaction[]>(`/api/transactions${suffix}`);
  },

  validateMath: (payload: {
    items: LineItemInput[];
    tax: number;
    discount: number;
    reported_subtotal?: number | null;
    reported_total?: number | null;
  }) =>
    request<MathValidationResult>("/api/transactions/validate-math", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  createTransaction: (payload: {
    owner_uid?: string | null;
    type: TransactionType;
    status: TransactionStatus;
    vendor_or_customer_name: string;
    vendor_shop_name?: string | null;
    vendor_gstin?: string | null;
    party_gstin?: string | null;
    currency: CurrencyCode;
    email?: string | null;
    invoice_number: string;
    category: string;
    department: string;
    items: LineItemInput[];
    tax: number;
    discount: number;
    reported_total?: number | null;
    payment_date?: string | null;
    is_paid?: boolean;
    auto_send_email?: boolean;
    saved_design_id?: number | null;
  }) =>
    request<Transaction>("/api/transactions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  updateTransactionStatus: (id: number, status: TransactionStatus, auto_send_email = true) =>
    request<Transaction>(`/api/transactions/${id}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status, auto_send_email }),
    }),

  updatePaidStatus: (id: number, is_paid: boolean) =>
    request<Transaction>(`/api/transactions/${id}/paid`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ is_paid }),
    }),

  generatePdf: (id: number) =>
    request<Transaction>(`/api/transactions/${id}/generate-pdf`, {
      method: "POST",
    }),

  deleteTransaction: (id: number) =>
    request<{ deleted: boolean; id: number }>(`/api/transactions/${id}`, {
      method: "DELETE",
    }),

  extractOcr: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<OcrExtractResponse>("/api/ocr/extract", {
      method: "POST",
      body: form,
    });
  },

  approveOcrExpense: (payload: {
    owner_uid?: string | null;
    vendor_name: string;
    vendor_shop_name?: string | null;
    vendor_gstin?: string | null;
    party_gstin?: string | null;
    currency: CurrencyCode;
    email?: string | null;
    invoice_number: string;
    category: string;
    department: string;
    items: LineItemInput[];
    tax: number;
    discount: number;
    reported_total?: number | null;
    payment_date?: string | null;
    status: TransactionStatus;
    is_paid: boolean;
  }) =>
    request<Transaction>("/api/ocr/approve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  recommendDesign: (payload: {
    category?: DesignCategory | string;
    purpose?: string;
    prompt?: string;
    brand_name?: string;
  }) =>
    request<ReceiptThemeConfig>("/api/designs/recommend", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  listSavedDesigns: (vendorId = "default-vendor") =>
    request<SavedDesign[]>(`/api/designs/saved?vendor_id=${encodeURIComponent(vendorId)}`),

  createSavedDesign: (payload: {
    vendor_id: string;
    name: string;
    prompt?: string | null;
    theme_config: ReceiptThemeConfig;
    is_default?: boolean;
  }) =>
    request<SavedDesign>("/api/designs/saved", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  deleteSavedDesign: (designId: number) =>
    request<{ deleted: boolean; id: number }>(`/api/designs/saved/${designId}`, {
      method: "DELETE",
    }),

  uploadLogo: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<{ logo_url: string }>("/api/designs/upload-logo", {
      method: "POST",
      body: form,
    });
  },

  saveDesign: (payload: {
    transaction_id: number;
    category: string;
    theme: ReceiptThemeConfig;
    logo_url?: string | null;
    regenerate_pdf: boolean;
  }) =>
    request<{
      id: number;
      transaction_id: number;
      category: string;
      theme: ReceiptThemeConfig;
      logo_url?: string | null;
      layout_type: string;
    }>("/api/designs/save", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  getAnalyticsOverview: (ownerUid?: string) =>
    request<AnalyticsOverview>(
      ownerUid ? `/api/analytics/overview?owner_uid=${encodeURIComponent(ownerUid)}` : "/api/analytics/overview"
    ),

  listEmailLogs: (ownerUid?: string) =>
    request<EmailLog[]>(
      ownerUid ? `/api/emails/logs?owner_uid=${encodeURIComponent(ownerUid)}` : "/api/emails/logs"
    ),

  resendReceiptEmail: (transactionId: number, recipientEmail?: string) =>
    request<EmailLog>(`/api/emails/send/${transactionId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(recipientEmail ? { recipient_email: recipientEmail } : {}),
    }),
};
