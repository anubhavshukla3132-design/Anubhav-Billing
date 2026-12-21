const fs = require('fs');
const path = require('path');
const { toAmount, lineValues } = require('../utils/billingMath');

let cachedLogoDataUri = null;
function getStoreLogoDataUri() {
  if (cachedLogoDataUri !== null) return cachedLogoDataUri;
  try {
    const iconPath = path.join(__dirname, '..', '..', '..', 'frontend', 'public', 'icons', 'icon-192.png');
    const fallbackPath = path.join(__dirname, '..', '..', '..', 'frontend', 'public', 'Anubhav.png');
    const logoPath = fs.existsSync(iconPath) ? iconPath : fallbackPath;
    if (fs.existsSync(logoPath)) {
      const b64 = fs.readFileSync(logoPath).toString('base64');
      cachedLogoDataUri = `data:image/png;base64,${b64}`;
    } else {
      cachedLogoDataUri = '';
    }
  } catch (_e) {
    cachedLogoDataUri = '';
  }
  return cachedLogoDataUri;
}

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtAmount(value) {
  return toAmount(value).toFixed(2);
}

function normalizeItems(items) {
  const list = Array.isArray(items) ? items : [];
  return list
    .map((item) => ({
      productName: item?.productName || item?.name || '',
      packing: item?.packing || '',
      batchNo: item?.batchNo || '',
      exp: item?.exp || '',
      hsn: item?.hsn || '',
      gstRate: item?.gstRate ?? '',
      quantity: item?.quantity ?? '',
      mrp: item?.mrp ?? item?.price ?? '',
      discount: item?.discount ?? '',
      amount: item?.amount ?? item?.total ?? ''
    }))
    .filter((item) =>
      [
        item.productName,
        item.packing,
        item.batchNo,
        item.exp,
        item.quantity,
        item.mrp,
        item.discount,
        item.amount
      ].some((field) => String(field).trim() !== '')
    );
}

function chunk(items, size) {
  const pages = [];
  for (let i = 0; i < items.length; i += size) {
    pages.push(items.slice(i, i + size));
  }
  return pages;
}

function toWordsIndian(value) {
  const num = Math.floor(toAmount(value));
  if (!num) return 'Zero';

  const ones = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen'
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  function twoDigits(n) {
    if (n < 20) return ones[n];
    return `${tens[Math.floor(n / 10)]}${n % 10 ? ` ${ones[n % 10]}` : ''}`;
  }

  function threeDigits(n) {
    const hundred = Math.floor(n / 100);
    const rest = n % 100;
    if (!hundred) return twoDigits(rest);
    return `${ones[hundred]} Hundred${rest ? ` ${twoDigits(rest)}` : ''}`;
  }

  let n = num;
  const crore = Math.floor(n / 10000000);
  n %= 10000000;
  const lakh = Math.floor(n / 100000);
  n %= 100000;
  const thousand = Math.floor(n / 1000);
  n %= 1000;
  const hundredPart = n;

  const parts = [];
  if (crore) parts.push(`${twoDigits(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (hundredPart) parts.push(threeDigits(hundredPart));

  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

function resolveBillDate(value) {
  const provided = String(value || '').trim();
  if (provided) return provided;

  const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
  const now = new Date(Date.now() + IST_OFFSET_MS);
  const dd = String(now.getUTCDate()).padStart(2, '0');
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = now.getUTCFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function generateMedicalBillHTML(data) {
  const rowsPerPage = 20;
  const items = normalizeItems(data.items);
  const pagedItems = items.length ? chunk(items, rowsPerPage) : [[]];
  const billDate = resolveBillDate(data.billDate);
  const footerNote = String(data.footerNote || '').trim();
  const signatoryName = String(data.signatoryName || 'Anubhav Shukla').trim();
  const paymentMode = String(data.paymentMode || 'Cash').trim();
  const paymentStatus = String(data.paymentStatus || 'Paid').trim();
  const showLogo = data.showLogoOnBill !== false;
  const showStamp = data.showPaidStamp !== false;
  const logoUri = showLogo ? (data.storeLogo || getStoreLogoDataUri()) : '';
  const themeColor = /^#[0-9a-fA-F]{6}$/.test(String(data.invoiceThemeColor || '')) ? data.invoiceThemeColor : '#60dde5';
  const jurisdictionCity = String(data.jurisdictionCity || 'Lucknow').trim();
  const termsLine1 = String(data.termsLine1 || 'Goods once sold will not be taken back.').trim();
  const termsLine2 = String(data.termsLine2 || 'We believe in quality and best service.').trim();

  let runningNetTotal = 0;
  let runningGrossTotal = 0;
  let runningGstTotal = 0;

  const stampLabel = paymentStatus === 'Paid' ? 'PAID' : paymentStatus === 'Partial' ? 'PARTIAL DUE' : 'CREDIT DUE';
  const stampClass = paymentStatus === 'Paid' ? 'stamp-paid' : 'stamp-due';

  const pagesHTML = pagedItems
    .map((pageItems, pageIndex) => {
      const filledPageItems = [...pageItems];
      while (filledPageItems.length < rowsPerPage) {
        filledPageItems.push(null);
      }

      const itemRows = filledPageItems
        .map((item, idx) => {
          if (!item) {
            return `
              <tr class="filler-row">
                <td class="c">${pageIndex * rowsPerPage + idx + 1}</td>
                <td>&nbsp;</td>
                <td class="c">&nbsp;</td>
                <td class="c">&nbsp;</td>
                <td class="c">&nbsp;</td>
                <td class="c">&nbsp;</td>
                <td class="r">&nbsp;</td>
                <td class="r">&nbsp;</td>
                <td class="r">&nbsp;</td>
              </tr>
            `;
          }

          const rowNo = pageIndex * rowsPerPage + idx + 1;
          const { gross, net, gstAmount } = lineValues(item);

          runningGrossTotal += gross;
          runningNetTotal += net;
          runningGstTotal += gstAmount;

          const nameWithHsn = item.hsn
            ? `${esc(item.productName)} <span class="hsn-tag">[${esc(item.hsn)}]</span>`
            : esc(item.productName);

          return `
            <tr>
              <td class="c">${rowNo}</td>
              <td>${nameWithHsn}</td>
              <td class="c">${esc(item.packing)}</td>
              <td class="c">${esc(item.batchNo)}</td>
              <td class="c">${esc(item.exp)}</td>
              <td class="c">${esc(item.quantity)}</td>
              <td class="r">${esc(item.mrp)}</td>
              <td class="r">${item.discount ? esc(item.discount) + '%' : ''}</td>
              <td class="r">${fmtAmount(net)}</td>
            </tr>
          `;
        })
        .join('');

      const isLastPage = pageIndex === pagedItems.length - 1;
      const subtotal = runningGrossTotal;
      const grandTotal = runningNetTotal;
      const lessDiscount = Math.max(0, subtotal - grandTotal);

      const gstSummaryLine =
        runningGstTotal > 0
          ? `<div class="note-line">Incl. GST (CGST ₹${fmtAmount(runningGstTotal / 2)} + SGST ₹${fmtAmount(runningGstTotal / 2)})</div>`
          : '';

      const totalsHtml = isLastPage
        ? `
          <div class="summary-col">
            <div class="summary-row"><span>SUB TOTAL</span><strong>${fmtAmount(subtotal)}</strong></div>
            <div class="summary-row"><span>LESS DISCOUNT</span><strong>${fmtAmount(lessDiscount)}</strong></div>
            <div class="summary-row grand"><span>GRAND TOTAL</span><strong>₹ ${fmtAmount(grandTotal)}</strong></div>
          </div>
        `
        : `
          <div class="summary-col">
            <div class="summary-row grand"><span>C/F TOTAL</span><strong>₹ ${fmtAmount(grandTotal)}</strong></div>
          </div>
        `;

      const amountInWords = `Rupees ${toWordsIndian(grandTotal)} Only`;

      return `
        <section class="sheet ${!isLastPage ? 'page-break' : ''}">
          <div class="bill-box">
            ${showStamp && isLastPage ? `<div class="status-stamp ${stampClass}">${esc(stampLabel)}</div>` : ''}
            <div class="top-header">
              <div class="store-left-wrap">
                ${logoUri ? `<img src="${logoUri}" class="store-logo" alt="Store Logo" />` : ''}
                <div class="store-left">
                  <h1>${esc(data.storeName || 'KRISHNA MEDICAL STORE')}</h1>
                  <div class="store-subline">${esc(data.storeTagline || 'Shop No. CP-1, LGF-22, Jeevan Plaza')}</div>
                  <div class="store-subline">${esc(data.storeAddress || 'Vipul Khand-2, Gomti Nagar, Lucknow - 226010')}</div>
                  <div class="store-subline">${esc(data.storePhone || 'Phone: +91 9559953132')}</div>
                  <div class="store-subline">${esc(data.storeEmail || 'Email: krishnamedicalstoregtl@gmail.com')}</div>
                </div>
              </div>
              <div class="store-right">
                <div class="meta-line"><span class="meta-label">GSTIN</span><span class="meta-sep">:</span><span class="meta-value">${esc(data.gstin || '09FICPP4622N1ZR')}</span></div>
                <div class="meta-line"><span class="meta-label">DL NO.</span><span class="meta-sep">:</span><span class="meta-value">${esc(data.drugLicense1 || 'UP32200005490')}</span></div>
                <div class="meta-line"><span class="meta-label">DL NO.</span><span class="meta-sep">:</span><span class="meta-value">${esc(data.drugLicense2 || 'UP32210005485')}</span></div>
                <div class="meta-line"><span class="meta-label">PAYMENT</span><span class="meta-sep">:</span><span class="meta-value">${esc(paymentMode)} (${esc(paymentStatus)})</span></div>
              </div>
            </div>

            <div class="patient-row">
              <div class="patient-col">
                <div class="meta-line"><span class="meta-label">Patient Name :</span><span class="meta-value">${esc(data.patientName || 'Walk-in')}</span></div>
                <div class="meta-line"><span class="meta-label">Dr. Name :</span><span class="meta-value">${esc(data.doctorName || '')}</span></div>
              </div>
              <div class="patient-col">
                <div class="meta-line wrap"><span class="meta-label">Patient Add :</span><span class="meta-value">${esc(data.patientAddress || '')}</span></div>
                <div class="meta-line"><span class="meta-label">Patient Mobile :</span><span class="meta-value">${esc(data.patientMobile || '')}</span></div>
              </div>
              <div class="bill-meta">
                <div class="meta-line"><span class="meta-label">BILL NO :</span><span class="meta-value">${esc(data.billNo || '')}</span></div>
                <div class="meta-line"><span class="meta-label">Date :</span><span class="meta-value">${esc(billDate)}</span></div>
              </div>
            </div>

            <table class="items-table">
              <thead>
                <tr>
                  <th class="w-sno">Sr.</th>
                  <th class="w-name">Product Name</th>
                  <th class="w-pack">Packing</th>
                  <th class="w-batch">Batch No</th>
                  <th class="w-exp">Exp</th>
                  <th class="w-qty">Quantity</th>
                  <th class="w-mrp">M.R.P.</th>
                  <th class="w-disc">Disc%</th>
                  <th class="w-amt">Amount</th>
                </tr>
              </thead>
              <tbody>
                ${itemRows}
              </tbody>
            </table>

            <div class="bottom-block">
              <div class="notes-col">
                ${termsLine1 ? `<div class="note-line">${esc(termsLine1)}</div>` : ''}
                ${termsLine2 ? `<div class="note-line">${esc(termsLine2)}</div>` : ''}
                ${jurisdictionCity ? `<div class="note-line">Subject to ${esc(jurisdictionCity)} jurisdiction only.</div>` : ''}
                ${gstSummaryLine}
                <div class="note-line words">${esc(amountInWords)}</div>
              </div>

              <div class="sign-col">
                ${data.upiQrCodeUrl ? `<img src="${data.upiQrCodeUrl}" style="width: 44px; height: 44px; margin: 2px auto 0; display: block;" alt="Pay via UPI">` : ''}
                <div class="signature-wrap">
                  <div class="signature-script">${esc(signatoryName)}</div>
                  <div class="signature">Signatory</div>
                </div>
              </div>

              ${totalsHtml}
            </div>
          </div>

          ${footerNote ? `<div class="footer-note">${esc(footerNote)}</div>` : ''}
        </section>
      `;
    })
    .join('\n');

  return `<!doctype html>
<html>
<head>
  <meta charset="UTF-8" />
  <style>
    @page { size: A4; margin: 0; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      font-family: "Times New Roman", Times, serif;
      color: #111;
      font-size: 11.5px;
      background: #fff;
      display: flex;
      flex-direction: column;
      align-items: center;
    }
    .sheet {
      width: 210mm;
      min-height: 297mm;
      margin: 0 auto;
      padding: 9mm 12mm 7mm;
      page-break-inside: avoid;
      position: relative;
    }
    .page-break { page-break-after: always; }
    .bill-box {
      width: 100%;
      border: 1px solid #959595;
      position: relative;
    }
    .status-stamp {
      position: absolute;
      right: 26px;
      bottom: 94px;
      font-family: Arial, sans-serif;
      font-size: 15px;
      font-weight: 900;
      letter-spacing: 2px;
      padding: 3px 10px;
      border-radius: 6px;
      transform: rotate(-10deg);
      opacity: 0.22;
      pointer-events: none;
      z-index: 2;
    }
    .stamp-paid {
      color: #059669;
      border: 2.5px solid #059669;
    }
    .stamp-due {
      color: #dc2626;
      border: 2.5px solid #dc2626;
    }
    .top-header {
      display: grid;
      grid-template-columns: 1fr 270px;
      border-bottom: 2px solid #000;
      min-height: 116px;
    }
    .store-left-wrap {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 6px 10px;
    }
    .store-logo {
      width: 62px;
      height: 62px;
      object-fit: contain;
      flex-shrink: 0;
    }
    .store-left {
      line-height: 1.25;
      min-width: 0;
    }
    .store-right {
      padding: 6px 10px;
      line-height: 1.25;
      display: grid;
      align-content: center;
      gap: 4px;
    }
    .store-left h1 {
      margin: 0 0 4px;
      font-size: 26px;
      line-height: 1;
      font-weight: 700;
    }
    .store-subline {
      margin: 2px 0;
      font-size: 11.5px;
      line-height: 1.2;
    }
    .store-right .meta-line {
      grid-template-columns: 74px 10px 1fr;
      gap: 4px;
      align-items: baseline;
      margin: 0;
      font-size: 11.5px;
      line-height: 1.2;
    }
    .store-right .meta-label { font-size: 11.5px; }
    .store-right .meta-sep { text-align: center; font-weight: 700; color: #1e1e1e; }
    .store-right .meta-value { font-size: 11.5px; white-space: nowrap; }
    .patient-row {
      display: grid;
      grid-template-columns: 1fr 1fr 215px;
      border-bottom: 1px solid #959595;
      min-height: 74px;
    }
    .patient-col,
    .bill-meta {
      padding: 6px 8px;
      line-height: 1.3;
      font-size: 12px;
    }
    .patient-col .meta-line,
    .bill-meta .meta-line { margin: 0 0 5px; }
    .meta-line {
      display: grid;
      grid-template-columns: 100px 1fr;
      gap: 6px;
      align-items: start;
    }
    .meta-label { font-weight: 700; color: #1e1e1e; white-space: nowrap; }
    .meta-value { min-width: 0; word-wrap: break-word; white-space: normal; }
    .meta-line.wrap .meta-value { white-space: normal; line-height: 1.2; }
    .bill-meta { font-size: 13px; font-weight: 700; line-height: 1.2; }
    .items-table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
    }
    .items-table th,
    .items-table td {
      border-right: 1px solid #959595;
      padding: 2px 4px;
      height: 22px;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
      font-size: 10.5px;
      font-family: "Courier New", Courier, monospace;
    }
    .items-table th:last-child,
    .items-table td:last-child { border-right: none; }
    .items-table th {
      background: ${themeColor};
      border-bottom: 1px solid #6b6b6b;
      font-family: "Times New Roman", Times, serif;
      font-size: 11px;
      font-weight: 700;
      text-align: left;
      letter-spacing: 0.1px;
    }
    .hsn-tag { font-size: 8.5px; color: #555; }
    .c { text-align: center; }
    .r { text-align: right; }
    .w-sno { width: 5%; text-align: center; }
    .w-name { width: 30%; }
    .w-pack { width: 10%; text-align: center; }
    .w-batch { width: 11%; text-align: center; }
    .w-exp { width: 8%; text-align: center; }
    .w-qty { width: 10%; text-align: center; }
    .w-mrp { width: 9%; text-align: right; }
    .w-disc { width: 7%; text-align: right; }
    .w-amt { width: 10%; text-align: right; }
    .bottom-block {
      display: grid;
      grid-template-columns: 1.6fr 1fr 1fr;
      min-height: 84px;
      border-top: 1px solid #959595;
    }
    .notes-col,
    .sign-col,
    .summary-col { border-right: 1px solid #959595; }
    .notes-col { padding: 4px 6px; font-size: 9.5px; line-height: 1.35; }
    .note-line.words { font-size: 10.5px; margin-top: 6px; font-weight: 700; }
    .sign-col {
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      padding: 4px 6px;
      text-align: center;
      font-size: 12px;
      font-weight: 700;
    }
    .signature-script {
      font-family: "Brush Script MT", "Segoe Script", "Apple Chancery", cursive;
      font-size: 17px;
      font-style: italic;
      font-weight: 600;
      padding-bottom: 2px;
      color: #374151;
    }
    .summary-col { border-right: none; display: flex; flex-direction: column; }
    .summary-row {
      flex: 1;
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 1px solid #959595;
      padding: 0 6px;
      font-size: 11.5px;
      font-weight: 700;
      line-height: 1;
      font-family: "Times New Roman", Times, serif;
      letter-spacing: 0.2px;
    }
    .summary-row:last-child { border-bottom: none; }
    .summary-row.grand { font-size: 12px; }
    .footer-note {
      text-align: center;
      margin-top: 3px;
      font-style: italic;
      font-size: 10px;
      font-weight: 700;
    }
  </style>
</head>
<body>
${pagesHTML}
</body>
</html>`;
}

function generateThermalBillHTML(data) {
  const items = normalizeItems(data.items);
  const billDate = resolveBillDate(data.billDate);
  const paymentMode = String(data.paymentMode || 'Cash').trim();
  const paymentStatus = String(data.paymentStatus || 'Paid').trim();

  let subtotal = 0;
  let grandTotal = 0;
  let gstTotal = 0;

  const rowsHtml = items
    .map((item) => {
      const { gross, net, gstAmount } = lineValues(item);
      subtotal += gross;
      grandTotal += net;
      gstTotal += gstAmount;
      return `
        <tr>
          <td class="name">
            <div>${esc(item.productName)}</div>
            <div class="sub">${esc(item.batchNo || '')} ${item.exp ? 'Exp:' + esc(item.exp) : ''}</div>
          </td>
          <td class="c">${esc(item.quantity)}</td>
          <td class="r">${fmtAmount(item.mrp)}</td>
          <td class="r">${fmtAmount(net)}</td>
        </tr>
      `;
    })
    .join('');

  const discount = Math.max(0, subtotal - grandTotal);

  return `<!doctype html>
<html>
<head>
  <meta charset="UTF-8" />
  <style>
    @page { size: 80mm auto; margin: 2mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 2mm;
      width: 76mm;
      font-family: "Courier New", Courier, monospace;
      font-size: 10px;
      color: #000;
      background: #fff;
    }
    .center { text-align: center; }
    .r { text-align: right; }
    .c { text-align: center; }
    h1 { margin: 0 0 2px; font-size: 14px; font-weight: 700; }
    .meta { font-size: 9px; line-height: 1.3; }
    .divider { border-top: 1px dashed #000; margin: 5px 0; }
    table { width: 100%; border-collapse: collapse; }
    th { border-bottom: 1px dashed #000; padding: 3px 1px; font-size: 9px; text-align: left; }
    td { padding: 3px 1px; vertical-align: top; font-size: 9.5px; }
    .sub { font-size: 8px; color: #333; }
    .totals-row { display: flex; justify-content: space-between; font-size: 10px; margin: 2px 0; }
    .totals-row.grand { font-size: 12px; font-weight: 700; border-top: 1px dashed #000; border-bottom: 1px dashed #000; padding: 4px 0; margin: 4px 0; }
    .qr { display: block; margin: 6px auto 2px; width: 72px; height: 72px; }
  </style>
</head>
<body>
  <div class="center">
    <h1>${esc(data.storeName || 'KRISHNA MEDICAL STORE')}</h1>
    <div class="meta">${esc(data.storeTagline || '')}</div>
    <div class="meta">${esc(data.storeAddress || '')}</div>
    <div class="meta">${esc(data.storePhone || '')}</div>
    <div class="meta">GSTIN: ${esc(data.gstin || '')}</div>
    <div class="meta">DL: ${esc(data.drugLicense1 || '')}</div>
  </div>
  <div class="divider"></div>
  <div class="meta">
    <div><strong>Bill:</strong> ${esc(data.billNo || '')} &nbsp; <strong>Date:</strong> ${esc(billDate)}</div>
    <div><strong>Patient:</strong> ${esc(data.patientName || 'Walk-in')} ${data.patientMobile ? `(${esc(data.patientMobile)})` : ''}</div>
    ${data.doctorName ? `<div><strong>Dr:</strong> ${esc(data.doctorName)}</div>` : ''}
    <div><strong>Pay:</strong> ${esc(paymentMode)} (${esc(paymentStatus)})</div>
  </div>
  <div class="divider"></div>
  <table>
    <thead>
      <tr>
        <th style="width:46%">Item</th>
        <th class="c" style="width:14%">Qty</th>
        <th class="r" style="width:18%">MRP</th>
        <th class="r" style="width:22%">Amt</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
  <div class="divider"></div>
  <div class="totals-row"><span>Sub Total</span><span>₹${fmtAmount(subtotal)}</span></div>
  ${discount > 0 ? `<div class="totals-row"><span>Discount</span><span>-₹${fmtAmount(discount)}</span></div>` : ''}
  ${gstTotal > 0 ? `<div class="totals-row"><span>Incl. GST</span><span>₹${fmtAmount(gstTotal)}</span></div>` : ''}
  <div class="totals-row grand"><span>GRAND TOTAL</span><span>₹${fmtAmount(grandTotal)}</span></div>
  <div class="center meta" style="margin-top:4px;"><strong>${esc(`Rupees ${toWordsIndian(grandTotal)} Only`)}</strong></div>
  ${data.upiQrCodeUrl ? `<img class="qr" src="${data.upiQrCodeUrl}" alt="UPI QR"><div class="center meta">Scan to Pay via UPI</div>` : ''}
  <div class="center meta" style="margin-top:6px;">Thank you! Get well soon.</div>
</body>
</html>`;
}

function generateZReportHTML(report, settings = {}) {
  const modeRows = (report.paymentModes || [])
    .map(
      (m) => `
      <tr>
        <td>${esc(m.mode)}</td>
        <td class="c">${m.count}</td>
        <td class="r">₹${fmtAmount(m.total)}</td>
      </tr>
    `
    )
    .join('');

  return `<!doctype html>
<html>
<head>
  <meta charset="UTF-8" />
  <style>
    @page { size: 80mm auto; margin: 2mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 3mm;
      width: 76mm;
      font-family: "Courier New", Courier, monospace;
      font-size: 10.5px;
      color: #000;
      background: #fff;
    }
    .center { text-align: center; }
    .r { text-align: right; }
    .c { text-align: center; }
    h1 { margin: 0 0 2px; font-size: 14px; font-weight: 700; }
    h2 { margin: 2px 0; font-size: 12px; font-weight: 700; }
    .divider { border-top: 1px dashed #000; margin: 6px 0; }
    .row { display: flex; justify-content: space-between; margin: 3px 0; }
    .row.bold { font-weight: 700; font-size: 11.5px; }
    table { width: 100%; border-collapse: collapse; margin: 4px 0; }
    th { border-bottom: 1px dashed #000; text-align: left; padding: 2px 0; font-size: 9.5px; }
    td { padding: 2px 0; font-size: 10px; }
  </style>
</head>
<body>
  <div class="center">
    <h1>${esc(settings.storeName || 'KRISHNA MEDICAL STORE')}</h1>
    <h2>DAY-END Z-REPORT</h2>
    <div>Date: <strong>${esc(report.date)}</strong> (IST)</div>
  </div>
  <div class="divider"></div>
  <div class="row"><span>Total Invoices</span><strong>${report.billCount}</strong></div>
  <div class="row"><span>Gross Sales</span><span>₹${fmtAmount(report.grossSales)}</span></div>
  <div class="row"><span>Discounts Given</span><span>-₹${fmtAmount(report.totalDiscount)}</span></div>
  <div class="row"><span>Returns / Refunds</span><span>-₹${fmtAmount(report.totalReturned)}</span></div>
  <div class="row bold"><span>Net Sales</span><span>₹${fmtAmount(report.netSales)}</span></div>
  <div class="row"><span>Incl. GST</span><span>₹${fmtAmount(report.totalGst)}</span></div>
  ${report.estimatedProfit !== undefined ? `<div class="row bold"><span>Est. Profit</span><span>₹${fmtAmount(report.estimatedProfit)}</span></div>` : ''}
  <div class="divider"></div>
  <div class="center"><strong>PAYMENT BREAKDOWN</strong></div>
  <table>
    <thead>
      <tr><th>Mode</th><th class="c">Bills</th><th class="r">Amount</th></tr>
    </thead>
    <tbody>${modeRows || '<tr><td colspan="3" class="center">No bills</td></tr>'}</tbody>
  </table>
  <div class="divider"></div>
  <div class="row"><span>Cash Collected</span><strong>₹${fmtAmount(report.cashTotal)}</strong></div>
  <div class="row"><span>UPI / Card Collected</span><strong>₹${fmtAmount(report.digitalTotal)}</strong></div>
  <div class="row"><span>Credit (Due)</span><strong>₹${fmtAmount(report.creditTotal)}</strong></div>
  <div class="divider"></div>
  <div class="center" style="font-size: 9px;">Generated: ${esc(new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }))}</div>
</body>
</html>`;
}

module.exports = {
  generateMedicalBillHTML,
  generateThermalBillHTML,
  generateZReportHTML
};
