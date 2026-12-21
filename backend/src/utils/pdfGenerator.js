const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');
const { toAmount, lineValues } = require('./billingMath');

let cachedLogoBuffer = null;

function getStoreLogoBuffer() {
  if (cachedLogoBuffer !== null) return cachedLogoBuffer;
  try {
    const iconPath = path.join(__dirname, '..', '..', '..', 'frontend', 'public', 'icons', 'icon-192.png');
    const fallbackPath = path.join(__dirname, '..', '..', '..', 'frontend', 'public', 'Anubhav.png');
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

/**
 * Generates an A4 medical bill PDF buffer using PDFKit (zero browser overhead).
 */
async function generateMedicalBillPdf(data) {
  const doc = new PDFDocument({
    size: 'A4',
    margin: 28,
    autoFirstPage: true
  });

  return collectPdfBuffer(doc, () => {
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
    const logoBuf = showLogo
      ? dataUriToBuffer(data.storeLogo) || getStoreLogoBuffer()
      : null;
    const qrBuf = dataUriToBuffer(data.upiQrCodeUrl);
    const themeColor = /^#[0-9a-fA-F]{6}$/.test(String(data.invoiceThemeColor || ''))
      ? data.invoiceThemeColor
      : '#60dde5';
    const jurisdictionCity = String(data.jurisdictionCity || 'Lucknow').trim();
    const termsLine1 = String(data.termsLine1 || 'Goods once sold will not be taken back.').trim();
    const termsLine2 = String(data.termsLine2 || 'We believe in quality and best service.').trim();

    let runningNetTotal = 0;
    let runningGrossTotal = 0;
    let runningGstTotal = 0;

    const stampLabel = paymentStatus === 'Paid' ? 'PAID' : paymentStatus === 'Partial' ? 'PARTIAL DUE' : 'CREDIT DUE';
    const stampColor = paymentStatus === 'Paid' ? '#16a34a' : '#dc2626';

    const pageLeft = 28;
    const pageWidth = doc.page.width - 56; // ~539.28 pt
    const boxTop = 28;
    const boxHeight = doc.page.height - (footerNote ? 74 : 56);

    pagedItems.forEach((pageItems, pageIndex) => {
      if (pageIndex > 0) doc.addPage();
      const isLastPage = pageIndex === pagedItems.length - 1;

      // Outer border
      doc.lineWidth(1).strokeColor('#1e293b').rect(pageLeft, boxTop, pageWidth, boxHeight).stroke();

      // Top theme accent bar
      doc.fillColor(themeColor).rect(pageLeft, boxTop, pageWidth, 4).fill();

      // Top Header
      const headerTop = boxTop + 12;
      let textLeft = pageLeft + 10;
      if (logoBuf && logoBuf.length > 0) {
        try {
          doc.image(logoBuf, pageLeft + 10, headerTop, { fit: [44, 44] });
          textLeft = pageLeft + 62;
        } catch (_e) {
          // ignore invalid logo buffer
        }
      }

      doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(13)
        .text(String(data.storeName || 'KRISHNA MEDICAL STORE'), textLeft, headerTop, { width: 270 });
      doc.fillColor('#334155').font('Helvetica').fontSize(8)
        .text(String(data.storeTagline || 'Shop No. CP-1, LGF-22, Jeevan Plaza'), textLeft, headerTop + 16, { width: 270 })
        .text(String(data.storeAddress || 'Vipul Khand-2, Gomti Nagar, Lucknow - 226010'), textLeft, headerTop + 26, { width: 270 })
        .text(String(data.storePhone || 'Phone: +91 9559953132'), textLeft, headerTop + 36, { width: 270 })
        .text(String(data.storeEmail || 'Email: krishnamedicalstoregtl@gmail.com'), textLeft, headerTop + 46, { width: 270 });

      // Right Store Meta
      const metaRightX = pageLeft + pageWidth - 195;
      const metaRows = [
        ['GSTIN', data.gstin || '09FICPP4622N1ZR'],
        ['DL NO.', data.drugLicense1 || 'UP32200005490'],
        ['DL NO.', data.drugLicense2 || 'UP32210005485'],
        ['PAYMENT', `${paymentMode} (${paymentStatus})`]
      ];
      metaRows.forEach(([label, val], idx) => {
        const y = headerTop + idx * 13;
        doc.fillColor('#475569').font('Helvetica-Bold').fontSize(8).text(label, metaRightX, y, { width: 48 });
        doc.fillColor('#0f172a').font('Helvetica').fontSize(8).text(`: ${String(val)}`, metaRightX + 48, y, { width: 140 });
      });

      // Divider below store header
      const patientTop = headerTop + 62;
      doc.lineWidth(0.75).strokeColor('#334155')
        .moveTo(pageLeft, patientTop).lineTo(pageLeft + pageWidth, patientTop).stroke();

      // Patient & Bill Meta Row
      const pY = patientTop + 7;
      doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(8.5)
        .text('Patient Name :', pageLeft + 10, pY)
        .font('Helvetica').text(String(data.patientName || 'Walk-in'), pageLeft + 76, pY, { width: 120 });
      doc.font('Helvetica-Bold').text('Dr. Name :', pageLeft + 10, pY + 14)
        .font('Helvetica').text(String(data.doctorName || '-'), pageLeft + 62, pY + 14, { width: 134 });

      doc.font('Helvetica-Bold').text('Patient Add :', pageLeft + 205, pY)
        .font('Helvetica').text(String(data.patientAddress || '-'), pageLeft + 264, pY, { width: 135, height: 12, ellipsis: true });
      doc.font('Helvetica-Bold').text('Patient Mobile :', pageLeft + 205, pY + 14)
        .font('Helvetica').text(String(data.patientMobile || '-'), pageLeft + 275, pY + 14, { width: 124 });

      doc.font('Helvetica-Bold').text('BILL NO :', pageLeft + 410, pY)
        .font('Helvetica').text(String(data.billNo || ''), pageLeft + 455, pY, { width: 78 });
      doc.font('Helvetica-Bold').text('Date :', pageLeft + 410, pY + 14)
        .font('Helvetica').text(billDate, pageLeft + 440, pY + 14, { width: 93 });

      // Items Table
      const tableTop = pY + 32;
      const cols = [
        { label: 'Sr.', w: 26, align: 'center' },
        { label: 'Product Name', w: 162, align: 'left' },
        { label: 'Packing', w: 54, align: 'center' },
        { label: 'Batch No', w: 62, align: 'center' },
        { label: 'Exp', w: 42, align: 'center' },
        { label: 'Qty', w: 36, align: 'center' },
        { label: 'M.R.P.', w: 50, align: 'right' },
        { label: 'Disc%', w: 38, align: 'right' },
        { label: 'Amount', w: pageWidth - 470, align: 'right' }
      ];

      const headerRowH = 20;
      doc.fillColor(themeColor).rect(pageLeft, tableTop, pageWidth, headerRowH).fill();
      doc.lineWidth(0.75).strokeColor('#334155')
        .moveTo(pageLeft, tableTop).lineTo(pageLeft + pageWidth, tableTop).stroke()
        .moveTo(pageLeft, tableTop + headerRowH).lineTo(pageLeft + pageWidth, tableTop + headerRowH).stroke();

      let colX = pageLeft;
      cols.forEach((c) => {
        doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(8)
          .text(c.label, colX + 3, tableTop + 6, { width: c.w - 6, align: c.align });
        colX += c.w;
      });

      const bottomBlockH = 104;
      const tableBodyTop = tableTop + headerRowH;
      const tableBodyBottom = boxTop + boxHeight - bottomBlockH;
      const rowH = (tableBodyBottom - tableBodyTop) / rowsPerPage;

      // Vertical column borders
      colX = pageLeft;
      cols.forEach((c, idx) => {
        if (idx > 0) {
          doc.lineWidth(0.5).strokeColor('#cbd5e1')
            .moveTo(colX, tableTop).lineTo(colX, tableBodyBottom).stroke();
        }
        colX += c.w;
      });

      for (let idx = 0; idx < rowsPerPage; idx += 1) {
        const item = pageItems[idx] || null;
        const rY = tableBodyTop + idx * rowH;

        if (idx % 2 === 1) {
          doc.fillColor('#f8fafc').rect(pageLeft + 0.5, rY, pageWidth - 1, rowH).fill();
        }
        doc.lineWidth(0.4).strokeColor('#e2e8f0')
          .moveTo(pageLeft, rY + rowH).lineTo(pageLeft + pageWidth, rY + rowH).stroke();

        const rowNo = pageIndex * rowsPerPage + idx + 1;
        let values;
        if (!item) {
          values = [String(rowNo), '', '', '', '', '', '', '', ''];
        } else {
          const { gross, net, gstAmount } = lineValues(item);
          runningGrossTotal += gross;
          runningNetTotal += net;
          runningGstTotal += gstAmount;

          const nameWithHsn = item.hsn ? `${item.productName} [${item.hsn}]` : item.productName;
          values = [
            String(rowNo),
            String(nameWithHsn || ''),
            String(item.packing || ''),
            String(item.batchNo || ''),
            String(item.exp || ''),
            String(item.quantity || ''),
            String(item.mrp || ''),
            item.discount ? `${item.discount}%` : '',
            fmtAmount(net)
          ];
        }

        let cx = pageLeft;
        cols.forEach((c, cIdx) => {
          if (values[cIdx]) {
            doc.fillColor(item ? '#0f172a' : '#94a3b8')
              .font(cIdx === 1 || cIdx === 8 ? 'Helvetica-Bold' : 'Helvetica')
              .fontSize(7.8)
              .text(values[cIdx], cx + 3, rY + (rowH - 8) / 2, {
                width: c.w - 6,
                align: c.align,
                height: rowH - 2,
                ellipsis: true
              });
          }
          cx += c.w;
        });
      }

      // Bottom Block Divider
      doc.lineWidth(0.75).strokeColor('#334155')
        .moveTo(pageLeft, tableBodyBottom).lineTo(pageLeft + pageWidth, tableBodyBottom).stroke();

      const subtotal = runningGrossTotal;
      const grandTotal = runningNetTotal;
      const lessDiscount = Math.max(0, subtotal - grandTotal);
      const amountInWords = `Rupees ${toWordsIndian(grandTotal)} Only`;

      // Left Notes Column
      const bY = tableBodyBottom + 8;
      let noteY = bY;
      doc.fillColor('#334155').font('Helvetica').fontSize(7.5);
      if (termsLine1) {
        doc.text(termsLine1, pageLeft + 10, noteY, { width: 235 });
        noteY += 11;
      }
      if (termsLine2) {
        doc.text(termsLine2, pageLeft + 10, noteY, { width: 235 });
        noteY += 11;
      }
      if (jurisdictionCity) {
        doc.text(`Subject to ${jurisdictionCity} jurisdiction only.`, pageLeft + 10, noteY, { width: 235 });
        noteY += 11;
      }
      if (runningGstTotal > 0) {
        doc.text(
          `Incl. GST (CGST Rs.${fmtAmount(runningGstTotal / 2)} + SGST Rs.${fmtAmount(runningGstTotal / 2)})`,
          pageLeft + 10,
          noteY,
          { width: 235 }
        );
        noteY += 12;
      }
      doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(8)
        .text(amountInWords, pageLeft + 10, noteY + 2, { width: 235 });

      // Center QR & Signatory
      const signX = pageLeft + 255;
      if (qrBuf && qrBuf.length > 0) {
        try {
          doc.image(qrBuf, signX + 35, bY, { fit: [42, 42] });
        } catch (_e) {
          // ignore
        }
      }
      doc.fillColor('#0f172a').font('Helvetica-BoldOblique').fontSize(10)
        .text(signatoryName, signX, bY + 52, { width: 112, align: 'center' });
      doc.fillColor('#475569').font('Helvetica').fontSize(7.5)
        .text('Signatory', signX, bY + 66, { width: 112, align: 'center' });

      // Right Totals Column
      const totX = pageLeft + 382;
      const totW = pageWidth - 392;
      if (isLastPage) {
        doc.fillColor('#334155').font('Helvetica').fontSize(8.5)
          .text('SUB TOTAL', totX, bY + 6, { width: 75 })
          .font('Helvetica-Bold').text(fmtAmount(subtotal), totX + 75, bY + 6, { width: totW - 75, align: 'right' });

        doc.fillColor('#334155').font('Helvetica').fontSize(8.5)
          .text('LESS DISCOUNT', totX, bY + 24, { width: 75 })
          .font('Helvetica-Bold').text(fmtAmount(lessDiscount), totX + 75, bY + 24, { width: totW - 75, align: 'right' });

        doc.lineWidth(0.75).strokeColor('#334155')
          .moveTo(totX, bY + 42).lineTo(totX + totW, bY + 42).stroke();

        doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(10.5)
          .text('GRAND TOTAL', totX, bY + 50, { width: 82 })
          .text(`Rs. ${fmtAmount(grandTotal)}`, totX + 82, bY + 50, { width: totW - 82, align: 'right' });
      } else {
        doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(10)
          .text('C/F TOTAL', totX, bY + 32, { width: 82 })
          .text(`Rs. ${fmtAmount(grandTotal)}`, totX + 82, bY + 32, { width: totW - 82, align: 'right' });
      }

      // Paid / Due Stamp
      if (showStamp && isLastPage) {
        doc.save();
        doc.translate(pageLeft + pageWidth - 135, bY - 35);
        doc.rotate(-14);
        doc.opacity(0.28);
        doc.lineWidth(2).strokeColor(stampColor).roundedRect(0, 0, 92, 26, 4).stroke();
        doc.fillColor(stampColor).font('Helvetica-Bold').fontSize(11)
          .text(stampLabel, 0, 7, { width: 92, align: 'center' });
        doc.restore();
      }

      if (footerNote) {
        doc.fillColor('#475569').font('Helvetica').fontSize(8)
          .text(footerNote, pageLeft, boxTop + boxHeight + 8, { width: pageWidth, align: 'center' });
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
  const qrBuf = dataUriToBuffer(data.upiQrCodeUrl);

  const widthPt = 226.77; // 80mm
  const estimatedHeight = Math.max(360, 250 + items.length * 24 + (qrBuf ? 95 : 0));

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
  const widthPt = 226.77;
  const estimatedHeight = Math.max(360, 290 + modes.length * 16);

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
