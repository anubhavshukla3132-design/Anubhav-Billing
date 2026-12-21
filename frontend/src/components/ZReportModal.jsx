import React, { useEffect, useState } from 'react';
import { API_BASE } from '../config.js';
import { downloadAuthenticatedFile } from '../utils/billing.js';

function ZReportModal({ open, onClose, toast }) {
  const istToday = new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const [date, setDate] = useState(istToday);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);

  const loadReport = async (targetDate) => {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/analytics/z-report?date=${encodeURIComponent(targetDate)}`, {
        credentials: 'include'
      });
      if (res.ok) setReport(await res.json());
    } catch (_e) {
      toast.error('Failed to load Z-Report');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) loadReport(date);
  }, [open, date]);

  if (!open) return null;

  return (
    <div className="pdf-popup-overlay" onClick={onClose}>
      <div className="pdf-popup-card" style={{ maxWidth: '500px', textAlign: 'left' }} onClick={(e) => e.stopPropagation()}>
        <button className="pdf-popup-close" onClick={onClose}>
          ✕
        </button>
        <h3 style={{ margin: '0 0 6px', fontSize: '1.25rem' }}>📋 Day-End Closing (Z-Report)</h3>
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center', marginBottom: '16px' }}>
          <label style={{ flexDirection: 'row', alignItems: 'center', gap: '8px' }}>
            Date (IST):
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              style={{ height: '36px', width: 'auto' }}
            />
          </label>
        </div>

        {loading || !report ? (
          <p style={{ color: 'var(--muted)' }}>Calculating day-end summary...</p>
        ) : (
          <div className="z-report-box">
            <div className="z-row"><span>Total Invoices</span><strong>{report.billCount}</strong></div>
            <div className="z-row"><span>Gross Sales</span><span>₹ {report.grossSales.toFixed(2)}</span></div>
            <div className="z-row"><span>Discounts Given</span><span>- ₹ {report.totalDiscount.toFixed(2)}</span></div>
            <div className="z-row"><span>Returns / Refunds</span><span>- ₹ {report.totalReturned.toFixed(2)}</span></div>
            <div className="z-row total"><span>Net Sales</span><strong>₹ {report.netSales.toFixed(2)}</strong></div>
            <div className="z-row"><span>Included GST</span><span>₹ {report.totalGst.toFixed(2)}</span></div>
            {report.estimatedProfit !== undefined && (
              <div className="z-row profit"><span>Estimated Profit</span><strong>₹ {report.estimatedProfit.toFixed(2)}</strong></div>
            )}
            <hr style={{ border: 'none', borderTop: '1px dashed var(--line)', margin: '10px 0' }} />
            <div className="z-row"><span>💵 Cash Collected</span><strong>₹ {report.cashTotal.toFixed(2)}</strong></div>
            <div className="z-row"><span>📱 UPI / Card Collected</span><strong>₹ {report.digitalTotal.toFixed(2)}</strong></div>
            <div className="z-row"><span>📝 Credit (Due)</span><strong>₹ {report.creditTotal.toFixed(2)}</strong></div>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '18px' }}>
          <button className="btn btn-muted" onClick={onClose}>
            Close
          </button>
          <button
            className="btn btn-primary"
            onClick={() => {
              if (!window.confirm(`Download 80mm Z-Report PDF for ${date}?`)) return;
              downloadAuthenticatedFile(
                `/api/analytics/z-report/pdf?date=${encodeURIComponent(date)}`,
                `Z-Report-${date}.pdf`
              ).catch((e) => toast.error(e.message));
            }}
          >
            🖨️ Download 80mm Z-Report PDF
          </button>
        </div>
      </div>
    </div>
  );
}

export default ZReportModal;
