import React, { useEffect, useState } from 'react';
import { API_BASE } from '../config.js';
import PackingInput, { uppercaseInputChange } from './PackingInput.jsx';

const blankRow = () => ({
  name: '',
  batchNo: '',
  packing: '10 T',
  exp: '',
  barcode: '',
  hsn: '3004',
  gstRate: '12',
  quantity: '',
  freeQty: '0',
  purchasePrice: '',
  mrp: ''
});

function PurchaseModal({ open, onClose, onSaved, toast }) {
  const istToday = new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const [supplierName, setSupplierName] = useState('');
  const [supplierPhone, setSupplierPhone] = useState('');
  const [supplierInvoiceNo, setSupplierInvoiceNo] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(istToday);
  const [paymentStatus, setPaymentStatus] = useState('Paid');
  const [items, setItems] = useState([blankRow(), blankRow()]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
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
  }, [open, onClose]);

  if (!open) return null;

  const updateRow = (idx, field, val) => {
    setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, [field]: val } : r)));
  };

  const totalCost = items.reduce(
    (sum, r) => sum + (Number(r.quantity) || 0) * (Number(r.purchasePrice) || 0),
    0
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    const validItems = items.filter((r) => r.name.trim() && Number(r.quantity) > 0 && r.mrp !== '');
    if (!validItems.length) {
      toast.warning('Add at least one valid medicine item with quantity and MRP.');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(`${API_BASE}/api/purchases`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          supplierName,
          supplierPhone,
          supplierInvoiceNo,
          purchaseDate,
          paymentStatus,
          items: validItems
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save purchase');
      toast.success(`Stock-In saved! ${validItems.length} medicine batches updated.`);
      setSupplierName('');
      setSupplierPhone('');
      setSupplierInvoiceNo('');
      setItems([blankRow(), blankRow()]);
      onSaved();
      onClose();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="pdf-popup-overlay" onClick={onClose}>
      <div
        className="pdf-popup-card"
        style={{ maxWidth: '880px', width: '95%', textAlign: 'left', maxHeight: '90vh', overflowY: 'auto' }}
        onClick={(e) => e.stopPropagation()}
      >
        <button className="pdf-popup-close" onClick={onClose}>
          ✕
        </button>
        <h3 style={{ margin: '0 0 14px', fontSize: '1.2rem' }}>Add Purchase Bill (Stock-In)</h3>

        <form onSubmit={handleSubmit}>
          <div className="grid grid-4" style={{ gap: '10px', marginBottom: '14px' }}>
            <label>
              Supplier Name *
              <input
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
                placeholder="e.g. Sharma Pharma"
                required
              />
            </label>
            <label>
              Supplier Bill No *
              <input
                value={supplierInvoiceNo}
                onChange={(e) => setSupplierInvoiceNo(e.target.value)}
                placeholder="e.g. SP-2026-441"
                required
              />
            </label>
            <label>
              Purchase Date
              <input type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} />
            </label>
            <label>
              Payment Status
              <select
                className="styled-select"
                value={paymentStatus}
                onChange={(e) => setPaymentStatus(e.target.value)}
              >
                <option value="Paid">Paid</option>
                <option value="Credit">Credit</option>
              </select>
            </label>
          </div>

          <div style={{ overflowX: 'auto', marginBottom: '12px', border: '1px solid var(--line)', borderRadius: '8px' }}>
            <table className="purchase-items-table" style={{ minWidth: '780px', fontSize: '12px' }}>
              <thead>
                <tr>
                  <th>Medicine Name</th>
                  <th>Batch</th>
                  <th>Pack</th>
                  <th>Exp</th>
                  <th>Qty</th>
                  <th>Free</th>
                  <th>Cost Rate</th>
                  <th>MRP</th>
                  <th>Barcode</th>
                </tr>
              </thead>
              <tbody>
                {items.map((r, i) => (
                  <tr key={i}>
                    <td><input value={r.name} onChange={(e) => uppercaseInputChange(e, (v) => updateRow(i, 'name', v))} placeholder="DOLO 650MG" /></td>
                    <td><input value={r.batchNo} onChange={(e) => uppercaseInputChange(e, (v) => updateRow(i, 'batchNo', v))} placeholder="DL-01" /></td>
                    <td><PackingInput compact value={r.packing} onChange={(v) => updateRow(i, 'packing', v)} placeholder="1*10" /></td>
                    <td><input value={r.exp} onChange={(e) => updateRow(i, 'exp', e.target.value)} placeholder="12/27" /></td>
                    <td><input type="number" min="1" value={r.quantity} onChange={(e) => updateRow(i, 'quantity', e.target.value)} /></td>
                    <td><input type="number" min="0" value={r.freeQty} onChange={(e) => updateRow(i, 'freeQty', e.target.value)} /></td>
                    <td><input type="number" min="0" step="0.01" value={r.purchasePrice} onChange={(e) => updateRow(i, 'purchasePrice', e.target.value)} /></td>
                    <td><input type="number" min="0" step="0.01" value={r.mrp} onChange={(e) => updateRow(i, 'mrp', e.target.value)} /></td>
                    <td><input value={r.barcode} onChange={(e) => updateRow(i, 'barcode', e.target.value)} placeholder="Optional" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
            <button type="button" className="btn btn-sm btn-muted" onClick={() => setItems((p) => [...p, blankRow()])}>
              + Add Item Row
            </button>
            <div style={{ fontSize: '15px', fontWeight: 700 }}>
              Purchase Total: ₹ {totalCost.toFixed(2)}
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '16px' }}>
            <button type="button" className="btn btn-muted" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Updating Stock...' : 'Save Purchase & Add Stock'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default PurchaseModal;
