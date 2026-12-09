// One matching rule for every scan source (USB/Bluetooth keyboard scanner,
// phone camera, manual typing). Codes may be numeric (EAN/ISBN) or
// alphanumeric (sotuv kodi such as ZN00002A4), so letters must be preserved.
export function normalizeBarcode(value: string | null | undefined): string {
  return (value ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "");
}

export function barcodeMatches(productBarcode: string | null | undefined, scanned: string | null | undefined): boolean {
  const a = normalizeBarcode(productBarcode);
  const b = normalizeBarcode(scanned);
  if (!a || !b) return false;
  if (a === b) return true;
  // EAN-13 vs UPC-A leading zero difference applies to purely numeric codes only.
  if (/^\d+$/.test(a) && /^\d+$/.test(b)) return a === "0" + b || "0" + a === b;
  return false;
}
