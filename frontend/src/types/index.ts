export type TransactionType = "INCOME" | "EXPENSE";
export type TransactionStatus = "SUCCESS" | "PENDING" | "FAILED" | "REFUNDED" | "CANCELLED";
export type EmailStatus = "PENDING" | "SENT" | "FAILED";
export type UserRole = "OWNER" | "VENDOR";
export type ApprovalStatus = "PENDING" | "APPROVED" | "REJECTED";
export type CurrencyCode = "INR" | "USD" | "EUR" | "GBP" | "AED" | "SGD" | "JPY" | "CAD" | "AUD";

export interface AppUser {
  id: number;
  firebase_uid: string;
  email: string;
  display_name?: string | null;
  role: UserRole;
  approval_status: ApprovalStatus;
  first_login_accepted: boolean;
  created_at: string;
  updated_at: string;
}
export type DesignCategory =
  | "Education"
  | "Retail"
  | "Medical"
  | "Professional Services"
  | "Subscriptions";

export interface VendorProfile {
  id: number;
  owner_uid: string;
  shop_name: string;
  gstin?: string | null;
  default_currency: CurrencyCode;
  business_email?: string | null;
  business_address?: string | null;
  upi_id?: string | null;
  logo_data?: string | null;
  updated_at: string;
}

export interface VendorProduct {
  id: number;
  owner_uid: string;
  barcode: string;
  name: string;
  unit_price: number;
  updated_at: string;
}

export interface VendorProductImportResult {
  created: number;
  updated: number;
  skipped: number;
  errors: string[];
  products: VendorProduct[];
}

export interface LineItemInput {
  name: string;
  qty: number;
  unit_price: number;
  line_total?: number | null;
}

export interface LineItemComputed {
  name: string;
  qty: number;
  unit_price: number;
  line_total: number;
}

export interface MathValidationResult {
  items: LineItemComputed[];
  computed_subtotal: number;
  tax: number;
  discount: number;
  computed_total: number;
  reported_subtotal?: number | null;
  reported_total?: number | null;
  has_discrepancy: boolean;
  discrepancies: string[];
}

export interface EmailLog {
  id: number;
  transaction_id: number;
  recipient_email: string;
  subject: string;
  status: EmailStatus;
  smtp_response: string;
  sent_at: string;
  invoice_number?: string | null;
  customer_name?: string | null;
}

export interface Transaction {
  id: number;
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
  items: LineItemComputed[];
  subtotal: number;
  tax: number;
  discount: number;
  total_amount: number;
  payment_date: string;
  is_paid: boolean;
  pdf_path?: string | null;
  pdf_exists: boolean;
  created_at: string;
  math_validation?: MathValidationResult | null;
  email_log?: EmailLog | null;
}

export interface ReceiptThemeConfig {
  layout_type: "corporate_modern" | "classic_ledger" | "minimal_compact" | "executive_split";
  header_style: "banner_solid" | "accent_stripe" | "minimal_bordered" | "split_badge";
  table_style: "solid_header" | "striped_ledger" | "bordered_grid" | "minimal_clean";
  font_style: "modern_sans" | "classic_serif" | "technical_mono";
  primary_color: string;
  secondary_color: string;
  accent_color: string;
  surface_color: string;
  border_color: string;
  show_logo: boolean;
  show_tax_breakdown: boolean;
  show_discount_row: boolean;
  show_department_badge: boolean;
  show_payment_stamp: boolean;
  show_notes_footer: boolean;
  footer_note: string;
  category_badge_label: string;
  rationale: string;
}

export interface ReceiptDesignOut {
  id: number;
  transaction_id: number;
  category: string;
  theme: ReceiptThemeConfig;
  logo_url?: string | null;
  layout_type: string;
}

export interface PublicReceiptResponse {
  transaction: Transaction;
  design?: ReceiptDesignOut | null;
  receipt_url: string;
  qr_url?: string | null;
  upi_uri?: string | null;
  has_upi_qr: boolean;
  upi_reminder?: string | null;
  vendor_logo_data?: string | null;
}

export interface SavedDesign {
  id: number;
  vendor_id: string;
  name: string;
  prompt?: string | null;
  theme_config: ReceiptThemeConfig;
  is_default: boolean;
  created_at: string;
}

export interface OcrExtractResponse {
  vendor_name: string;
  vendor_gstin?: string | null;
  currency: CurrencyCode;
  invoice_number: string;
  date: string;
  category: string;
  department: string;
  subtotal?: number;
  extracted_total: number;
  math_validation: MathValidationResult;
  source_filename: string;
  model_used: string;
  ocr_provider_used?: "llamaparse" | "fallback_ocr";
  raw_text?: string;
}

export interface ReconciliationAlert {
  id: string;
  severity: "high" | "medium" | "low";
  alert_type: "MISSING_PDF" | "DUPLICATE_INVOICE" | "UNPAID_EXPENSE";
  title: string;
  description: string;
  transaction_ids: number[];
  invoice_number?: string | null;
}

export interface TrendPoint {
  label: string;
  revenue: number;
  expenses: number;
  net: number;
}

export interface BreakdownPoint {
  name: string;
  amount: number;
}

export interface AnalyticsOverview {
  total_revenue: number;
  total_expenses: number;
  net_cash: number;
  pending_unpaid_count: number;
  pending_unpaid_amount: number;
  income_status_counts: Record<string, number>;
  refund_cancel_history: Transaction[];
  revenue_trends: {
    daily: TrendPoint[];
    weekly: TrendPoint[];
    monthly: TrendPoint[];
  };
  expense_by_vendor: BreakdownPoint[];
  expense_by_department: BreakdownPoint[];
  reconciliation_alerts: ReconciliationAlert[];
}
