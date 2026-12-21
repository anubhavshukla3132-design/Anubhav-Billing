import React, { useEffect, useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { API_BASE } from '../config.js';

function CommandPalette({ open, onClose, onNavigateTab, onOpenZReport, onToggleDark }) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState({ bills: [], meds: [], patients: [] });
  const [loading, setLoading] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setResults({ bills: [], meds: [], patients: [] });
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    if (q.length < 2) {
      setResults({ bills: [], meds: [], patients: [] });
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const [bRes, mRes, pRes] = await Promise.all([
          fetch(`${API_BASE}/api/bills?search=${encodeURIComponent(q)}&limit=4`, { credentials: 'include', signal: controller.signal }),
          fetch(`${API_BASE}/api/medicines/search?q=${encodeURIComponent(q)}`, { credentials: 'include', signal: controller.signal }),
          fetch(`${API_BASE}/api/patients/search?q=${encodeURIComponent(q)}`, { credentials: 'include', signal: controller.signal })
        ]);
        const [bData, mData, pData] = await Promise.all([
          bRes.ok ? bRes.json() : { data: [] },
          mRes.ok ? mRes.json() : [],
          pRes.ok ? pRes.json() : []
        ]);
        setResults({
          bills: (bData.data || []).slice(0, 4),
          meds: (Array.isArray(mData) ? mData : []).slice(0, 4),
          patients: (Array.isArray(pData) ? pData : []).slice(0, 4)
        });
      } catch (_e) {
      } finally {
        setLoading(false);
      }
    }, 200);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, open]);

  if (!open) return null;

  const quickActions = [
    { label: '➕ Create New Bill', keywords: 'new bill invoice pos', action: () => { sessionStorage.removeItem('invoice_form'); sessionStorage.removeItem('invoice_items'); navigate('/billing'); } },
    { label: '📊 Analytics & Profit', keywords: 'analytics revenue profit dashboard', action: () => onNavigateTab ? onNavigateTab('analytics') : navigate('/') },
    { label: '🧾 Saved Invoices', keywords: 'invoices bills history', action: () => onNavigateTab ? onNavigateTab('invoices') : navigate('/') },
    { label: '💳 Khata / Due Ledger', keywords: 'khata udhaar due pending credit', action: () => onNavigateTab ? onNavigateTab('khata') : navigate('/') },
    { label: '💊 Medicine Inventory', keywords: 'inventory medicines stock batch expiry', action: () => onNavigateTab ? onNavigateTab('medicines') : navigate('/') },
    { label: '📦 Stock-In (Purchases)', keywords: 'purchase stock in supplier distributor', action: () => onNavigateTab ? onNavigateTab('purchases') : navigate('/') },
    { label: '👤 Patient History', keywords: 'patients crm', action: () => onNavigateTab ? onNavigateTab('patients') : navigate('/') },
    { label: '📋 Day-End Z-Report', keywords: 'z report closing cash summary', action: () => { if (onOpenZReport) onOpenZReport(); else navigate('/'); } },
    { label: '⚙️ Store Settings & Staff', keywords: 'settings staff users audit', action: () => onNavigateTab ? onNavigateTab('settings') : navigate('/') },
    { label: '🌓 Toggle Dark / Light Theme', keywords: 'theme dark light mode', action: () => onToggleDark && onToggleDark() }
  ];

  const qLower = query.trim().toLowerCase();
  const filteredActions = qLower
    ? quickActions.filter((a) => a.label.toLowerCase().includes(qLower) || a.keywords.includes(qLower))
    : quickActions;

  const runAction = (fn) => {
    fn();
    onClose();
  };

  return (
    <div className="pdf-popup-overlay" onClick={onClose}>
      <div className="cmd-palette-card" onClick={(e) => e.stopPropagation()}>
        <div className="cmd-search-row">
          <span>⌘K</span>
          <input
            ref={inputRef}
            type="text"
            placeholder="Jump to page, bill no, medicine, or patient..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              if (e.key === 'Enter' && filteredActions.length > 0 && !results.bills.length && !results.meds.length) {
                runAction(filteredActions[0].action);
              }
            }}
          />
          <button className="btn btn-sm btn-muted" onClick={onClose}>
            Esc
          </button>
        </div>

        <div className="cmd-results">
          {loading && <div className="cmd-section-title">Searching...</div>}

          {filteredActions.length > 0 && (
            <>
              <div className="cmd-section-title">Quick Actions</div>
              {filteredActions.map((a, idx) => (
                <div key={idx} className="cmd-item" onClick={() => runAction(a.action)}>
                  <span>{a.label}</span>
                  <span className="cmd-hint">Jump</span>
                </div>
              ))}
            </>
          )}

          {results.bills.length > 0 && (
            <>
              <div className="cmd-section-title">Matching Invoices</div>
              {results.bills.map((b) => (
                <div
                  key={b._id}
                  className="cmd-item"
                  onClick={() =>
                    runAction(() => {
                      if (onNavigateTab) onNavigateTab('invoices', b.invoiceNumber);
                      else navigate('/');
                    })
                  }
                >
                  <span>
                    🧾 <strong>{b.invoiceNumber}</strong> — {b.patient?.name || b.patientSnapshot?.name || 'Walk-in'}
                  </span>
                  <span className="cmd-hint">₹{Number(b.finalTotal || 0).toFixed(2)}</span>
                </div>
              ))}
            </>
          )}

          {results.meds.length > 0 && (
            <>
              <div className="cmd-section-title">Matching Medicines</div>
              {results.meds.map((m) => (
                <div
                  key={m._id}
                  className="cmd-item"
                  onClick={() =>
                    runAction(() => {
                      if (onNavigateTab) onNavigateTab('medicines', m.name);
                      else navigate('/');
                    })
                  }
                >
                  <span>
                    💊 <strong>{m.name}</strong> ({m.batchNo})
                  </span>
                  <span className="cmd-hint">
                    Stock: {m.stock} • ₹{m.price}
                  </span>
                </div>
              ))}
            </>
          )}

          {results.patients.length > 0 && (
            <>
              <div className="cmd-section-title">Matching Patients</div>
              {results.patients.map((p) => (
                <div
                  key={p._id}
                  className="cmd-item"
                  onClick={() =>
                    runAction(() => {
                      if (onNavigateTab) onNavigateTab('patients', p.name);
                      else navigate('/');
                    })
                  }
                >
                  <span>
                    👤 <strong>{p.name}</strong> {p.phone ? `(${p.phone})` : ''}
                  </span>
                  <span className="cmd-hint">Patient</span>
                </div>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default CommandPalette;
