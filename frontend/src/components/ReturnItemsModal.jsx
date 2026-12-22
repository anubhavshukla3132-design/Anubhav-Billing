import React, { useState, useEffect } from 'react';
import { API_BASE } from '../config.js';

function ReturnItemsModal({ bill, onClose, onSuccess, toast }) {
  const [qtys, setQtys] = useState({});
  const [reason, setReason] = useState('Customer return');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setQtys({});
    setReason('Customer return');
  }, [bill]);

  useEffect(() => {
    if (!bill) return;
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
  }, [bill, onClose]);

  if (!bill) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    const items = (bill.items || [])
      .map((item, index) => ({
        itemId: item._id,
        index,
        quantity: Number(qtys[item._id || index]) || 0
      }))
      .filter((x) => x.quantity > 0);

    if (!items.length) {
      toast.warning('Enter return quantity for at least one medicine.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`${API_BASE}/api/bills/${bill._id}/return`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ items, reason })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Return failed');
      toast.success(`Return recorded for ${bill.invoiceNumber} & stock restored!`);
      onSuccess();
      onClose();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="pdf-popup-overlay" onClick={onClose}>
      <div className="pdf-popup-card" style={{ maxWidth: '580px', textAlign: 'left' }} onClick={(e) => e.stopPropagation()}>
        <button className="pdf-popup-close" onClick={onClose}>
          ✕
        </button>
        <h3 style={{ margin: '0 0 6px', fontSize: '1.15rem', fontWeight: 600, letterSpacing: '-0.02em' }}>Return Items — {bill.invoiceNumber}</h3>
        <p style={{ fontSize: '13px', color: 'var(--muted)', margin: '0 0 14px' }}>
          Returned units will be automatically added back to inventory stock.
        </p>

        <form onSubmit={handleSubmit}>
          <div style={{ maxHeight: '260px', overflow: 'auto', marginBottom: '12px', border: '1px solid var(--line)', borderRadius: '8px' }}>
            <table className="return-items-table" style={{ minWidth: '100%', fontSize: '13px' }}>
              <thead>
                <tr>
                  <th>Medicine</th>
                  <th>Sold</th>
                  <th>Returned</th>
                  <th>Return Now</th>
                </tr>
              </thead>
              <tbody>
                {(bill.items || []).map((item, idx) => {
                  const key = item._id || idx;
                  const maxReturn = Math.max(0, (item.quantity || 0) - (item.returnedQty || 0));
                  return (
                    <tr key={key}>
                      <td>
                        <strong>{item.name}</strong>
                        <div style={{ fontSize: '11px', color: 'var(--muted)' }}>
                          ₹{Number(item.total || 0).toFixed(2)} total
                        </div>
                      </td>
                      <td>{item.quantity}</td>
                      <td>{item.returnedQty || 0}</td>
                      <td style={{ width: '100px' }}>
                        <input
                          type="number"
                          min="0"
                          max={maxReturn}
                          disabled={maxReturn === 0}
                          value={qtys[key] ?? ''}
                          onChange={(e) => setQtys({ ...qtys, [key]: e.target.value })}
                          placeholder={`Max ${maxReturn}`}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <label style={{ marginBottom: '14px' }}>
            Return Reason
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Excess prescribed, changed medicine"
            />
          </label>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
            <button type="button" className="btn btn-muted" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? 'Processing...' : 'Confirm Return & Restore Stock'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default ReturnItemsModal;
