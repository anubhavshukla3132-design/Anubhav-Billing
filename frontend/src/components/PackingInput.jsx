import React, { useEffect, useRef, useState } from 'react';

export const PACKING_OPTIONS = ['1*1', '1*10', '1*15', '1*20'];
const MANUAL_OPTION = '__MANUAL__';

export function uppercaseInputChange(e, onValue) {
  const input = e.target;
  const start = input.selectionStart;
  const end = input.selectionEnd;
  const raw = input.value;
  const upper = raw.toUpperCase();
  onValue(upper);
  if (start !== null && end !== null && raw !== upper) {
    requestAnimationFrame(() => {
      try {
        input.setSelectionRange(start, end);
      } catch (_e) {}
    });
  }
}

function PackingInput({
  id,
  name = 'packing',
  value = '',
  onChange,
  onKeyDown,
  placeholder = '1*10',
  compact = false
}) {
  const strValue = String(value ?? '');
  const isPreset = PACKING_OPTIONS.includes(strValue);
  const [manualMode, setManualMode] = useState(() => Boolean(strValue && !isPreset));
  const inputRef = useRef(null);

  useEffect(() => {
    const isFocused = inputRef.current && document.activeElement === inputRef.current;
    if (isFocused) return;
    if (strValue && !PACKING_OPTIONS.includes(strValue)) {
      setManualMode(true);
    } else {
      setManualMode(false);
    }
  }, [strValue]);

  const openManual = () => {
    setManualMode(true);
    requestAnimationFrame(() => {
      if (inputRef.current) {
        inputRef.current.focus();
        inputRef.current.select();
      }
    });
  };

  if (manualMode) {
    return (
      <div className={`packing-manual-wrap${compact ? ' compact' : ''}`}>
        <input
          ref={inputRef}
          id={id}
          name={name}
          type="text"
          value={strValue}
          placeholder={placeholder}
          onChange={(e) => uppercaseInputChange(e, onChange)}
          onKeyDown={onKeyDown}
        />
        <button
          type="button"
          className="packing-toggle-btn"
          tabIndex={-1}
          title="Choose from dropdown"
          aria-label="Choose packing from dropdown"
          onClick={() => setManualMode(false)}
        >
          ▾
        </button>
      </div>
    );
  }

  return (
    <select
      id={id}
      name={name}
      className={`styled-select packing-select${compact ? ' compact' : ''}`}
      value={strValue}
      onChange={(e) => {
        const next = e.target.value;
        if (next === MANUAL_OPTION) {
          openManual();
          return;
        }
        onChange(next);
      }}
      onKeyDown={onKeyDown}
    >
      <option value="">Select</option>
      {strValue && !isPreset && <option value={strValue}>{strValue}</option>}
      {PACKING_OPTIONS.map((opt) => (
        <option key={opt} value={opt}>
          {opt}
        </option>
      ))}
      <option value={MANUAL_OPTION}>Manual</option>
    </select>
  );
}

export default PackingInput;
