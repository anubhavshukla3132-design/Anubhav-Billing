const ITEMS_PER_PAGE = 20;
const MAX_PAGES_PER_BILL = 3;
const MAX_BILL_ITEMS = ITEMS_PER_PAGE * MAX_PAGES_PER_BILL; // 60 medicines max per bill

function escapeRegex(value) {
  return String(value ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function toAmount(value) {
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
}

function round2(value) {
  return Math.round((toAmount(value) + Number.EPSILON) * 100) / 100;
}

function unitsPerPack(packing) {
  const text = String(packing || '').trim();
  if (!text) return 1;

  const parts = text
    .split(/[^0-9.]+/)
    .map((part) => Number(part))
    .filter((n) => Number.isFinite(n) && n > 0);

  if (!parts.length) return 1;
  return parts.reduce((acc, value) => acc * value, 1);
}

function lineValues(item) {
  const qty = toAmount(item?.quantity);
  const mrp = toAmount(item?.mrp ?? item?.price);
  const discountPct = Math.min(100, Math.max(0, toAmount(item?.discount)));
  const gstRate = Math.min(100, Math.max(0, toAmount(item?.gstRate)));
  const packUnits = unitsPerPack(item?.packing);

  const enteredAmount = toAmount(item?.amount ?? item?.total);
  const hasRateInputs = qty > 0 && mrp > 0;
  const grossFromRate = hasRateInputs ? (qty / packUnits) * mrp : 0;
  const netFromRate = grossFromRate * (1 - discountPct / 100);

  const gross = round2(hasRateInputs ? grossFromRate : enteredAmount);
  const net = round2(hasRateInputs ? netFromRate : enteredAmount);
  // MRP in Indian retail pharmacy is inclusive of GST; back-calculate tax component when gstRate is provided
  const gstAmount = gstRate > 0 ? round2((net * gstRate) / (100 + gstRate)) : 0;

  return { gross, net, gstRate, gstAmount };
}

function computeBillTotals(items) {
  const list = Array.isArray(items) ? items : [];
  let subtotal = 0;
  let finalTotal = 0;
  let gstTotal = 0;

  for (const item of list) {
    if (!item || !String(item.productName ?? item.name ?? '').trim()) continue;
    const { gross, net, gstAmount } = lineValues(item);
    subtotal += gross;
    finalTotal += net;
    gstTotal += gstAmount;
  }

  subtotal = round2(subtotal);
  finalTotal = round2(finalTotal);
  gstTotal = round2(gstTotal);
  const discount = round2(Math.max(0, subtotal - finalTotal));

  return {
    subtotal,
    discount,
    gstTotal,
    cgst: round2(gstTotal / 2),
    sgst: round2(gstTotal / 2),
    finalTotal
  };
}

function parseExpiryDate(exp) {
  if (!exp || typeof exp !== 'string') return null;
  const parts = exp.trim().split('/');
  if (parts.length !== 2) return null;
  const month = parseInt(parts[0], 10);
  const year = parseInt(parts[1], 10);
  if (!month || !year || month < 1 || month > 12) return null;
  const fullYear = year < 100 ? 2000 + year : year;
  // Last millisecond of that expiry month
  return new Date(fullYear, month, 0, 23, 59, 59, 999);
}

function getExpiryStatus(exp, now = new Date()) {
  const expiryDate = parseExpiryDate(exp);
  if (!expiryDate) return 'unknown';
  if (expiryDate < now) return 'expired';
  const threeMonths = new Date(now);
  threeMonths.setMonth(threeMonths.getMonth() + 3);
  if (expiryDate <= threeMonths) return 'expiring_soon';
  return 'ok';
}

function getISTBoundaries(referenceDate = new Date()) {
  const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
  const istNow = new Date(referenceDate.getTime() + IST_OFFSET_MS);
  const year = istNow.getUTCFullYear();
  const month = istNow.getUTCMonth();
  const day = istNow.getUTCDate();

  const startOfToday = new Date(Date.UTC(year, month, day, 0, 0, 0, 0) - IST_OFFSET_MS);
  const startOfMonth = new Date(Date.UTC(year, month, 1, 0, 0, 0, 0) - IST_OFFSET_MS);
  const startOf7DaysAgo = new Date(Date.UTC(year, month, day - 6, 0, 0, 0, 0) - IST_OFFSET_MS);

  return { startOfToday, startOfMonth, startOf7DaysAgo, istNow };
}

module.exports = {
  ITEMS_PER_PAGE,
  MAX_PAGES_PER_BILL,
  MAX_BILL_ITEMS,
  escapeRegex,
  toAmount,
  round2,
  unitsPerPack,
  lineValues,
  computeBillTotals,
  parseExpiryDate,
  getExpiryStatus,
  getISTBoundaries
};
