import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { API_BASE, apiFetch, setAuthToken } from '../config.js';

function Login() {
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [brand, setBrand] = useState({
    appBrandName: 'MedBill Pro',
    storeName: '',
    storeLogo: ''
  });

  useEffect(() => {
    document.body.classList.add('login-page');
    fetch(`${API_BASE}/auth/brand`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setBrand(d))
      .catch(() => {});
    return () => document.body.classList.remove('login-page');
  }, []);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const res = await apiFetch(`${API_BASE}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Authentication failed. Please try again.');
      }
      if (data.token) setAuthToken(data.token);
      sessionStorage.removeItem('invoice_form');
      sessionStorage.removeItem('invoice_items');
      navigate('/', { replace: true });
    } catch (err) {
      setError(err.message);
      setPassword('');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-shell">
      <aside className="login-left">
        <div className="login-grid-bg" aria-hidden="true" />
        <div className="login-accent-glow" aria-hidden="true" />

        <div className="login-left-inner">
          <div className="login-brand-row">
            <img
              src={brand.storeLogo || '/logo.png'}
              alt={brand.appBrandName || 'MedBill Pro'}
              className="login-logo-mark"
            />
            <span className="login-wordmark">{brand.appBrandName || 'MedBill Pro'}</span>
          </div>

          <div className="login-hero">
            <h2 className="login-headline">
              Precision billing for<br />modern pharmacies.
            </h2>
            <p className="login-sub">
              Fast A4 and 80mm thermal invoicing, batch expiry control, and GST-ready registers in one workspace.
            </p>

            {/* Minimal Live Receipt Card Motif */}
            <div className="login-preview-card" aria-hidden="true">
              <div className="lpc-head">
                <div>
                  <div className="lpc-store">{brand.storeName || 'KRISHNA MEDICAL STORE'}</div>
                  <div className="lpc-id">INV · KMS00129</div>
                </div>
                <span className="lpc-status">Paid</span>
              </div>
              <div className="lpc-lines">
                <div className="lpc-row">
                  <span>Paracetamol 500mg <small>B012 · 10 T</small></span>
                  <strong>₹ 120.00</strong>
                </div>
                <div className="lpc-row">
                  <span>Amoxicillin 625mg <small>B044 · 6 T</small></span>
                  <strong>₹ 262.50</strong>
                </div>
              </div>
              <div className="lpc-foot">
                <span>Grand Total</span>
                <strong>₹ 382.50</strong>
              </div>
            </div>
          </div>

          <div className="login-meta-strip">
            <div>
              <strong>A4 &amp; 80mm</strong>
              <span>Bill formats</span>
            </div>
            <div>
              <strong>Batch &amp; Expiry</strong>
              <span>Easy tracking</span>
            </div>
            <div>
              <strong>GST Reports</strong>
              <span>Ready for CA</span>
            </div>
          </div>
        </div>
      </aside>

      <main className="login-right">
        <div className="login-form-card">
          <div className="form-header">
            {brand.storeName && <div className="login-store-kicker">{brand.storeName}</div>}
            <h1>Sign in</h1>
            <p>Enter your account credentials to open your workspace.</p>
          </div>

          <form onSubmit={handleLogin}>
            <div className={`error-message ${error ? 'show' : ''}`}>
              <svg className="error-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
              <span>{error}</span>
            </div>

            <div className="form-group">
              <label htmlFor="username" className="field-label">Username</label>
              <div className="input-wrap">
                <svg className="input-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                  <circle cx="12" cy="7" r="4" />
                </svg>
                <input
                  id="username"
                  name="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                  autoComplete="username"
                  placeholder="Enter username"
                />
              </div>
            </div>

            <div className="form-group">
              <label htmlFor="password" className="field-label">Password</label>
              <div className="input-wrap">
                <svg className="input-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                  <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                </svg>
                <input
                  id="password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  autoComplete="current-password"
                  placeholder="Enter password"
                />
                <button
                  type="button"
                  className="toggle-visibility"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
            </div>

            <button className={`primary-btn ${loading ? 'loading' : ''}`} type="submit" disabled={loading}>
              <span>{loading ? 'Signing in...' : 'Continue to workspace'}</span>
              {loading ? (
                <span className="btn-spinner" />
              ) : (
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <line x1="5" y1="12" x2="19" y2="12" />
                  <polyline points="12 5 19 12 12 19" />
                </svg>
              )}
            </button>
          </form>

          <div className="login-card-foot">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
            </svg>
            <span>For store owner and staff only</span>
          </div>
        </div>
      </main>
    </div>
  );
}

export default Login;
