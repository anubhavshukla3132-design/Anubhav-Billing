import React, { useEffect } from 'react';

function ConfirmModal({
  open,
  title = 'Confirm action',
  message = '',
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
  onConfirm,
  onCancel
}) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onCancel?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div className="pdf-popup-overlay" onClick={onCancel} role="dialog" aria-modal="true" aria-labelledby="confirm-modal-title">
      <div
        className="pdf-popup-card"
        style={{ maxWidth: '400px', textAlign: 'left' }}
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" className="pdf-popup-close" onClick={onCancel} aria-label="Close">
          ✕
        </button>
        <h3 id="confirm-modal-title" style={{ margin: '0 0 8px', fontSize: '16.5px', fontWeight: 600, letterSpacing: '-0.02em' }}>
          {title}
        </h3>
        {message && (
          <p style={{ margin: '0 0 18px', fontSize: '13px', lineHeight: 1.5, color: 'var(--muted)' }}>
            {message}
          </p>
        )}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
          <button type="button" className="btn btn-sm btn-outline" onClick={onCancel}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`btn btn-sm ${danger ? 'btn-danger' : 'btn-primary'}`}
            autoFocus
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export default ConfirmModal;
