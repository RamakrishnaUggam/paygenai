export function normalizeHex(hex: string, fallback = "#091E53"): string {
  const cleaned = (hex || "").trim();
  if (/^#[0-9A-Fa-f]{6}$/.test(cleaned)) return cleaned.toUpperCase();
  if (/^#[0-9A-Fa-f]{3}$/.test(cleaned)) {
    return (
      "#" +
      cleaned
        .slice(1)
        .split("")
        .map((c) => c + c)
        .join("")
        .toUpperCase()
    );
  }
  return fallback;
}

export function getRelativeLuminance(hex: string): number {
  const normalized = normalizeHex(hex, "#FFFFFF").slice(1);
  const channels = [0, 2, 4].map((idx) => {
    const v = parseInt(normalized.slice(idx, idx + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

export function getContrastTextColor(
  bgHex: string,
  darkHex = "#091E53",
  lightHex = "#FFFFFF"
): string {
  return getRelativeLuminance(bgHex) > 0.42 ? darkHex : lightHex;
}

export function getReadableOnSurface(fgHex: string, surfaceHex: string): string {
  const fgLum = getRelativeLuminance(fgHex);
  const surfLum = getRelativeLuminance(surfaceHex);
  const lighter = Math.max(fgLum, surfLum);
  const darker = Math.min(fgLum, surfLum);
  const ratio = (lighter + 0.05) / (darker + 0.05);
  if (ratio >= 3.2) return normalizeHex(fgHex);
  return getContrastTextColor(surfaceHex, "#091E53", "#F8FAFC");
}

export function fontStyleToCss(fontStyle?: string): string {
  if (fontStyle === "classic_serif") return 'Georgia, "Times New Roman", Times, serif';
  if (fontStyle === "technical_mono") return 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  return '"Inter", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
}
