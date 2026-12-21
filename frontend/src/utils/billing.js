import { API_BASE } from '../config.js';

export const ITEMS_PER_PAGE = 20;
export const MAX_PAGES_PER_BILL = 3;
export const MAX_BILL_ITEMS = ITEMS_PER_PAGE * MAX_PAGES_PER_BILL; // 60 medicines max per bill

export function unitsPerPack(packing) {
  const text = String(packing || '').trim();
  if (!text) return 1;

  const parts = text
    .split(/[^0-9.]+/)
    .map((part) => Number(part))
    .filter((n) => Number.isFinite(n) && n > 0);

  if (!parts.length) return 1;
  return parts.reduce((acc, value) => acc * value, 1);
}

export function computeAmount(item) {
  const qty = Number(item.quantity) || 0;
  const mrp = Number(item.mrp) || 0;
  const discount = Math.min(100, Math.max(0, Number(item.discount) || 0));
  const packUnits = unitsPerPack(item.packing);

  const hasRate = qty > 0 && mrp > 0;
  if (!hasRate) return item.manual ? item.amount : '';

  const amount = (qty / packUnits) * mrp * (1 - discount / 100);
  return amount ? amount.toFixed(2) : '';
}

export function getExpiryClass(exp) {
  if (!exp) return '';
  const parts = String(exp).trim().split('/');
  if (parts.length !== 2) return '';
  const month = parseInt(parts[0], 10);
  const year = parseInt(parts[1], 10);
  if (!month || !year || month < 1 || month > 12) return '';
  const fullYear = year < 100 ? 2000 + year : year;
  const expiryDate = new Date(fullYear, month, 0, 23, 59, 59, 999);
  const now = new Date();
  const threeMonths = new Date();
  threeMonths.setMonth(threeMonths.getMonth() + 3);
  if (expiryDate < now) return 'expiry-expired';
  if (expiryDate <= threeMonths) return 'expiry-warning';
  return 'expiry-ok';
}

export function getExpiryLabel(exp) {
  const cls = getExpiryClass(exp);
  if (cls === 'expiry-expired') return ' ⛔ Expired';
  if (cls === 'expiry-warning') return ' ⚠️ Expiring Soon';
  return '';
}

export function triggerBlobDownload(blob, filename) {
  if (!blob) return false;
  // Force octet-stream on the temporary download link so browsers & PWAs save the file instead of opening it inline.
  const downloadBlob = new Blob([blob], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(downloadBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 15000);
  return true;
}

export async function downloadAuthenticatedFile(path, filename) {
  const res = await fetch(`${API_BASE}${path}`, { credentials: 'include' });
  if (res.status === 401) {
    const err = new Error('Unauthorized');
    err.status = 401;
    throw err;
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || 'Download failed');
  }
  const blob = await res.blob();
  triggerBlobDownload(blob, filename);
}

export function normalizeIndianPhone(phone) {
  let digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  // Strip trunk/IDD leading zeros (e.g. 09076823328 -> 9076823328, 00919076823328 -> 919076823328)
  digits = digits.replace(/^0+/, '');
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return digits;
  if (digits.length > 10) return digits;
  return '';
}

export function openWhatsAppBill({
  storeName = 'KRISHNA MEDICAL STORE',
  billNo,
  billDate,
  patientName,
  patientMobile,
  items = [],
  grandTotal,
  paymentMode,
  paymentStatus,
  upiId
}) {
  const phone = normalizeIndianPhone(patientMobile);
  const lines = [
    `*${storeName}*`,
    `Invoice: *${billNo}* | Date: ${billDate || ''}`,
    `Patient: ${patientName || 'Walk-in'}`,
    `---`
  ];

  items
    .filter((i) => i && (i.productName || i.name))
    .forEach((i, idx) => {
      const name = i.productName || i.name;
      const amt = Number(i.amount ?? i.total ?? 0).toFixed(2);
      lines.push(`${idx + 1}. ${name} x${i.quantity || 1} = ₹${amt}`);
    });

  lines.push(`---`);
  lines.push(`*Total: ₹${Number(grandTotal || 0).toFixed(2)}* (${paymentMode || 'Cash'} - ${paymentStatus || 'Paid'})`);
  if (paymentStatus !== 'Paid' && upiId) {
    lines.push(`Pay via UPI: ${upiId}`);
  }
  lines.push(`Thank you! Get well soon.`);

  const url = phone
    ? `https://wa.me/${phone}?text=${encodeURIComponent(lines.join('\n'))}`
    : `https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`;
  window.open(url, '_blank', 'noopener,noreferrer');
  return { phone, url };
}

export function openWhatsAppReminder({ storeName = 'KRISHNA MEDICAL STORE', billNo, patientName, patientMobile, dueAmount, upiId }) {
  const phone = normalizeIndianPhone(patientMobile);
  const msg = [
    `Namaste ${patientName || ''},`,
    `Friendly reminder from *${storeName}* regarding pending balance of *₹${Number(dueAmount || 0).toFixed(2)}* for Invoice *${billNo}*.`,
    upiId ? `You can pay via UPI: *${upiId}*` : '',
    `Thank you!`
  ]
    .filter(Boolean)
    .join('\n');

  const url = phone
    ? `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`
    : `https://wa.me/?text=${encodeURIComponent(msg)}`;
  window.open(url, '_blank', 'noopener,noreferrer');
}

export async function sharePdfFile(blob, filename, title) {
  if (!blob || !navigator.share) return false;
  try {
    const file = new File([blob], filename, { type: 'application/pdf' });
    if (navigator.canShare && !navigator.canShare({ files: [file] })) return false;
    await navigator.share({ title, files: [file] });
    return true;
  } catch (_e) {
    return false;
  }
}

export function parseCsvToMedicines(csvText) {
  const lines = String(csvText || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((l) => l.trim() !== '');

  if (lines.length < 2) return [];

  const splitLine = (line) => {
    const cols = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        cols.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cols.push(current.trim());
    return cols;
  };

  const headers = splitLine(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));

  const pick = (rowObj, keys) => {
    for (const k of keys) {
      if (rowObj[k] !== undefined && rowObj[k] !== '') return rowObj[k];
    }
    return '';
  };

  const result = [];
  for (let i = 1; i < lines.length; i++) {
    const vals = splitLine(lines[i]);
    const raw = {};
    headers.forEach((h, idx) => {
      raw[h] = vals[idx] ?? '';
    });

    const name = pick(raw, ['name', 'medicinename', 'productname', 'medicine']);
    const price = Number(pick(raw, ['price', 'mrp', 'mrpinr']));
    if (!name || !Number.isFinite(price)) continue;

    result.push({
      name,
      batchNo: pick(raw, ['batchno', 'batch', 'batchnumber']) || 'NA',
      packing: pick(raw, ['packing', 'pack']) || '10 T',
      exp: pick(raw, ['exp', 'expiry', 'expdate']) || '12/26',
      barcode: pick(raw, ['barcode', 'ean', 'sku']) || '',
      purchasePrice: Number(pick(raw, ['purchaseprice', 'purchaserate', 'cost', 'costprice'])) || 0,
      price,
      stock: Number(pick(raw, ['stock', 'stockremaining', 'qty', 'quantity'])) || 0,
      hsn: pick(raw, ['hsn', 'hsncode']) || '',
      scheduleType: ['OTC', 'H', 'H1', 'X'].includes(String(pick(raw, ['schedule', 'scheduletype'])).toUpperCase())
        ? String(pick(raw, ['schedule', 'scheduletype'])).toUpperCase()
        : 'OTC',
      gstRate: Number(pick(raw, ['gst', 'gstrate', 'tax'])) || 0
    });
  }

  return result;
}
