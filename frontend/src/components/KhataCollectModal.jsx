import React, { useState, useEffect } from 'react';
import { API_BASE } from '../config.js';

function KhataCollectModal({ bill, onClose, onSuccess, toast }) {
  const netBill = bill ? Math.max(0, (bill.finalTotal || 0) - (bill.returnedTotal || 0)) : 0;
  const remaining = bill ? Math.max(0, netBill - (bill.paidAmount || 0)) : 0;

  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState('Cash');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (bill) {
      setAmount(remaining.toFixed(2));
      setMode('Cash');
      setNote('');
    }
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
    const val = Number(amount);
    if (!Number.isFinite(val) || val <= 0) {
      toast.warning('Enter a valid positive amount.');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(`${API_BASE}/api/bills/${bill._id}/payment`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          addAmount: val,
          paymentMode: mode,
          note
        })
      });
      if (!res.ok) throw new Error('Failed to collect payment');
      toast.success(`Collected ₹${val.toFixed(2)} for ${bill.invoiceNumber}`);
      onSuccess();
      onClose();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="pdf-popup-overlay" onClick={onClose}>
      <div className="pdf-popup-card" style={{ maxWidth: '440px', textAlign: 'left' }} onClick={(e) => e.stopPropagation()}>
        <button className="pdf-popup-close" onClick={onClose}>
          ✕
        </button>
        <h3 style={{ margin: '0 0 6px', fontSize: '1.2rem' }}>Collect Due Payment</h3>
        <p style={{ fontSize: '13px', color: 'var(--muted)', margin: '0 0 14px' }}>
          Bill <strong>{bill.invoiceNumber}</strong> · Balance Due: <strong>₹ {remaining.toFixed(2)}</strong>
        </p>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <label>
            Amount Received (₹)
            <input
              type="number"
              step="0.01"
              min="0.01"
              max={remaining}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
            />
          </label>
          <label>
            Payment Mode
            <select className="styled-select" value={mode} onChange={(e) => setMode(e.target.value)}>
              <option value="Cash">Cash</option>
              <option value="UPI">UPI</option>
              <option value="Card">Card</option>
            </select>
          </label>
          <label>
            Note (Optional)
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Received via GPay" />
          </label>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
            <button type="button" className="btn btn-muted" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving...' : 'Record Payment'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default KhataCollectModal;
