import type { CurrencyCode } from "../types";

export const CURRENCY_OPTIONS: { code: CurrencyCode; label: string; symbol: string }[] = [
  { code: "INR", label: "INR (₹) — Indian Rupee", symbol: "₹" },
  { code: "USD", label: "USD ($) — US Dollar", symbol: "$" },
  { code: "EUR", label: "EUR (€) — Euro", symbol: "€" },
  { code: "GBP", label: "GBP (£) — British Pound", symbol: "£" },
  { code: "AED", label: "AED — UAE Dirham", symbol: "AED " },
  { code: "SGD", label: "SGD (S$) — Singapore Dollar", symbol: "S$" },
  { code: "JPY", label: "JPY (¥) — Japanese Yen", symbol: "¥" },
  { code: "CAD", label: "CAD (C$) — Canadian Dollar", symbol: "C$" },
  { code: "AUD", label: "AUD (A$) — Australian Dollar", symbol: "A$" },
];

export function formatMoney(amount: number, currency: CurrencyCode | string = "INR"): string {
  const code = (currency || "INR").toUpperCase();
  try {
    return new Intl.NumberFormat(code === "INR" ? "en-IN" : "en-US", {
      style: "currency",
      currency: code,
      maximumFractionDigits: code === "JPY" ? 0 : 2,
    }).format(amount);
  } catch {
    return `${code} ${amount.toFixed(2)}`;
  }
}
