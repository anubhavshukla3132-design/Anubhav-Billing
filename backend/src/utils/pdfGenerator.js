const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');
const { toAmount, lineValues, ITEMS_PER_PAGE } = require('./billingMath');

let cachedLogoBuffer = null;

function getStoreLogoBuffer() {
  if (cachedLogoBuffer !== null) return cachedLogoBuffer;
  try {
    const iconPath = path.join(__dirname, '..', '..', '..', 'frontend', 'public', 'icons', 'icon-192.png');
    const fallbackPath = path.join(__dirname, '..', '..', '..', 'frontend', 'public', 'logo.png');
    const logoPath = fs.existsSync(iconPath) ? iconPath : fallbackPath;
    cachedLogoBuffer = fs.existsSync(logoPath) ? fs.readFileSync(logoPath) : Buffer.alloc(0);
  } catch (_e) {
    cachedLogoBuffer = Buffer.alloc(0);
  }
  return cachedLogoBuffer;
}

function dataUriToBuffer(uri) {
  if (!uri || typeof uri !== 'string') return null;
  const match = uri.match(/^data:image\/[a-zA-Z+]+;base64,(.+)$/);
  if (!match) return null;
  try {
    return Buffer.from(match[1], 'base64');
  } catch (_e) {
    return null;
  }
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

function collectPdfBuffer(doc, drawFn) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    try {
      drawFn(doc);
      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

function isLightHex(hex) {
  const clean = String(hex || '').replace('#', '');
  if (clean.length !== 6) return true;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b > 165;
}

/**
 * Generates a compact, auto-paginating, VIP-styled A4 medical bill PDF buffer using PDFKit.
 * - No empty placeholder rows: hugs actual billed medicines tightly for small bills.
 * - Automatically paginates onto multiple A4 pages when items exceed 1 page (up to ITEMS_PER_PAGE/page)
 *   with B/F & C/F running totals, repeated header/meta, and Page X of Y badges.
 */
async function generateMedicalBillPdf(data) {
  const doc = new PDFDocument({
    size: 'A4',
    margin: 28,
    autoFirstPage: true
  });

  return collectPdfBuffer(doc, () => {
    const items = normalizeItems(data.items);
    const billDate = resolveBillDate(data.billDate);
    const footerNote = String(data.footerNote || '').trim();
    const prescription = String(data.prescription || '').trim();
    const signatoryName = String(data.signatoryName || 'Anubhav Shukla').trim();
    const paymentMode = String(data.paymentMode || 'Cash').trim();
    const paymentStatus = String(data.paymentStatus || 'Paid').trim();
    const showLogo = data.showLogoOnBill !== false;
    const showStamp = data.showPaidStamp !== false;
    const logoBuf = showLogo
      ? dataUriToBuffer(data.storeLogo) || getStoreLogoBuffer()
      : null;
    const qrBuf = dataUriToBuffer(data.upiQrCodeUrl);
    const themeColor = /^#[0-9a-fA-F]{6}$/.test(String(data.invoiceThemeColor || ''))
      ? data.invoiceThemeColor
      : '#60dde5';
    const onThemeText = isLightHex(themeColor) ? '#0f172a' : '#ffffff';
    const jurisdictionCity = String(data.jurisdictionCity || 'Lucknow').trim();
    const termsLine1 = String(data.termsLine1 || 'Goods once sold will not be taken back.').trim();
    const termsLine2 = String(data.termsLine2 || 'We believe in quality and best service.').trim();

    const pageLeft = 28;
    const pageWidth = doc.page.width - 56; // 539.28 pt
    const boxTop = 26;
    const maxPageBottom = doc.page.height - (footerNote ? 42 : 26);

    const statusStyle =
      paymentStatus === 'Paid'
        ? { label: 'PAID', fg: '#166534', bg: '#dcfce7', border: '#86efac', stamp: '#16a34a' }
        : paymentStatus === 'Partial'
          ? { label: 'PARTIAL DUE', fg: '#92400e', bg: '#fef3c7', border: '#fcd34d', stamp: '#d97706' }
          : { label: 'CREDIT DUE', fg: '#991b1b', bg: '#fee2e2', border: '#fca5a5', stamp: '#dc2626' };

    // Precompute totals across all items (for TAX INVOICE label & item qty summary)
    let totalGstAll = 0;
    let totalQtyAll = 0;
    for (const it of items) {
      const { gstAmount } = lineValues(it);
      totalGstAll += gstAmount;
      totalQtyAll += toAmount(it.quantity) || 0;
    }
    const invoiceDocTitle = totalGstAll > 0 ? 'TAX INVOICE' : 'CASH MEMO';

    // Column definitions (exact sum = pageWidth)
    const cols = [
      { label: 'Sr.', w: 26, align: 'center' },
      { label: 'Product Name', w: 166, align: 'left' },
      { label: 'Pack', w: 48, align: 'center' },
      { label: 'Batch', w: 58, align: 'center' },
      { label: 'Exp', w: 42, align: 'center' },
      { label: 'Qty', w: 34, align: 'center' },
      { label: 'M.R.P.', w: 50, align: 'right' },
      { label: 'Disc%', w: 40, align: 'right' },
      { label: 'Amount', w: pageWidth - 464, align: 'right' }
    ];
    const nameColW = cols[1].w;

    // Height constants
    const accentH = 5;
    const headerH = 76;
    const patientH = 44;
    const rxTextH = prescription
      ? Math.min(28, doc.font('Helvetica').fontSize(7.5).heightOfString(`Rx / Note: ${prescription}`, { width: pageWidth - 24 }))
      : 0;
    const rxBandH = prescription ? Math.max(20, rxTextH + 8) : 0;
    const bfBandH = 20;
    const tableHeaderH = 22;
    const finalFooterH = 122;
    const contFooterH = 40;

    // Measure every item's dynamic row height so wrapped names never clip
    const measuredItems = items.map((item, globalIdx) => {
      doc.font('Helvetica-Bold').fontSize(8);
      const nameH = doc.heightOfString(String(item.productName || ''), { width: nameColW - 8 });
      const hasHsn = Boolean(item.hsn && String(item.hsn).trim());
      const rowH = Math.ceil(hasHsn ? Math.max(27, nameH + 17) : Math.max(23, nameH + 10));
      return { item, rowNo: globalIdx + 1, rowH };
    });

    // Height-aware + ITEMS_PER_PAGE pagination (keeps full footer space safe on every page)
    const pages = [];
    if (measuredItems.length === 0) {
      pages.push([]);
    } else {
      let current = [];
      let usedH = 0;

      for (const entry of measuredItems) {
        const bfH = pages.length > 0 ? bfBandH : 0;
        const maxBodyH = maxPageBottom - boxTop - (accentH + headerH + patientH + rxBandH + bfH + tableHeaderH + finalFooterH);

        if (current.length > 0 && (current.length >= ITEMS_PER_PAGE || usedH + entry.rowH > maxBodyH)) {
          pages.push(current);
          current = [];
          usedH = 0;
        }
        current.push(entry);
        usedH += entry.rowH;
      }
      if (current.length > 0) pages.push(current);
    }

    const totalPages = pages.length;
    let runningGrossTotal = 0;
    let runningNetTotal = 0;
    let runningGstTotal = 0;

    pages.forEach((pageEntries, pageIndex) => {
      if (pageIndex > 0) doc.addPage();
      const isLastPage = pageIndex === totalPages - 1;
      const bfH = pageIndex > 0 ? bfBandH : 0;
      const footerH = isLastPage ? finalFooterH : contFooterH;
      const rowsTotalH = pageEntries.length
        ? pageEntries.reduce((sum, e) => sum + e.rowH, 0)
        : 34;

      const boxHeight = accentH + headerH + patientH + rxBandH + bfH + tableHeaderH + rowsTotalH + footerH;
      const boxBottom = boxTop + boxHeight;

      // Subtle header background wash (clipped inside rounded outer border)
      doc.save();
      doc.roundedRect(pageLeft, boxTop, pageWidth, boxHeight, 6).clip();

      // Store header soft background
      doc.fillColor('#f8fafc').rect(pageLeft, boxTop + accentH, pageWidth, headerH).fill();

      // Top theme accent bar
      doc.fillColor(themeColor).rect(pageLeft, boxTop, pageWidth, accentH).fill();

      // Patient & Bill meta tinted band
      const patientBandTop = boxTop + accentH + headerH;
      doc.fillColor('#f1f5f9').rect(pageLeft, patientBandTop, pageWidth, patientH).fill();

      // Optional Rx strip background
      const rxTop = patientBandTop + patientH;
      if (rxBandH > 0) {
        doc.fillColor('#fffbeb').rect(pageLeft, rxTop, pageWidth, rxBandH).fill();
      }

      // Optional B/F strip background
      const bfTop = rxTop + rxBandH;
      if (bfH > 0) {
        doc.fillColor('#eef2ff').rect(pageLeft, bfTop, pageWidth, bfH).fill();
      }

      // Table Header background
      const tableTop = bfTop + bfH;
      doc.fillColor(themeColor).rect(pageLeft, tableTop, pageWidth, tableHeaderH).fill();

      // Footer subtle background on continuation pages
      const tableBodyBottom = tableTop + tableHeaderH + rowsTotalH;
      if (!isLastPage) {
        doc.fillColor('#f8fafc').rect(pageLeft, tableBodyBottom, pageWidth, footerH).fill();
      }

      doc.restore();

      // Outer rounded crisp border
      doc.lineWidth(1).strokeColor('#cbd5e1').roundedRect(pageLeft, boxTop, pageWidth, boxHeight, 6).stroke();

      // --- STORE HEADER CONTENT ---
      const headerTop = boxTop + accentH + 10;
      let textLeft = pageLeft + 12;
      if (logoBuf && logoBuf.length > 0) {
        try {
          doc.fillColor('#ffffff').lineWidth(0.6).strokeColor('#cbd5e1')
            .roundedRect(pageLeft + 12, headerTop, 48, 48, 5).fillAndStroke();
          doc.image(logoBuf, pageLeft + 15, headerTop + 3, { fit: [42, 42], align: 'center', valign: 'center' });
          textLeft = pageLeft + 68;
        } catch (_e) {
          // ignore invalid logo buffer
        }
      }

      doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(13.5)
        .text(String(data.storeName || 'KRISHNA MEDICAL STORE'), textLeft, headerTop, { width: 270, height: 17, ellipsis: true });
      doc.fillColor('#475569').font('Helvetica').fontSize(7.6)
        .text(String(data.storeTagline || 'Shop No. CP-1, LGF-22, Jeevan Plaza'), textLeft, headerTop + 17, { width: 270, height: 10, ellipsis: true })
        .text(String(data.storeAddress || 'Vipul Khand-2, Gomti Nagar, Lucknow - 226010'), textLeft, headerTop + 27, { width: 270, height: 10, ellipsis: true })
        .text(String(data.storePhone || 'Phone: +91 9559953132'), textLeft, headerTop + 37, { width: 270, height: 10, ellipsis: true })
        .text(String(data.storeEmail || 'Email: krishnamedicalstoregtl@gmail.com'), textLeft, headerTop + 47, { width: 270, height: 10, ellipsis: true });

      // Right Store Tax Badge & Meta
      const metaRightX = pageLeft + pageWidth - 190;
      doc.fillColor(themeColor).roundedRect(metaRightX, headerTop - 1, 90, 15, 3).fill();
      doc.fillColor(onThemeText).font('Helvetica-Bold').fontSize(7.5)
        .text(invoiceDocTitle, metaRightX, headerTop + 3, { width: 90, align: 'center' });

      if (totalPages > 1) {
        doc.fillColor('#e2e8f0').roundedRect(metaRightX + 95, headerTop - 1, 83, 15, 3).fill();
        doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(7.2)
          .text(`PAGE ${pageIndex + 1} OF ${totalPages}`, metaRightX + 95, headerTop + 3, { width: 83, align: 'center' });
      }

      const metaRows = [
        ['GSTIN', data.gstin || '09FICPP4622N1ZR'],
        ['DL NO. 1', data.drugLicense1 || 'UP32200005490'],
        ['DL NO. 2', data.drugLicense2 || 'UP32210005485']
      ];
      metaRows.forEach(([label, val], idx) => {
        const y = headerTop + 20 + idx * 12;
        doc.fillColor('#64748b').font('Helvetica-Bold').fontSize(7.5).text(label, metaRightX, y, { width: 44 });
        doc.fillColor('#0f172a').font('Helvetica').fontSize(7.5).text(`: ${String(val)}`, metaRightX + 44, y, { width: 136, height: 10, ellipsis: true });
      });

      // Divider below store header
      doc.lineWidth(0.75).strokeColor('#cbd5e1')
        .moveTo(pageLeft, patientBandTop).lineTo(pageLeft + pageWidth, patientBandTop).stroke();

      // --- PATIENT & BILL META BAND ---
      const pY = patientBandTop + 8;
      doc.fillColor('#64748b').font('Helvetica-Bold').fontSize(7.2)
        .text('PATIENT', pageLeft + 12, pY, { width: 45 });
      doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(8.4)
        .text(String(data.patientName || 'Walk-in'), pageLeft + 52, pY - 0.5, { width: 145, height: 11, ellipsis: true });

      doc.fillColor('#64748b').font('Helvetica-Bold').fontSize(7.2)
        .text('DR. NAME', pageLeft + 12, pY + 15, { width: 45 });
      doc.fillColor('#334155').font('Helvetica').fontSize(8)
        .text(String(data.doctorName || '-'), pageLeft + 52, pY + 14.5, { width: 145, height: 11, ellipsis: true });

      doc.fillColor('#64748b').font('Helvetica-Bold').fontSize(7.2)
        .text('ADDRESS', pageLeft + 204, pY, { width: 46 });
      doc.fillColor('#334155').font('Helvetica').fontSize(7.8)
        .text(String(data.patientAddress || '-'), pageLeft + 248, pY - 0.5, { width: 136, height: 11, ellipsis: true });

      doc.fillColor('#64748b').font('Helvetica-Bold').fontSize(7.2)
        .text('MOBILE', pageLeft + 204, pY + 15, { width: 46 });
      doc.fillColor('#0f172a').font('Helvetica').fontSize(8)
        .text(String(data.patientMobile || '-'), pageLeft + 248, pY + 14.5, { width: 136, height: 11, ellipsis: true });

      // Right Invoice Number + Date + Payment Pill
      const invX = pageLeft + 394;
      doc.fillColor('#64748b').font('Helvetica-Bold').fontSize(7.2).text('BILL NO.', invX, pY, { width: 42 });
      doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(8.4)
        .text(String(data.billNo || ''), invX + 40, pY - 0.5, { width: 96, height: 11, ellipsis: true });

      doc.fillColor('#64748b').font('Helvetica-Bold').fontSize(7.2).text('DATE', invX, pY + 15, { width: 42 });
      doc.fillColor('#0f172a').font('Helvetica').fontSize(8)
        .text(billDate, invX + 26, pY + 14.5, { width: 54 });

      // Payment pill badge (mode + status)
      const pillW = 54;
      doc.fillColor(statusStyle.bg).lineWidth(0.6).strokeColor(statusStyle.border)
        .roundedRect(invX + 82, pY + 12.5, pillW, 13, 3).fillAndStroke();
      doc.fillColor(statusStyle.fg).font('Helvetica-Bold').fontSize(6.1)
        .text(statusStyle.label, invX + 82, pY + 15.8, { width: pillW, align: 'center' });

      // --- OPTIONAL PRESCRIPTION / RX STRIP ---
      if (rxBandH > 0) {
        doc.lineWidth(0.5).strokeColor('#fde68a')
          .moveTo(pageLeft, rxTop).lineTo(pageLeft + pageWidth, rxTop).stroke();
        doc.fillColor('#92400e').font('Helvetica-Bold').fontSize(7.3)
          .text('Rx / Note:', pageLeft + 12, rxTop + 5, { width: 46 });
        doc.fillColor('#451a03').font('Helvetica').fontSize(7.3)
          .text(prescription, pageLeft + 56, rxTop + 5, { width: pageWidth - 68, height: rxBandH - 7, ellipsis: true });
      }

      // --- OPTIONAL BROUGHT FORWARD (B/F) STRIP ON PAGE 2+ ---
      if (bfH > 0) {
        doc.lineWidth(0.5).strokeColor('#c7d2fe')
          .moveTo(pageLeft, bfTop).lineTo(pageLeft + pageWidth, bfTop).stroke();
        doc.fillColor('#3730a3').font('Helvetica-Bold').fontSize(7.6)
          .text(`Continued from Page ${pageIndex}`, pageLeft + 12, bfTop + 6, { width: 220 });
        doc.fillColor('#1e1b4b').font('Helvetica-Bold').fontSize(7.8)
          .text(`Brought Forward (B/F) :  Rs. ${fmtAmount(runningNetTotal)}`, pageLeft + pageWidth - 220, bfTop + 6, { width: 208, align: 'right' });
      }

      // --- TABLE HEADER ---
      doc.lineWidth(0.75).strokeColor('#94a3b8')
        .moveTo(pageLeft, tableTop).lineTo(pageLeft + pageWidth, tableTop).stroke();

      let colX = pageLeft;
      cols.forEach((c) => {
        doc.fillColor(onThemeText).font('Helvetica-Bold').fontSize(7.8)
          .text(c.label, colX + 4, tableTop + 7, { width: c.w - 8, align: c.align });
        colX += c.w;
      });

      // Vertical subtle column separators in table body
      const tableBodyTop = tableTop + tableHeaderH;
      colX = pageLeft;
      cols.forEach((c, idx) => {
        if (idx > 0) {
          doc.lineWidth(0.4).strokeColor('#e2e8f0')
            .moveTo(colX, tableBodyTop).lineTo(colX, tableBodyBottom).stroke();
        }
        colX += c.w;
      });

      // --- DYNAMIC ITEM ROWS (ZERO EMPTY PLACEHOLDER ROWS) ---
      if (pageEntries.length === 0) {
        doc.fillColor('#94a3b8').font('Helvetica-Oblique').fontSize(8.5)
          .text('No medicines added to this bill.', pageLeft, tableBodyTop + 12, { width: pageWidth, align: 'center' });
      } else {
        let curY = tableBodyTop;
        pageEntries.forEach((entry, idx) => {
          const { item, rowNo, rowH } = entry;
          const { gross, net, gstAmount } = lineValues(item);
          runningGrossTotal += gross;
          runningNetTotal += net;
          runningGstTotal += gstAmount;

          if (idx % 2 === 1) {
            doc.fillColor('#f8fafc').rect(pageLeft + 0.8, curY, pageWidth - 1.6, rowH).fill();
          }

          // Re-draw vertical dividers cleanly over zebra fill
          let vX = pageLeft;
          cols.forEach((c, cIdx) => {
            if (cIdx > 0) {
              doc.lineWidth(0.35).strokeColor('#e2e8f0')
                .moveTo(vX, curY).lineTo(vX, curY + rowH).stroke();
            }
            vX += c.w;
          });

          const textY = curY + 6.5;
          let cx = pageLeft;
          cols.forEach((c, cIdx) => {
            if (cIdx === 1) {
              doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(8)
                .text(String(item.productName || ''), cx + 4, curY + 5, { width: c.w - 8 });
              if (item.hsn && String(item.hsn).trim()) {
                doc.fillColor('#64748b').font('Helvetica').fontSize(6.6)
                  .text(`HSN: ${String(item.hsn).trim()}`, cx + 4, curY + rowH - 10, { width: c.w - 8 });
              }
            } else {
              let val = '';
              if (cIdx === 0) val = String(rowNo);
              else if (cIdx === 2) val = String(item.packing || '-');
              else if (cIdx === 3) val = String(item.batchNo || '-');
              else if (cIdx === 4) val = String(item.exp || '-');
              else if (cIdx === 5) val = String(item.quantity || '');
              else if (cIdx === 6) val = fmtAmount(item.mrp);
              else if (cIdx === 7) val = Number(item.discount) > 0 ? `${item.discount}%` : '-';
              else if (cIdx === 8) val = fmtAmount(net);

              doc.fillColor(cIdx === 8 ? '#0f172a' : cIdx === 0 ? '#64748b' : '#334155')
                .font(cIdx === 8 || cIdx === 5 ? 'Helvetica-Bold' : 'Helvetica')
                .fontSize(7.8)
                .text(val, cx + 4, textY, { width: c.w - 8, align: c.align, height: rowH - 8, ellipsis: true });
            }
            cx += c.w;
          });

          // Horizontal row bottom border
          doc.lineWidth(0.45).strokeColor('#e2e8f0')
            .moveTo(pageLeft, curY + rowH).lineTo(pageLeft + pageWidth, curY + rowH).stroke();
          curY += rowH;
        });
      }

      // Strong divider above footer block
      doc.lineWidth(0.85).strokeColor('#94a3b8')
        .moveTo(pageLeft, tableBodyBottom).lineTo(pageLeft + pageWidth, tableBodyBottom).stroke();

      // --- FOOTER BLOCK ---
      if (!isLastPage) {
        const cfY = tableBodyBottom + 13;
        doc.fillColor('#475569').font('Helvetica-Oblique').fontSize(8)
          .text(`Continued on Page ${pageIndex + 2} of ${totalPages}...`, pageLeft + 12, cfY, { width: 220 });
        doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(8.8)
          .text(`Carried Forward (C/F) :  Rs. ${fmtAmount(runningNetTotal)}`, pageLeft + pageWidth - 260, cfY - 0.5, { width: 248, align: 'right' });
      } else {
        const subtotal = runningGrossTotal;
        const grandTotal = runningNetTotal;
        const lessDiscount = Math.max(0, subtotal - grandTotal);
        const amountInWords = `Rupees ${toWordsIndian(grandTotal)} Only`;
        const bY = tableBodyBottom + 10;

        // 1) Left Column: Terms, GST Split, Payment Mode & Amount in Words (x: 38 .. 231)
        const leftW = 193;
        let noteY = bY;
        doc.fillColor('#64748b').font('Helvetica-Bold').fontSize(6.6)
          .text('TERMS & CONDITIONS', pageLeft + 12, noteY, { width: leftW });
        noteY += 9;
        doc.fillColor('#334155').font('Helvetica').fontSize(7.1);
        if (termsLine1) {
          doc.text(`• ${termsLine1}`, pageLeft + 12, noteY, { width: leftW });
          noteY = doc.y + 1.5;
        }
        if (termsLine2) {
          doc.text(`• ${termsLine2}`, pageLeft + 12, noteY, { width: leftW });
          noteY = doc.y + 1.5;
        }
        if (jurisdictionCity) {
          doc.text(`• Subject to ${jurisdictionCity} jurisdiction only.`, pageLeft + 12, noteY, { width: leftW });
          noteY = doc.y + 2;
        }
        if (runningGstTotal > 0) {
          doc.fillColor('#475569').font('Helvetica-Bold').fontSize(6.9)
            .text(
              `Incl. GST: CGST Rs.${fmtAmount(runningGstTotal / 2)} + SGST Rs.${fmtAmount(runningGstTotal / 2)}`,
              pageLeft + 12,
              noteY + 1,
              { width: leftW }
            );
        }

        // Amount in Words highlighted pill
        const wordsBoxY = bY + 69;
        doc.fillColor('#f1f5f9').lineWidth(0.5).strokeColor('#cbd5e1')
          .roundedRect(pageLeft + 12, wordsBoxY, leftW, 33, 4).fillAndStroke();
        doc.fillColor('#64748b').font('Helvetica-Bold').fontSize(6.2)
          .text('AMOUNT IN WORDS', pageLeft + 18, wordsBoxY + 4, { width: leftW - 12 });
        doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(7.3)
          .text(amountInWords, pageLeft + 18, wordsBoxY + 12.5, { width: leftW - 12, height: 19, ellipsis: true });

        // 2) Middle-Left Column: Framed UPI QR Code (x: 239 .. 299)
        const qrBoxX = pageLeft + 213;
        if (qrBuf && qrBuf.length > 0) {
          doc.fillColor('#ffffff').lineWidth(0.6).strokeColor('#cbd5e1')
            .roundedRect(qrBoxX, bY + 6, 58, 58, 4).fillAndStroke();
          try {
            doc.image(qrBuf, qrBoxX + 4, bY + 10, { fit: [50, 50] });
          } catch (_e) {
            // ignore invalid QR buffer
          }
          doc.fillColor('#475569').font('Helvetica-Bold').fontSize(6.4)
            .text('SCAN TO PAY', qrBoxX - 4, bY + 69, { width: 66, align: 'center' });
          doc.fillColor('#64748b').font('Helvetica').fontSize(6)
            .text(`Mode: ${paymentMode}`, qrBoxX - 4, bY + 78, { width: 66, align: 'center' });
        }

        // 3) Middle-Right Column: Crisp Stamp + Authorised Signatory (x: 307 .. 391)
        const signX = pageLeft + 279;
        const signW = 84;
        if (showStamp) {
          doc.save();
          doc.translate(signX + 4, bY + 16);
          doc.rotate(-10);
          doc.opacity(0.45);
          doc.lineWidth(1.6).strokeColor(statusStyle.stamp).roundedRect(0, 0, 74, 21, 3).stroke();
          doc.lineWidth(0.5).strokeColor(statusStyle.stamp).roundedRect(2.5, 2.5, 69, 16, 2).stroke();
          doc.fillColor(statusStyle.stamp).font('Helvetica-Bold').fontSize(8.2)
            .text(statusStyle.label, 0, 6.8, { width: 74, align: 'center' });
          doc.restore();
        }
        doc.fillColor('#0f172a').font('Helvetica-BoldOblique').fontSize(9)
          .text(signatoryName, signX, bY + 62, { width: signW, align: 'center', height: 14, ellipsis: true });
        doc.lineWidth(0.5).strokeColor('#94a3b8')
          .moveTo(signX + 6, bY + 76).lineTo(signX + signW - 6, bY + 76).stroke();
        doc.fillColor('#64748b').font('Helvetica').fontSize(6.5)
          .text('Authorised Signatory', signX, bY + 80, { width: signW, align: 'center' });

        // 4) Right Column: VIP Totals Summary Card (x: 399 .. 555)
        const totCardX = pageLeft + pageWidth - 168;
        const totCardW = 156;
        doc.fillColor('#f8fafc').lineWidth(0.6).strokeColor('#cbd5e1')
          .roundedRect(totCardX, bY, totCardW, 102, 5).fillAndStroke();

        doc.fillColor('#64748b').font('Helvetica').fontSize(6.7)
          .text(`${items.length} item(s) • Qty: ${Number(totalQtyAll.toFixed(2))} • ${paymentMode}`, totCardX + 8, bY + 7, { width: totCardW - 16, height: 10, ellipsis: true });

        doc.lineWidth(0.4).strokeColor('#e2e8f0')
          .moveTo(totCardX + 8, bY + 19).lineTo(totCardX + totCardW - 8, bY + 19).stroke();

        doc.fillColor('#334155').font('Helvetica').fontSize(7.8)
          .text('SUB TOTAL', totCardX + 8, bY + 26, { width: 72 })
          .font('Helvetica-Bold').fillColor('#0f172a')
          .text(`Rs. ${fmtAmount(subtotal)}`, totCardX + 80, bY + 26, { width: totCardW - 88, align: 'right' });

        doc.fillColor('#334155').font('Helvetica').fontSize(7.8)
          .text('DISCOUNT', totCardX + 8, bY + 42, { width: 72 })
          .font('Helvetica-Bold').fillColor(lessDiscount > 0 ? '#dc2626' : '#64748b')
          .text(lessDiscount > 0 ? `-Rs. ${fmtAmount(lessDiscount)}` : 'Rs. 0.00', totCardX + 80, bY + 42, { width: totCardW - 88, align: 'right' });

        if (runningGstTotal > 0) {
          doc.fillColor('#64748b').font('Helvetica').fontSize(7.1)
            .text('Incl. GST', totCardX + 8, bY + 56, { width: 72 })
            .text(`Rs. ${fmtAmount(runningGstTotal)}`, totCardX + 80, bY + 56, { width: totCardW - 88, align: 'right' });
        }

        // Solid theme accent Grand Total bar at bottom of totals card
        doc.save();
        doc.roundedRect(totCardX, bY + 70, totCardW, 32, 5).clip();
        doc.fillColor(themeColor).rect(totCardX, bY + 70, totCardW, 32).fill();
        doc.restore();
        doc.fillColor(themeColor).rect(totCardX, bY + 70, totCardW, 6).fill();

        doc.fillColor(onThemeText).font('Helvetica-Bold').fontSize(7.8)
          .text('GRAND TOTAL', totCardX + 8, bY + 82, { width: 66 })
          .fontSize(10)
          .text(`Rs. ${fmtAmount(grandTotal)}`, totCardX + 68, bY + 80.5, { width: totCardW - 76, align: 'right' });
      }

      // Optional bottom custom footer note outside card
      if (footerNote) {
        doc.fillColor('#475569').font('Helvetica').fontSize(7.8)
          .text(footerNote, pageLeft, boxBottom + 8, { width: pageWidth, align: 'center' });
      } else {
        doc.fillColor('#94a3b8').font('Helvetica').fontSize(6.8)
          .text(
            `Thank you for your visit! Get well soon.${totalPages > 1 ? `  •  Page ${pageIndex + 1} of ${totalPages}` : ''}`,
            pageLeft,
            boxBottom + 7,
            { width: pageWidth, align: 'center' }
          );
      }
    });
  });
}

/**
 * Generates an 80mm thermal receipt PDF buffer using PDFKit.
 */
async function generateThermalBillPdf(data) {
  const items = normalizeItems(data.items);
  const billDate = resolveBillDate(data.billDate);
  const paymentMode = String(data.paymentMode || 'Cash').trim();
  const paymentStatus = String(data.paymentStatus || 'Paid').trim();
  const prescription = String(data.prescription || '').trim();
  const qrBuf = dataUriToBuffer(data.upiQrCodeUrl);

  const widthPt = 226.77; // 80mm
  const itemHeightEstimate = items.reduce((sum, it) => {
    const lines = Math.max(1, Math.ceil(String(it.productName || '').length / 18));
    const hasMeta = Boolean(it.batchNo || it.exp);
    return sum + lines * 10.5 + (hasMeta ? 9 : 0) + 5;
  }, 0);
  const rxEstimate = prescription ? Math.max(1, Math.ceil(prescription.length / 32)) * 10 + 12 : 0;
  const headerLines = [
    data.storeTagline,
    data.storeAddress,
    data.storePhone,
    data.gstin ? `GSTIN: ${data.gstin}` : '',
    data.drugLicense1 ? `DL: ${data.drugLicense1}` : ''
  ].filter(Boolean).length;
  const estimatedHeight = Math.max(
    300,
    210 + headerLines * 11 + itemHeightEstimate + rxEstimate + (data.doctorName ? 12 : 0) + (qrBuf ? 92 : 0)
  );

  const doc = new PDFDocument({
    size: [widthPt, estimatedHeight],
    margin: 10
  });

  return collectPdfBuffer(doc, () => {
    const w = widthPt - 20;
    const x = 10;
    let y = 12;

    const hr = () => {
      doc.lineWidth(0.5).dash(2, { space: 2 }).strokeColor('#000000')
        .moveTo(x, y).lineTo(x + w, y).stroke().undash();
      y += 6;
    };

    doc.fillColor('#000000').font('Courier-Bold').fontSize(11)
      .text(String(data.storeName || 'KRISHNA MEDICAL STORE'), x, y, { width: w, align: 'center' });
    y = doc.y + 2;

    doc.font('Courier').fontSize(7.5);
    [data.storeTagline, data.storeAddress, data.storePhone, data.gstin ? `GSTIN: ${data.gstin}` : '', data.drugLicense1 ? `DL: ${data.drugLicense1}` : '']
      .filter(Boolean)
      .forEach((line) => {
        doc.text(String(line), x, y, { width: w, align: 'center' });
        y = doc.y + 1;
      });
    y += 4;
    hr();

    doc.font('Courier').fontSize(8);
    doc.text(`Bill: ${data.billNo || ''}  Date: ${billDate}`, x, y, { width: w });
    y = doc.y + 2;
    doc.text(`Patient: ${data.patientName || 'Walk-in'}${data.patientMobile ? ` (${data.patientMobile})` : ''}`, x, y, { width: w });
    y = doc.y + 2;
    if (data.doctorName) {
      doc.text(`Dr: ${data.doctorName}`, x, y, { width: w });
      y = doc.y + 2;
    }
    doc.text(`Pay: ${paymentMode} (${paymentStatus})`, x, y, { width: w });
    y = doc.y + 4;
    hr();

    // Table Header
    doc.font('Courier-Bold').fontSize(7.8);
    doc.text('Item', x, y, { width: 100 });
    doc.text('Qty', x + 100, y, { width: 26, align: 'center' });
    doc.text('MRP', x + 126, y, { width: 38, align: 'right' });
    doc.text('Amt', x + 164, y, { width: w - 164, align: 'right' });
    y = doc.y + 3;
    hr();

    let subtotal = 0;
    let grandTotal = 0;
    let gstTotal = 0;

    items.forEach((item) => {
      const { gross, net, gstAmount } = lineValues(item);
      subtotal += gross;
      grandTotal += net;
      gstTotal += gstAmount;

      doc.font('Courier-Bold').fontSize(8).text(String(item.productName || ''), x, y, { width: 100 });
      const nameEnd = doc.y;
      doc.font('Courier').fontSize(7.5)
        .text(String(item.quantity || ''), x + 100, y, { width: 26, align: 'center' })
        .text(fmtAmount(item.mrp), x + 126, y, { width: 38, align: 'right' })
        .text(fmtAmount(net), x + 164, y, { width: w - 164, align: 'right' });
      y = Math.max(nameEnd, doc.y);
      if (item.batchNo || item.exp) {
        doc.font('Courier').fontSize(6.8).text(`${item.batchNo || ''} ${item.exp ? 'Exp:' + item.exp : ''}`.trim(), x, y, { width: 100 });
        y = doc.y;
      }
      y += 3;
    });

    y += 2;
    hr();

    const discount = Math.max(0, subtotal - grandTotal);
    const drawRow = (label, val, bold = false) => {
      doc.font(bold ? 'Courier-Bold' : 'Courier').fontSize(bold ? 9.5 : 8)
        .text(label, x, y, { width: 110 })
        .text(val, x + 110, y, { width: w - 110, align: 'right' });
      y = doc.y + 2;
    };

    drawRow('Sub Total', `Rs.${fmtAmount(subtotal)}`);
    if (discount > 0) drawRow('Discount', `-Rs.${fmtAmount(discount)}`);
    if (gstTotal > 0) drawRow('Incl. GST', `Rs.${fmtAmount(gstTotal)}`);
    y += 2;
    hr();
    drawRow('GRAND TOTAL', `Rs.${fmtAmount(grandTotal)}`, true);
    hr();

    doc.font('Courier-Bold').fontSize(7.5)
      .text(`Rupees ${toWordsIndian(grandTotal)} Only`, x, y, { width: w, align: 'center' });
    y = doc.y + 6;

    if (qrBuf && qrBuf.length > 0) {
      try {
        doc.image(qrBuf, (widthPt - 64) / 2, y, { fit: [64, 64] });
        y += 68;
        doc.font('Courier').fontSize(7).text('Scan to Pay via UPI', x, y, { width: w, align: 'center' });
        y = doc.y + 4;
      } catch (_e) {
        // ignore
      }
    }

    doc.font('Courier').fontSize(7.5).text('Thank you! Get well soon.', x, y + 4, { width: w, align: 'center' });
  });
}

/**
 * Generates an 80mm Day-End Z-Report PDF buffer using PDFKit.
 */
async function generateZReportPdf(report, settings = {}) {
  const modes = report.paymentModes || [];
  const staffRows = Array.isArray(report.staffBreakdown) ? report.staffBreakdown : [];
  const widthPt = 226.77;
  const staffSectionH = staffRows.length > 0 ? 42 + staffRows.length * 22 : 0;
  const estimatedHeight = Math.max(360, 295 + modes.length * 16 + staffSectionH);

  const doc = new PDFDocument({
    size: [widthPt, estimatedHeight],
    margin: 10
  });

  return collectPdfBuffer(doc, () => {
    const w = widthPt - 20;
    const x = 10;
    let y = 12;

    const hr = () => {
      doc.lineWidth(0.5).dash(2, { space: 2 }).strokeColor('#000000')
        .moveTo(x, y).lineTo(x + w, y).stroke().undash();
      y += 6;
    };

    doc.fillColor('#000000').font('Courier-Bold').fontSize(11)
      .text(String(settings.storeName || 'KRISHNA MEDICAL STORE'), x, y, { width: w, align: 'center' });
    y = doc.y + 2;
    doc.fontSize(9.5).text('DAY-END Z-REPORT', x, y, { width: w, align: 'center' });
    y = doc.y + 2;
    doc.font('Courier').fontSize(8).text(`Date: ${report.date} (IST)`, x, y, { width: w, align: 'center' });
    y = doc.y + 5;
    hr();

    const drawRow = (label, val, bold = false) => {
      doc.font(bold ? 'Courier-Bold' : 'Courier').fontSize(bold ? 9 : 8)
        .text(label, x, y, { width: 120 })
        .text(val, x + 120, y, { width: w - 120, align: 'right' });
      y = doc.y + 2;
    };

    drawRow('Total Invoices', String(report.billCount || 0), true);
    drawRow('Gross Sales', `Rs.${fmtAmount(report.grossSales)}`);
    drawRow('Discounts Given', `-Rs.${fmtAmount(report.totalDiscount)}`);
    drawRow('Returns / Refunds', `-Rs.${fmtAmount(report.totalReturned)}`);
    drawRow('Net Sales', `Rs.${fmtAmount(report.netSales)}`, true);
    drawRow('Incl. GST', `Rs.${fmtAmount(report.totalGst)}`);
    if (report.estimatedProfit !== undefined) {
      drawRow('Est. Profit', `Rs.${fmtAmount(report.estimatedProfit)}`, true);
    }
    y += 3;
    hr();

    doc.font('Courier-Bold').fontSize(8.5).text('PAYMENT BREAKDOWN', x, y, { width: w, align: 'center' });
    y = doc.y + 4;

    doc.font('Courier-Bold').fontSize(7.8);
    doc.text('Mode', x, y, { width: 90 });
    doc.text('Bills', x + 90, y, { width: 40, align: 'center' });
    doc.text('Amount', x + 130, y, { width: w - 130, align: 'right' });
    y = doc.y + 2;
    hr();

    if (modes.length === 0) {
      doc.font('Courier').fontSize(8).text('No bills', x, y, { width: w, align: 'center' });
      y = doc.y + 4;
    } else {
      modes.forEach((m) => {
        doc.font('Courier').fontSize(8)
          .text(String(m.mode || ''), x, y, { width: 90 })
          .text(String(m.count || 0), x + 90, y, { width: 40, align: 'center' })
          .text(`Rs.${fmtAmount(m.total)}`, x + 130, y, { width: w - 130, align: 'right' });
        y = doc.y + 2;
      });
    }

    y += 3;
    hr();
    drawRow('Cash Collected', `Rs.${fmtAmount(report.cashTotal)}`, true);
    drawRow('UPI / Card Collected', `Rs.${fmtAmount(report.digitalTotal)}`, true);
    drawRow('Credit (Due)', `Rs.${fmtAmount(report.creditTotal)}`, true);

    if (staffRows.length > 0) {
      y += 3;
      hr();
      doc.font('Courier-Bold').fontSize(8.2).text('STAFF COLLECTION', x, y, { width: w, align: 'center' });
      y = doc.y + 4;
      staffRows.forEach((s) => {
        doc.font('Courier-Bold').fontSize(7.6)
          .text(`${String(s.user || 'Admin')} (${s.billCount || 0})`, x, y, { width: 120, ellipsis: true })
          .text(`Rs.${fmtAmount(s.totalSales)}`, x + 120, y, { width: w - 120, align: 'right' });
        y = doc.y + 1;
        doc.font('Courier').fontSize(6.6)
          .text(
            `Cash:${fmtAmount(s.cashTotal)}  UPI:${fmtAmount(s.digitalTotal)}  Due:${fmtAmount(s.creditTotal)}`,
            x,
            y,
            { width: w }
          );
        y = doc.y + 3;
      });
    }

    y += 3;
    hr();

    doc.font('Courier').fontSize(7)
      .text(`Generated: ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}`, x, y, { width: w, align: 'center' });
  });
}

module.exports = {
  generateMedicalBillPdf,
  generateThermalBillPdf,
  generateZReportPdf
};
