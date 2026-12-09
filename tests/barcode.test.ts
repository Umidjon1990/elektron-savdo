import test from "node:test";
import assert from "node:assert/strict";
import { barcodeMatches, normalizeBarcode } from "../shared/barcode";

test("alphanumeric sotuv kodi matches", () => {
  assert.equal(barcodeMatches("ZN00002A4", "ZN00002A4"), true);
  assert.equal(barcodeMatches("zn00002a4", "ZN00002A4\r"), true);
  assert.equal(barcodeMatches("ZN00002A4", "ZN00A"), false);
  assert.equal(barcodeMatches("ZN00002A4", "00002"), false);
});
test("numeric codes keep leading-zero tolerance", () => {
  assert.equal(barcodeMatches("9789910093173", "9789910093173"), true);
  assert.equal(barcodeMatches("012345678905", "12345678905"), true);
  assert.equal(barcodeMatches("978-9910-09-317-3", "9789910093173"), true);
});
test("empty never matches", () => {
  assert.equal(barcodeMatches("", ""), false);
  assert.equal(normalizeBarcode(null), "");
});
