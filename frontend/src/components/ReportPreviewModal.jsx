import React, { useEffect, useState } from 'react';
import { API_BASE } from '../config.js';
import { downloadAuthenticatedFile } from '../utils/billing.js';

const REPORT_META = {
  'schedule-h1': {
    title: '🏥 Schedule H / H1 / X Register',
    subtitle: 'Govt-compliance register of Schedule H, H1 & X medicines sold (with batch, doctor & patient details).',
    endpoint: '/api/export/schedule-h1',
    filePrefix: 'Schedule_H1_Register'
  },
  gstr1: {
    title: '📊 GSTR-1 HSN Summary (CA)',
    subtitle: 'CA-ready GST summary grouped by HSN code & GST slab (Taxable Value, CGST, SGST & Total Tax).',
    endpoint: '/api/export/gstr1',
    filePrefix: 'GSTR1_HSN_Summary'
  }
};

function ReportPreviewModal({ reportType, initialFrom = '', initialTo = '', onClose, toast }) {
  const [from, setFrom] = useState(initialFrom);
  const [to, setTo] = useState(initialTo);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);

  const meta = reportType ? REPORT_META[reportType] : null;

  useEffect(() => {
    if (!reportType) return;
    setFrom(initialFrom || '');
    setTo(initialTo || '');
  }, [reportType, initialFrom, initialTo]);

  useEffect(() => {
    if (!reportType || !meta) return;
    let cancelled = false;

    const loadPreview = async () => {
      setLoading(true);
      try {
        const q = new URLSearchParams({ format: 'json' });
        if (from) q.set('from', from);
        if (to) q.set('to', to);

        const res = await fetch(`${API_BASE}${meta.endpoint}?${q.toString()}`, {
          credentials: 'include'
        });
        const payload = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(payload.error || 'Failed to load report preview');
        if (!cancelled) setData(payload);
      } catch (err) {
        if (!cancelled) {
          setData(null);
          toast?.error(err.message || 'Failed to load report preview');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadPreview();
    return () => {
      cancelled = true;
    };
  }, [reportType, from, to]);

  if (!reportType || !meta) return null;

  const rows = data?.rows || [];
  const fields = data?.fields || [];
  const summary = data?.summary || {};

  const handleDownload = () => {
    const q = new URLSearchParams();
    if (from) q.set('from', from);
    if (to) q.set('to', to);
    const qs = q.toString();
    const url = qs ? `${meta.endpoint}?${qs}` : meta.endpoint;
    const filename = `${meta.filePrefix}_${from || 'all'}.csv`;

    downloadAuthenticatedFile(url, filename)
      .then(() => toast?.success(`Downloaded ${filename}`))
      .catch((e) => toast?.error(e.message));
  };

  return (
    <div className="pdf-popup-overlay" onClick={onClose}>
      <div
        className="pdf-popup-card"
        style={{ maxWidth: '960px', width: '95vw', textAlign: 'left' }}
        onClick={(e) => e.stopPropagation()}
      >
        <button className="pdf-popup-close" onClick={onClose} aria-label="Close">
          ✕
        </button>

        <h3 style={{ margin: '0 0 4px', fontSize: '1.25rem' }}>{meta.title}</h3>
        <p style={{ margin: '0 0 14px', fontSize: '0.88rem', color: 'var(--muted)' }}>{meta.subtitle}</p>

        {/* Date Filter Bar */}
        <div
          style={{
            display: 'flex',
            gap: '12px',
            flexWrap: 'wrap',
            alignItems: 'center',
            marginBottom: '14px'
          }}
        >
          <label style={{ flexDirection: 'row', alignItems: 'center', gap: '6px', margin: 0 }}>
            <span style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>From:</span>
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              style={{ height: '36px', width: 'auto' }}
            />
          </label>
          <label style={{ flexDirection: 'row', alignItems: 'center', gap: '6px', margin: 0 }}>
            <span style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>To:</span>
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              style={{ height: '36px', width: 'auto' }}
            />
          </label>
          {(from || to) && (
            <button
              type="button"
              className="btn btn-sm btn-muted"
              onClick={() => {
                setFrom('');
                setTo('');
              }}
            >
              All Time
            </button>
          )}
        </div>

        {/* Summary Strip */}
        {!loading && data && (
          <div className="z-report-box" style={{ marginBottom: '14px', display: 'flex', gap: '18px', flexWrap: 'wrap' }}>
            {reportType === 'gstr1' ? (
              <>
                <div>
                  <span style={{ color: 'var(--muted)', fontSize: '0.8rem' }}>HSN Slabs</span>
                  <div style={{ fontWeight: 700 }}>{rows.length}</div>
                </div>
                <div>
                  <span style={{ color: 'var(--muted)', fontSize: '0.8rem' }}>Total Qty</span>
                  <div style={{ fontWeight: 700 }}>{summary.totalQuantity ?? 0}</div>
                </div>
                <div>
                  <span style={{ color: 'var(--muted)', fontSize: '0.8rem' }}>Taxable Value</span>
                  <div style={{ fontWeight: 700 }}>₹ {Number(summary.totalTaxableValue || 0).toFixed(2)}</div>
                </div>
                <div>
                  <span style={{ color: 'var(--muted)', fontSize: '0.8rem' }}>CGST + SGST</span>
                  <div style={{ fontWeight: 700 }}>
                    ₹ {Number(summary.totalCgst || 0).toFixed(2)} + ₹ {Number(summary.totalSgst || 0).toFixed(2)}
                  </div>
                </div>
                <div>
                  <span style={{ color: 'var(--muted)', fontSize: '0.8rem' }}>Total Invoice Value</span>
                  <div style={{ fontWeight: 700 }}>₹ {Number(summary.totalInvoiceValue || 0).toFixed(2)}</div>
                </div>
              </>
            ) : (
              <>
                <div>
                  <span style={{ color: 'var(--muted)', fontSize: '0.8rem' }}>Register Entries</span>
                  <div style={{ fontWeight: 700 }}>{summary.totalEntries ?? rows.length}</div>
                </div>
                <div>
                  <span style={{ color: 'var(--muted)', fontSize: '0.8rem' }}>Total Units Sold</span>
                  <div style={{ fontWeight: 700 }}>{summary.totalQtySold ?? 0}</div>
                </div>
              </>
            )}
          </div>
        )}

        {/* Table Preview */}
        <div
          style={{
            maxHeight: '360px',
            overflow: 'auto',
            border: '1px solid var(--line)',
            borderRadius: '10px'
          }}
        >
          {loading ? (
            <p style={{ padding: '24px', textAlign: 'center', color: 'var(--muted)', margin: 0 }}>
              Loading report data...
            </p>
          ) : rows.length === 0 ? (
            <p style={{ padding: '28px', textAlign: 'center', color: 'var(--muted)', margin: 0 }}>
              No records found for this date range.
            </p>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem' }}>
              <thead>
                <tr>
                  {fields.map((f) => (
                    <th
                      key={f}
                      style={{
                        position: 'sticky',
                        top: 0,
                        background: 'var(--card, #0f172a)',
                        padding: '10px 12px',
                        textAlign: 'left',
                        borderBottom: '1px solid var(--line)',
                        whiteSpace: 'nowrap',
                        zIndex: 1
                      }}
                    >
                      {f}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, idx) => (
                  <tr key={idx} style={{ borderBottom: '1px solid var(--line)' }}>
                    {fields.map((f) => (
                      <td key={f} style={{ padding: '8px 12px', whiteSpace: 'nowrap' }}>
                        {row[f] !== undefined && row[f] !== null && row[f] !== '' ? String(row[f]) : '—'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer Actions */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', marginTop: '16px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.82rem', color: 'var(--muted)' }}>
            {rows.length > 0 ? `Showing ${rows.length} row(s) ready for CSV export.` : 'Empty report'}
          </span>
          <div style={{ display: 'flex', gap: '10px' }}>
            <button type="button" className="btn btn-muted" onClick={onClose}>
              Close
            </button>
            <button type="button" className="btn btn-primary" disabled={loading} onClick={handleDownload}>
              ↓ Download CSV
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default ReportPreviewModal;
