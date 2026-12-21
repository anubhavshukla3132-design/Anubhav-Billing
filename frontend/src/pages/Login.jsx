import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { API_BASE } from '../config.js';

function Login() {
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [brand, setBrand] = useState({
    appBrandName: 'MedBill Pro',
    storeName: 'Pharmacy Management & Billing',
    storeLogo: '',
    planName: 'PRO COMMERCIAL'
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
      const res = await fetch(`${API_BASE}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ username: username.trim(), password })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Authentication failed. Please try again.');
      }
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
      <div className="login-left">
        <div className="left-content">
          <div className="login-brand-pill">{brand.planName || 'PRO COMMERCIAL'}</div>
          <img
            src={brand.storeLogo || '/Anubhav.png'}
            alt={`${brand.appBrandName} logo`}
            className="login-logo"
          />
          <h2 className="login-brand-title">{brand.appBrandName || 'MedBill Pro'}</h2>
          <p className="login-brand-sub">{brand.storeName}</p>
          <div className="login-feature-list">
            <span>⚡ A4 &amp; 80mm Thermal POS</span>
            <span>💊 FEFO Batch &amp; Schedule H1</span>
            <span>📊 Profit, Khata &amp; GSTR-1</span>
          </div>
        </div>
      </div>

      <div className="login-right">
        <div className="login-form-wrap">
          <div className="form-header">
            <h1>Sign in</h1>
            <p>Access your pharmacy billing &amp; inventory workspace.</p>
          </div>

          <form onSubmit={handleLogin}>
            <div className={`error-message ${error ? 'show' : ''}`}>
              <div className="error-icon">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="12" r="10" />
                  <path d="M12 8v5" />
                  <path d="M12 16h.01" />
                </svg>
              </div>
              <span className="error-text">{error}</span>
            </div>

            <div className="form-row">
              <span className="field-label">Username</span>
              <div className="field-control">
                <div className="input-wrap">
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
            </div>

            <div className="form-row">
              <span className="field-label">Password</span>
              <div className="field-control">
                <div className="input-wrap">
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
            </div>

            <button className={`primary-btn ${loading ? 'loading' : ''}`} type="submit" disabled={loading}>
              <span className="btn-label">{loading ? 'Signing in...' : 'Sign In to Workspace'}</span>
              <span className="btn-spinner"></span>
            </button>
          </form>

          <div className="form-footer">
            <p>Role-based access enabled for Store Owners &amp; Counter Staff.</p>
            <div className="secured">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </svg>
              Encrypted session &amp; audit logging active
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default Login;
