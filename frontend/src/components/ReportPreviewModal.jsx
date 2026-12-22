import React, { useEffect, useMemo, useState } from 'react';
import { API_BASE } from '../config.js';
import { downloadAuthenticatedFile } from '../utils/billing.js';
import { IconDownload, IconShield, IconTable } from './Icons.jsx';

const REPORT_META = {
  'schedule-h1': {
    title: 'H1 Medicine Register',
    subtitle: 'Track every Schedule H, H1, and X medicine sold with batch, doctor, and customer details for drug inspection.',
    endpoint: '/api/export/schedule-h1',
    filePrefix: 'H1_Medicine_Register',
    emptyHint: 'Mark restricted medicines as H, H1, or X under Medicines & Stock so their sales appear here automatically.'
  },
  gstr1: {
    title: 'GST Report (For CA)',
    subtitle: 'HSN code and GST rate-wise sales summary ready to share with your CA for GSTR-1 filing.',
    endpoint: '/api/export/gstr1',
    filePrefix: 'GST_Report_GSTR1',
    emptyHint: 'No billed medicines found for the selected date range.'
  }
};

const NUMERIC_FIELDS = new Set([
  'GST Rate (%)',
  'Total Quantity',
  'Total Invoice Value',
  'Taxable Value',
  'CGST Amount',
  'SGST Amount',
  'Total Tax',
  'Qty Sold'
]);

const CURRENCY_FIELDS = new Set([
  'Total Invoice Value',
  'Taxable Value',
  'CGST Amount',
  'SGST Amount',
  'Total Tax'
]);

function formatISTDate(offsetDays = 0, fixedDay = null) {
  const ist = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  if (fixedDay === 'monthStart') {
    ist.setUTCDate(1);
  } else if (fixedDay === 'prevMonthStart') {
    ist.setUTCDate(1);
    ist.setUTCMonth(ist.getUTCMonth() - 1);
  } else if (fixedDay === 'prevMonthEnd') {
    ist.setUTCDate(0);
  } else if (offsetDays) {
    ist.setUTCDate(ist.getUTCDate() + offsetDays);
  }
  return ist.toISOString().slice(0, 10);
}

function fmtINR(val) {
  return `₹ ${Number(val || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function ReportPreviewModal({ reportType, initialFrom = '', initialTo = '', onClose, toast }) {
  const [from, setFrom] = useState(initialFrom);
  const [to, setTo] = useState(initialTo);
  const [search, setSearch] = useState('');
  const [scheduleFilter, setScheduleFilter] = useState('ALL');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);

  const meta = reportType ? REPORT_META[reportType] : null;

  useEffect(() => {
    if (!reportType) return;
    setFrom(initialFrom || '');
    setTo(initialTo || '');
    setSearch('');
    setScheduleFilter('ALL');
  }, [reportType, initialFrom, initialTo]);

  useEffect(() => {
    if (!reportType || !meta) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [reportType, meta, onClose]);

  useEffect(() => {
    if (!reportType || !meta) return;
    const controller = new AbortController();

    const loadPreview = async () => {
      setLoading(true);
      try {
        const q = new URLSearchParams({ format: 'json' });
        if (from) q.set('from', from);
        if (to) q.set('to', to);

        const res = await fetch(`${API_BASE}${meta.endpoint}?${q.toString()}`, {
          credentials: 'include',
          signal: controller.signal
        });
        const payload = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(payload.error || 'Failed to load report preview');
        setData(payload);
      } catch (err) {
        if (err.name !== 'AbortError') {
          setData(null);
          toast?.error(err.message || 'Failed to load report preview');
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };

    loadPreview();
    return () => controller.abort();
  }, [reportType, from, to]);

  const rawRows = data?.rows || [];
  const fields = data?.fields || [];

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rawRows.filter((row) => {
      if (reportType === 'schedule-h1' && scheduleFilter !== 'ALL' && row.Schedule !== scheduleFilter) {
        return false;
      }
      if (!q) return true;
      return fields.some((f) => String(row[f] ?? '').toLowerCase().includes(q));
    });
  }, [rawRows, fields, search, reportType, scheduleFilter]);

  const filteredSummary = useMemo(() => {
    if (reportType === 'gstr1') {
      return filteredRows.reduce(
        (acc, r) => {
          acc.qty += Number(r['Total Quantity']) || 0;
          acc.invoice += Number(r['Total Invoice Value']) || 0;
          acc.taxable += Number(r['Taxable Value']) || 0;
          acc.cgst += Number(r['CGST Amount']) || 0;
          acc.sgst += Number(r['SGST Amount']) || 0;
          acc.tax += Number(r['Total Tax']) || 0;
          return acc;
        },
        { qty: 0, invoice: 0, taxable: 0, cgst: 0, sgst: 0, tax: 0 }
      );
    }
    return {
      entries: filteredRows.length,
      qty: filteredRows.reduce((sum, r) => sum + (Number(r['Qty Sold']) || 0), 0),
      h1Count: filteredRows.filter((r) => r.Schedule === 'H1').length,
      xCount: filteredRows.filter((r) => r.Schedule === 'X').length
    };
  }, [filteredRows, reportType]);

  if (!reportType || !meta) return null;

  const today = formatISTDate(0);
  const monthStart = formatISTDate(0, 'monthStart');
  const prevMonthStart = formatISTDate(0, 'prevMonthStart');
  const prevMonthEnd = formatISTDate(0, 'prevMonthEnd');

  const activePreset =
    !from && !to
      ? 'all'
      : from === today && to === today
        ? 'today'
        : from === monthStart && to === today
          ? 'month'
          : from === prevMonthStart && to === prevMonthEnd
            ? 'prevMonth'
            : 'custom';

  const applyPreset = (preset) => {
    if (preset === 'all') {
      setFrom('');
      setTo('');
    } else if (preset === 'today') {
      setFrom(today);
      setTo(today);
    } else if (preset === 'month') {
      setFrom(monthStart);
      setTo(today);
    } else if (preset === 'prevMonth') {
      setFrom(prevMonthStart);
      setTo(prevMonthEnd);
    }
  };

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

  const handlePrint = () => {
    if (!filteredRows.length) {
      toast?.warning('Nothing to print for the current filter.');
      return;
    }
    const win = window.open('', '_blank', 'width=1024,height=720');
    if (!win) {
      toast?.error('Please allow pop-ups to print the report.');
      return;
    }
    const rangeLabel = from || to ? `${from || 'Start'} to ${to || 'Today'}` : 'All Time';
    const headHtml = fields
      .map(
        (f) =>
          `<th style="text-align:${NUMERIC_FIELDS.has(f) ? 'right' : 'left'}">${escapeHtml(f)}</th>`
      )
      .join('');
    const bodyHtml = filteredRows
      .map((row) => {
        const tds = fields
          .map((f) => {
            const raw = row[f];
            const text =
              CURRENCY_FIELDS.has(f) && raw !== undefined && raw !== null && raw !== ''
                ? Number(raw).toFixed(2)
                : raw !== undefined && raw !== null && raw !== ''
                  ? String(raw)
                  : '—';
            return `<td style="text-align:${NUMERIC_FIELDS.has(f) ? 'right' : 'left'}">${escapeHtml(text)}</td>`;
          })
          .join('');
        return `<tr>${tds}</tr>`;
      })
      .join('');

    win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(meta.title)} - ${escapeHtml(rangeLabel)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #111827; padding: 24px; margin: 0; }
    h1 { font-size: 18px; margin: 0 0 4px; }
    .meta { font-size: 12px; color: #6b7280; margin-bottom: 16px; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; }
    th, td { padding: 7px 8px; border: 1px solid #d1d5db; }
    th { background: #f3f4f6; font-weight: 600; }
    tr:nth-child(even) td { background: #f9fafb; }
    @media print { body { padding: 0; } }
  </style>
</head>
<body>
  <h1>${escapeHtml(meta.title)}</h1>
  <div class="meta">Period: ${escapeHtml(rangeLabel)} &middot; ${filteredRows.length} row(s)</div>
  <table>
    <thead><tr>${headHtml}</tr></thead>
    <tbody>${bodyHtml}</tbody>
  </table>
</body>
</html>`);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 200);
  };

  return (
    <div className="pdf-popup-overlay" onClick={onClose}>
      <div className="report-modal-card" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="report-modal-head">
          <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start', minWidth: 0 }}>
            <div className="report-modal-icon">
              {reportType === 'gstr1' ? <IconTable size={18} /> : <IconShield size={18} />}
            </div>
            <div style={{ minWidth: 0 }}>
              <h3 className="report-modal-title">{meta.title}</h3>
              <p className="report-modal-sub">{meta.subtitle}</p>
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        {/* Filter Toolbar */}
        <div className="report-filter-bar">
          <div className="report-presets">
            {[
              { id: 'all', label: 'All Time' },
              { id: 'today', label: 'Today' },
              { id: 'month', label: 'This Month' },
              { id: 'prevMonth', label: 'Last Month' }
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                className={`report-preset-btn ${activePreset === p.id ? 'active' : ''}`}
                onClick={() => applyPreset(p.id)}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="report-date-inputs">
            <label>
              <span>From</span>
              <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label>
              <span>To</span>
              <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </label>
          </div>
        </div>

        {/* Search + Schedule Filter Row */}
        <div className="report-search-row">
          <input
            type="text"
            className="report-search-input"
            placeholder={
              reportType === 'gstr1'
                ? 'Filter by HSN code or GST rate...'
                : 'Filter by medicine, bill no, doctor, or customer...'
            }
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />

          {reportType === 'schedule-h1' && (
            <div className="report-presets">
              {['ALL', 'H', 'H1', 'X'].map((s) => (
                <button
                  key={s}
                  type="button"
                  className={`report-preset-btn ${scheduleFilter === s ? 'active' : ''}`}
                  onClick={() => setScheduleFilter(s)}
                >
                  {s === 'ALL' ? 'All' : `Sch ${s}`}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* KPI Summary Cards */}
        {!loading && data && (
          <div className={`report-kpi-grid ${reportType === 'gstr1' ? 'cols-4' : 'cols-3'}`}>
            {reportType === 'gstr1' ? (
              <>
                <div className="report-kpi">
                  <span>HSN Groups</span>
                  <strong>{filteredRows.length}</strong>
                  <small>{filteredSummary.qty} total units</small>
                </div>
                <div className="report-kpi">
                  <span>Taxable Sales</span>
                  <strong>{fmtINR(filteredSummary.taxable)}</strong>
                  <small>Before GST</small>
                </div>
                <div className="report-kpi">
                  <span>Total GST (CGST + SGST)</span>
                  <strong>{fmtINR(filteredSummary.tax)}</strong>
                  <small>{fmtINR(filteredSummary.cgst)} + {fmtINR(filteredSummary.sgst)}</small>
                </div>
                <div className="report-kpi highlight">
                  <span>Total Bill Value</span>
                  <strong>{fmtINR(filteredSummary.invoice)}</strong>
                  <small>Incl. all GST</small>
                </div>
              </>
            ) : (
              <>
                <div className="report-kpi">
                  <span>Total Entries</span>
                  <strong>{filteredSummary.entries}</strong>
                  <small>Dispensed records</small>
                </div>
                <div className="report-kpi">
                  <span>Units Sold</span>
                  <strong>{filteredSummary.qty}</strong>
                  <small>Net after returns</small>
                </div>
                <div className="report-kpi">
                  <span>H1 / X Breakdown</span>
                  <strong>
                    {filteredSummary.h1Count} <span style={{ color: 'var(--muted)', fontWeight: 400 }}>/</span> {filteredSummary.xCount}
                  </strong>
                  <small>Schedule H1 / Schedule X</small>
                </div>
              </>
            )}
          </div>
        )}

        {/* Data Table */}
        <div className="report-table-wrap">
          {loading ? (
            <div className="report-empty">Loading report data...</div>
          ) : filteredRows.length === 0 ? (
            <div className="report-empty">
              <strong>No records found</strong>
              <span>{search || scheduleFilter !== 'ALL' ? 'Try clearing the search or schedule filter.' : meta.emptyHint}</span>
            </div>
          ) : (
            <table className="report-table">
              <thead>
                <tr>
                  {fields.map((f) => (
                    <th key={f} style={{ textAlign: NUMERIC_FIELDS.has(f) ? 'right' : 'left' }}>
                      {f}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row, idx) => (
                  <tr key={idx}>
                    {fields.map((f) => {
                      const val = row[f];
                      if (f === 'Schedule') {
                        const cls = val === 'X' ? 'danger' : val === 'H1' ? 'warning' : 'neutral';
                        return (
                          <td key={f}>
                            <span className={`badge-subtle ${cls}`}>{val}</span>
                          </td>
                        );
                      }
                      if (f === 'GST Rate (%)') {
                        return (
                          <td key={f} style={{ textAlign: 'right' }}>
                            <span className="badge-subtle neutral">{val}%</span>
                          </td>
                        );
                      }
                      const display =
                        val === undefined || val === null || val === ''
                          ? '—'
                          : CURRENCY_FIELDS.has(f)
                            ? fmtINR(val)
                            : String(val);
                      return (
                        <td
                          key={f}
                          style={{
                            textAlign: NUMERIC_FIELDS.has(f) ? 'right' : 'left',
                            fontVariantNumeric: NUMERIC_FIELDS.has(f) ? 'tabular-nums' : undefined,
                            fontWeight: f === 'Medicine Name' || f === 'HSN' || f === 'Total Invoice Value' ? 600 : 400
                          }}
                        >
                          {display}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer */}
        <div className="report-modal-foot">
          <span className="report-foot-info">
            {filteredRows.length > 0
              ? `Showing ${filteredRows.length}${rawRows.length !== filteredRows.length ? ` of ${rawRows.length}` : ''} row(s) · CSV exports full date range.`
              : 'No rows to export'}
          </span>
          <div className="report-foot-actions">
            <button type="button" className="btn btn-sm btn-outline" onClick={handlePrint} disabled={loading || !filteredRows.length}>
              Print View
            </button>
            <button type="button" className="btn btn-sm btn-outline" onClick={onClose}>
              Close
            </button>
            <button type="button" className="btn btn-sm btn-primary" onClick={handleDownload} disabled={loading || !rawRows.length}>
              <IconDownload size={14} />
              <span>Download CSV</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default ReportPreviewModal;
