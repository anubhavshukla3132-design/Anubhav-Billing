import React, { useEffect, useState } from 'react';
import { API_BASE } from '../config.js';
import { downloadAuthenticatedFile } from '../utils/billing.js';
import ConfirmModal from './ConfirmModal.jsx';

function ZReportModal({ open, onClose, toast }) {
  const istToday = new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const [date, setDate] = useState(istToday);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [confirmPdfOpen, setConfirmPdfOpen] = useState(false);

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

  useEffect(() => {
    if (!open) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !confirmPdfOpen) onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose, confirmPdfOpen]);

  if (!open) return null;

  const fmt = (v) =>
    `₹ ${Number(v || 0).toLocaleString('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    })}`;

  return (
    <div className="pdf-popup-overlay" onClick={onClose}>
      <div className="pdf-popup-card" style={{ maxWidth: '480px', textAlign: 'left' }} onClick={(e) => e.stopPropagation()}>
        <button className="pdf-popup-close" onClick={onClose} aria-label="Close">
          ✕
        </button>
        <h3 style={{ margin: '0 0 4px', fontSize: '17px', fontWeight: 600, letterSpacing: '-0.02em' }}>Daily Closing Report</h3>
        <p style={{ margin: '0 0 14px', fontSize: '12.5px', color: 'var(--muted)' }}>
          Summary of bills, discounts, profit, and payments received.
        </p>
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center', marginBottom: '14px' }}>
          <label style={{ flexDirection: 'row', alignItems: 'center', gap: '8px', margin: 0, fontSize: '12.5px', color: 'var(--muted)' }}>
            Date:
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              style={{ height: '34px', width: 'auto', borderRadius: '7px', fontSize: '12.5px' }}
            />
          </label>
        </div>

        {loading || !report ? (
          <p style={{ color: 'var(--muted)', fontSize: '13px', padding: '18px 0', margin: 0 }}>Loading report summary...</p>
        ) : (
          <div className="z-report-box">
            <div className="z-row"><span>Total Bills</span><strong>{report.billCount}</strong></div>
            <div className="z-row"><span>Total Sales (Before Discount)</span><span>{fmt(report.grossSales)}</span></div>
            <div className="z-row"><span>Discount Given</span><span>- {fmt(report.totalDiscount)}</span></div>
            <div className="z-row"><span>Returns / Refunds</span><span>- {fmt(report.totalReturned)}</span></div>
            <div className="z-row total"><span>Final Sales</span><strong>{fmt(report.netSales)}</strong></div>
            <div className="z-row"><span>GST Included</span><span>{fmt(report.totalGst)}</span></div>
            {report.estimatedProfit !== undefined && (
              <div className="z-row profit"><span>Estimated Profit</span><strong>{fmt(report.estimatedProfit)}</strong></div>
            )}
            <hr style={{ border: 'none', borderTop: '1px solid var(--line)', margin: '6px 0' }} />
            <div className="z-row"><span>Cash Received</span><strong>{fmt(report.cashTotal)}</strong></div>
            <div className="z-row"><span>UPI / Card Received</span><strong>{fmt(report.digitalTotal)}</strong></div>
            <div className="z-row"><span>Pending Due (Khata)</span><strong>{fmt(report.creditTotal)}</strong></div>

            {Array.isArray(report.staffBreakdown) && report.staffBreakdown.length > 0 && (
              <>
                <hr style={{ border: 'none', borderTop: '1px solid var(--line)', margin: '8px 0 4px' }} />
                <div style={{ fontSize: '11.5px', fontWeight: 600, letterSpacing: '0.02em', color: 'var(--muted)', textTransform: 'uppercase' }}>
                  Staff-wise Collection
                </div>
                <div className="z-staff-list">
                  {report.staffBreakdown.map((s) => (
                    <div key={s.user} className="z-staff-row">
                      <div style={{ minWidth: 0 }}>
                        <strong style={{ fontSize: '12.5px' }}>{s.user}</strong>
                        <span style={{ fontSize: '11.5px', color: 'var(--muted)', marginLeft: '6px' }}>
                          {s.billCount} {s.billCount === 1 ? 'bill' : 'bills'}
                        </span>
                        <div style={{ fontSize: '11px', color: 'var(--muted)', marginTop: '2px' }}>
                          Cash ₹{Number(s.cashTotal || 0).toLocaleString('en-IN')} · UPI/Card ₹{Number(s.digitalTotal || 0).toLocaleString('en-IN')} · Due ₹{Number(s.creditTotal || 0).toLocaleString('en-IN')}
                        </div>
                      </div>
                      <strong style={{ fontSize: '12.5px', whiteSpace: 'nowrap' }}>{fmt(s.totalSales)}</strong>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '16px' }}>
          <button className="btn btn-sm btn-outline" onClick={onClose}>
            Close
          </button>
          <button
            className="btn btn-sm btn-primary"
            onClick={() => setConfirmPdfOpen(true)}
          >
            Download PDF (80mm)
          </button>
        </div>
      </div>

      <ConfirmModal
        open={confirmPdfOpen}
        title="Download Daily Closing Report"
        message={`Download the 80mm thermal closing report PDF for ${date}?`}
        confirmLabel="Download PDF"
        onCancel={() => setConfirmPdfOpen(false)}
        onConfirm={() => {
          setConfirmPdfOpen(false);
          downloadAuthenticatedFile(
            `/api/analytics/z-report/pdf?date=${encodeURIComponent(date)}`,
            `Daily-Closing-Report-${date}.pdf`
          ).catch((e) => toast.error(e.message));
        }}
      />
    </div>
  );
}

export default ZReportModal;
