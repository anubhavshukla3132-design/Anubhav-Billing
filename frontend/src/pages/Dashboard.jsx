import React, { useEffect, useState, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useToast } from '../components/Toast.jsx';
import { useDarkMode } from '../hooks/useDarkMode.js';
import ConfirmModal from '../components/ConfirmModal.jsx';
import PackingInput, { uppercaseInputChange } from '../components/PackingInput.jsx';
import { IconArrowLeft, IconEye, IconSun, IconMoon } from '../components/Icons.jsx';
import { API_BASE } from '../config.js';
import {
  ITEMS_PER_PAGE,
  MAX_PAGES_PER_BILL,
  MAX_BILL_ITEMS,
  computeAmount,
  getExpiryClass,
  normalizeIndianPhone,
  openWhatsAppBill,
  sharePdfFile,
  triggerBlobDownload
} from '../utils/billing.js';

const getTodayIST = () => {
  const ist = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  const dd = String(ist.getUTCDate()).padStart(2, '0');
  const mm = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = ist.getUTCFullYear();
  return `${dd}/${mm}/${yyyy}`;
};

const getDefaultForm = (settings = null) => ({
  storeName: settings?.storeName || 'KRISHNA MEDICAL STORE',
  storeTagline: settings?.storeTagline || 'Shop No. CP-1, LGF-22, Jeevan Plaza',
  storeAddress: settings?.storeAddress || 'Vipul Khand-2, Gomti Nagar, Lucknow - 226010',
  storePhone: settings?.storePhone || 'Phone: +91 9559953132',
  storeEmail: settings?.storeEmail || 'Email: krishnamedicalstoregtl@gmail.com',
  gstin: settings?.gstin || '09FICPP4622N1ZR',
  drugLicense1: settings?.drugLicense1 || 'UP32200005490',
  drugLicense2: settings?.drugLicense2 || 'UP32210005485',
  signatoryName: settings?.signatoryName || 'Anubhav Shukla',
  upiId: settings?.upiId || '',
  jurisdictionCity: settings?.jurisdictionCity || 'Lucknow',
  termsLine1: settings?.termsLine1 || 'Goods once sold will not be taken back.',
  termsLine2: settings?.termsLine2 || 'We believe in quality and best service.',
  invoiceThemeColor: settings?.invoiceThemeColor || '#60dde5',
  billNo: '',
  billDate: getTodayIST(),
  patientName: '',
  patientAddress: '',
  patientMobile: '',
  doctorName: '',
  prescription: '',
  footerNote: '',
  paymentMode: 'Cash',
  paymentStatus: 'Paid',
  paidAmount: ''
});

const blankItem = () => ({
  medicineId: '',
  productName: '',
  packing: '',
  batchNo: '',
  exp: '',
  hsn: '',
  scheduleType: 'OTC',
  gstRate: '',
  quantity: '',
  mrp: '',
  discount: '',
  amount: '',
  manual: false,
  stock: null
});

function Dashboard() {
  const navigate = useNavigate();
  const toast = useToast();
  const { dark, toggle: toggleDark } = useDarkMode();
  const [storeSettings, setStoreSettings] = useState(null);
  const [currentUser, setCurrentUser] = useState(null);

  const [form, setForm] = useState(() => {
    const saved = sessionStorage.getItem('invoice_form');
    if (saved) {
      try {
        return { ...getDefaultForm(), ...JSON.parse(saved) };
      } catch (_e) {}
    }
    return getDefaultForm();
  });

  const [items, setItems] = useState(() => {
    const saved = sessionStorage.getItem('invoice_items');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length) return parsed;
      } catch (_e) {}
    }
    return Array.from({ length: 5 }, () => blankItem());
  });

  const [generating, setGenerating] = useState(false);
  const [printFormat, setPrintFormat] = useState('a4');
  const [storePanelOpen, setStorePanelOpen] = useState(false);
  const [showLivePreview, setShowLivePreview] = useState(false);
  const [suggestions, setSuggestions] = useState({});
  const [activeSuggestionIdx, setActiveSuggestionIdx] = useState({});
  const [patientSuggestions, setPatientSuggestions] = useState([]);
  const [showPatientDropdown, setShowPatientDropdown] = useState(false);
  const [doctorSuggestions, setDoctorSuggestions] = useState([]);
  const [showDoctorDropdown, setShowDoctorDropdown] = useState(false);
  const [activeDoctorIdx, setActiveDoctorIdx] = useState(0);
  const [pdfUrl, setPdfUrl] = useState(null);
  const [pdfBlob, setPdfBlob] = useState(null);
  const [showPdfPopup, setShowPdfPopup] = useState(false);
  const [showConfirmGenerate, setShowConfirmGenerate] = useState(false);
  const [showConfirmReset, setShowConfirmReset] = useState(false);
  const [lastBillSnapshot, setLastBillSnapshot] = useState(null);

  const medSearchTimers = useRef({});
  const medSearchControllers = useRef({});
  const medSearchCache = useRef(new Map());
  const patSearchTimer = useRef(null);
  const docSearchTimer = useRef(null);
  const docSearchController = useRef(null);
  const pdfUrlRef = useRef(null);

  useEffect(() => {
    pdfUrlRef.current = pdfUrl;
  }, [pdfUrl]);

  useEffect(() => {
    sessionStorage.setItem('invoice_form', JSON.stringify(form));
  }, [form]);

  useEffect(() => {
    sessionStorage.setItem('invoice_items', JSON.stringify(items));
  }, [items]);

  useEffect(() => {
    return () => {
      if (pdfUrlRef.current) URL.revokeObjectURL(pdfUrlRef.current);
    };
  }, []);

  const clearPdfPreview = () => {
    if (pdfUrl) URL.revokeObjectURL(pdfUrl);
    setPdfUrl(null);
    setPdfBlob(null);
    setShowPdfPopup(false);
  };

  const fetchNextBillNo = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/next-bill-number`, { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        setForm((prev) => ({ ...prev, billNo: data.nextBillNo }));
      }
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    async function initBilling() {
      try {
        const [authRes, settingsRes] = await Promise.all([
          fetch(`${API_BASE}/auth/me`, { credentials: 'include' }),
          fetch(`${API_BASE}/api/settings`, { credentials: 'include' })
        ]);
        if (authRes.status === 401) {
          navigate('/login', { replace: true });
          return;
        }
        if (authRes.ok) {
          const authData = await authRes.json();
          setCurrentUser(authData.user || null);
        }
        if (settingsRes.ok) {
          const settings = await settingsRes.json();
          setStoreSettings(settings);
          setForm((prev) => ({
            ...prev,
            storeName: prev.storeName || settings.storeName,
            storeTagline: prev.storeTagline || settings.storeTagline,
            storeAddress: prev.storeAddress || settings.storeAddress,
            storePhone: prev.storePhone || settings.storePhone,
            storeEmail: prev.storeEmail || settings.storeEmail,
            gstin: prev.gstin || settings.gstin,
            drugLicense1: prev.drugLicense1 || settings.drugLicense1,
            drugLicense2: prev.drugLicense2 || settings.drugLicense2,
            signatoryName: settings.signatoryName || prev.signatoryName,
            upiId: settings.upiId || prev.upiId,
            jurisdictionCity: settings.jurisdictionCity || prev.jurisdictionCity,
            termsLine1: settings.termsLine1 || prev.termsLine1,
            termsLine2: settings.termsLine2 || prev.termsLine2,
            invoiceThemeColor: settings.invoiceThemeColor || prev.invoiceThemeColor
          }));
        }
      } catch (_err) {
        navigate('/login', { replace: true });
      }
    }
    initBilling();

    const saved = sessionStorage.getItem('invoice_form');
    let hasSavedBillNo = false;
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed.billNo) hasSavedBillNo = true;
      } catch (_e) {}
    }
    if (!hasSavedBillNo) {
      fetchNextBillNo();
    }
  }, [navigate]);

  useEffect(() => {
    const original = document.body.style.overflow;
    document.body.style.overflow = storePanelOpen ? 'hidden' : original || 'auto';
    return () => {
      document.body.style.overflow = original || 'auto';
    };
  }, [storePanelOpen]);

  const activeItems = useMemo(
    () => items.filter((i) => i.productName && i.productName.trim() !== ''),
    [items]
  );

  const summary = useMemo(() => {
    let grossTotal = 0;
    let netTotal = 0;
    let gstTotal = 0;
    for (const item of activeItems) {
      const qty = Number(item.quantity) || 0;
      const mrp = Number(item.mrp) || 0;
      const disc = Math.min(100, Math.max(0, Number(item.discount) || 0));
      const net = Number(computeAmount(item) || item.amount) || 0;
      const gross = qty > 0 && mrp > 0 ? net / Math.max(0.0001, 1 - disc / 100) : net;
      const gstRate = Number(item.gstRate) || 0;
      const gst = gstRate > 0 ? (net * gstRate) / (100 + gstRate) : 0;
      grossTotal += gross;
      netTotal += net;
      gstTotal += gst;
    }
    return {
      grossTotal,
      discountTotal: Math.max(0, grossTotal - netTotal),
      gstTotal,
      netTotal
    };
  }, [activeItems]);

  const updateForm = (field, value) => {
    setForm((prev) => {
      const next = { ...prev, [field]: value };
      if (field === 'paymentMode' && value === 'Credit' && prev.paymentStatus === 'Paid') {
        next.paymentStatus = 'Pending';
      } else if (field === 'paymentMode' && value !== 'Credit' && prev.paymentStatus === 'Pending') {
        next.paymentStatus = 'Paid';
      }
      return next;
    });
  };

  const handlePatientQuery = (field, value) => {
    updateForm(field, value);
    if (patSearchTimer.current) clearTimeout(patSearchTimer.current);

    if (value.trim().length < 2) {
      setPatientSuggestions([]);
      setShowPatientDropdown(false);
      return;
    }

    patSearchTimer.current = setTimeout(async () => {
      try {
        const res = await fetch(
          `${API_BASE}/api/patients/search?q=${encodeURIComponent(value.trim())}`,
          { credentials: 'include' }
        );
        if (res.ok) {
          const data = await res.json();
          setPatientSuggestions(data);
          setShowPatientDropdown(data.length > 0);
        }
      } catch (_e) {}
    }, 200);
  };

  const selectPatient = (patient) => {
    setForm((prev) => ({
      ...prev,
      patientName: patient.name || prev.patientName,
      patientMobile: patient.phone || prev.patientMobile,
      patientAddress: patient.address || prev.patientAddress
    }));
    setPatientSuggestions([]);
    setShowPatientDropdown(false);
  };

  const fetchDoctorSuggestions = (query) => {
    if (docSearchTimer.current) clearTimeout(docSearchTimer.current);
    if (docSearchController.current) {
      docSearchController.current.abort();
      docSearchController.current = null;
    }

    docSearchTimer.current = setTimeout(async () => {
      const controller = new AbortController();
      docSearchController.current = controller;
      try {
        const res = await fetch(
          `${API_BASE}/api/bills/doctors?q=${encodeURIComponent(String(query || '').trim())}`,
          { credentials: 'include', signal: controller.signal }
        );
        if (res.ok) {
          const data = await res.json();
          setDoctorSuggestions(Array.isArray(data) ? data : []);
          setActiveDoctorIdx(0);
          setShowDoctorDropdown(Array.isArray(data) && data.length > 0);
        }
      } catch (e) {
        if (e.name !== 'AbortError') {
          setDoctorSuggestions([]);
        }
      }
    }, 140);
  };

  const handleDoctorQuery = (val) => {
    updateForm('doctorName', val);
    fetchDoctorSuggestions(val);
  };

  const selectDoctor = (doctor) => {
    updateForm('doctorName', doctor.name);
    setDoctorSuggestions([]);
    setShowDoctorDropdown(false);
  };

  const handleDoctorKeyDown = (e) => {
    if (!showDoctorDropdown || doctorSuggestions.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveDoctorIdx((prev) => (prev + 1) % doctorSuggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveDoctorIdx((prev) => (prev - 1 + doctorSuggestions.length) % doctorSuggestions.length);
    } else if (e.key === 'Escape') {
      setShowDoctorDropdown(false);
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      if (doctorSuggestions[activeDoctorIdx]) {
        if (e.key === 'Enter') e.preventDefault();
        selectDoctor(doctorSuggestions[activeDoctorIdx]);
      }
    }
  };

  const updateItem = (index, field, value) => {
    setItems((prev) =>
      prev.map((item, idx) => {
        if (idx !== index) return item;
        const next = { ...item, [field]: value };
        if (field !== 'amount') {
          next.manual = false;
          next.amount = computeAmount(next);
        } else {
          const qty = Number(next.quantity) || 0;
          const mrp = Number(next.mrp) || 0;
          const hasRate = qty > 0 && mrp > 0;
          next.manual = !hasRate;
          next.amount = hasRate ? computeAmount(next) : value;
        }
        if (['packing', 'quantity', 'mrp', 'discount'].includes(field)) {
          next.amount = computeAmount(next);
        }
        if (field === 'productName' && value !== item.productName) {
          next.stock = null;
          next.medicineId = '';
        }
        return next;
      })
    );
  };

  const handleExpChange = (idx, val) => {
    let v = val.replace(/\D/g, '');
    if (v.length > 4) v = v.substring(0, 4);
    if (v.length >= 2) {
      let mm = parseInt(v.substring(0, 2), 10);
      if (mm > 12) mm = 12;
      if (mm === 0) mm = 1;
      const mmStr = mm.toString().padStart(2, '0');
      if (v.length > 2) v = `${mmStr}/${v.substring(2)}`;
      else v = val.endsWith('/') ? `${mmStr}/` : mmStr;
    }
    updateItem(idx, 'exp', v);
  };

  const handleMedicineSearch = (idx, query) => {
    updateItem(idx, 'productName', query);
    if (medSearchTimers.current[idx]) clearTimeout(medSearchTimers.current[idx]);
    if (medSearchControllers.current[idx]) {
      medSearchControllers.current[idx].abort();
      delete medSearchControllers.current[idx];
    }

    const trimmed = query.trim();
    const cacheKey = trimmed.toLowerCase();

    if (trimmed.length > 1) {
      const cached = medSearchCache.current.get(cacheKey);
      if (cached && Date.now() - cached.ts < 30000) {
        setSuggestions((prev) => ({ ...prev, [idx]: cached.data }));
        setActiveSuggestionIdx((prev) => ({ ...prev, [idx]: 0 }));
        return;
      }

      medSearchTimers.current[idx] = setTimeout(async () => {
        const controller = new AbortController();
        medSearchControllers.current[idx] = controller;
        try {
          const res = await fetch(
            `${API_BASE}/api/medicines/search?q=${encodeURIComponent(trimmed)}`,
            { credentials: 'include', signal: controller.signal }
          );
          if (res.ok) {
            const data = await res.json();
            if (medSearchCache.current.size >= 50) {
              const oldestKey = medSearchCache.current.keys().next().value;
              medSearchCache.current.delete(oldestKey);
            }
            medSearchCache.current.set(cacheKey, { data, ts: Date.now() });
            setSuggestions((prev) => ({ ...prev, [idx]: data }));
            setActiveSuggestionIdx((prev) => ({ ...prev, [idx]: 0 }));
          }
        } catch (e) {
          if (e.name !== 'AbortError') {
            console.error('Search failed', e);
          }
        }
      }, 160);
    } else {
      setSuggestions((prev) => ({ ...prev, [idx]: [] }));
    }
  };

  const selectMedicine = (idx, med, defaultQty = '') => {
    if (getExpiryClass(med.exp) === 'expiry-expired') {
      if (storeSettings?.blockExpiredBilling) {
        toast.error(`${med.name} (Batch ${med.batchNo}) is expired (${med.exp}) and blocked by store settings.`);
        return;
      }
      toast.warning(`Warning: ${med.name} (Batch ${med.batchNo}) expired on ${med.exp}!`);
    }

    setItems((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const next = {
          ...item,
          medicineId: med._id || '',
          productName: String(med.name || '').toUpperCase(),
          mrp: med.price ?? '',
          packing: String(med.packing || '10 T').toUpperCase(),
          batchNo: String(med.batchNo || 'NA').toUpperCase(),
          exp: med.exp || '12/26',
          hsn: med.hsn || '',
          scheduleType: med.scheduleType || 'OTC',
          gstRate: med.gstRate ?? '',
          quantity: defaultQty !== '' ? defaultQty : item.quantity,
          stock: typeof med.stock === 'number' ? med.stock : null,
          manual: false
        };
        next.amount = computeAmount(next);
        return next;
      })
    );
    setSuggestions((prev) => ({ ...prev, [idx]: [] }));
  };

  const addRow = () => {
    setItems((prev) => {
      if (prev.length >= MAX_BILL_ITEMS) {
        toast.warning(`Maximum ${MAX_BILL_ITEMS} medicines allowed per bill (${MAX_PAGES_PER_BILL} A4 pages × ${ITEMS_PER_PAGE}/page).`);
        return prev;
      }
      return [...prev, blankItem()];
    });
  };

  const removeRow = (idx) => {
    setItems((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      return next.length ? next : [blankItem()];
    });
  };

  const validateBeforeGenerate = () => {
    if (!form.billNo || !form.billNo.trim()) {
      toast.warning('Bill No is required to generate PDF.');
      return false;
    }

    if (activeItems.length === 0) {
      toast.warning('Please add at least one medicine before generating the bill.');
      return false;
    }

    if (activeItems.length > MAX_BILL_ITEMS) {
      toast.error(
        `Maximum ${MAX_BILL_ITEMS} medicines allowed per bill (${MAX_PAGES_PER_BILL} A4 pages × ${ITEMS_PER_PAGE}/page).`
      );
      return false;
    }

    const overStockItems = activeItems.filter((item) => {
      const qty = Number(item.quantity) || 0;
      if (qty <= 0) return false;
      if (typeof item.stock === 'number' && !Number.isNaN(item.stock)) {
        return qty > item.stock;
      }
      return false;
    });

    if (overStockItems.length > 0) {
      toast.error(
        `Stock insufficient for: ${overStockItems
          .map((i) => `${i.productName} (Available: ${i.stock}, Requested: ${i.quantity})`)
          .join(', ')}`
      );
      return false;
    }

    return true;
  };

  const requestGenerate = () => {
    if (!validateBeforeGenerate()) return;
    setShowConfirmGenerate(true);
  };

  const handleGenerate = async () => {
    if (!validateBeforeGenerate()) return;
    setShowConfirmGenerate(false);

    setGenerating(true);
    const snapshotForShare = {
      storeName: form.storeName,
      billNo: form.billNo,
      billDate: form.billDate,
      patientName: form.patientName || 'Walk-in',
      patientMobile: form.patientMobile,
      paymentMode: form.paymentMode,
      paymentStatus: form.paymentStatus,
      upiId: form.upiId || storeSettings?.upiId,
      grandTotal: summary.netTotal.toFixed(2),
      items: activeItems.map((i) => ({ ...i, amount: computeAmount(i) || i.amount }))
    };

    try {
      const payload = {
        ...form,
        format: printFormat,
        grandTotal: summary.netTotal.toFixed(2),
        items: activeItems.map(({ manual, ...rest }) => rest)
      };

      const res = await fetch(`${API_BASE}/api/generate-pdf`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (res.status === 401) {
        navigate('/login', { replace: true });
        return;
      }
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'PDF generation failed');
      }

      const blob = await res.blob();
      if (pdfUrl) URL.revokeObjectURL(pdfUrl);
      const url = URL.createObjectURL(blob);
      setPdfBlob(blob);
      setPdfUrl(url);
      medSearchCache.current.clear();
      setLastBillSnapshot(snapshotForShare);

      setForm(getDefaultForm(storeSettings));
      setItems(Array.from({ length: 5 }, () => blankItem()));
      sessionStorage.removeItem('invoice_form');
      sessionStorage.removeItem('invoice_items');
      fetchNextBillNo();

      toast.success(`Invoice ${snapshotForShare.billNo} saved & generated!`);
      setShowPdfPopup(true);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setGenerating(false);
    }
  };

  const performReset = () => {
    setShowConfirmReset(false);
    toast.info('Form reset successfully');
    setForm(getDefaultForm(storeSettings));
    setItems(Array.from({ length: 5 }, () => blankItem()));
    clearPdfPreview();
    sessionStorage.removeItem('invoice_form');
    sessionStorage.removeItem('invoice_items');
    fetchNextBillNo();
  };

  const handleReset = (force = false) => {
    if (!force) {
      setShowConfirmReset(true);
      return;
    }
    performReset();
  };

  // Global Keyboard-First POS Shortcuts
  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        if (!generating && !showPdfPopup && !showConfirmGenerate && !showConfirmReset) requestGenerate();
        return;
      }
      if (e.key === 'F2') {
        e.preventDefault();
        const emptyIdx = items.findIndex((it) => !it.productName || !it.productName.trim());
        const targetIdx = emptyIdx !== -1 ? emptyIdx : 0;
        document.getElementById(`prod-${targetIdx}`)?.focus();
        return;
      }
      if (e.key === 'F4') {
        e.preventDefault();
        addRow();
        return;
      }
      if (e.altKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        handleReset(false);
        return;
      }
      if (e.key === 'Escape') {
        setStorePanelOpen(false);
        setShowPdfPopup(false);
        setShowConfirmGenerate(false);
        setShowConfirmReset(false);
        setSuggestions({});
        setShowPatientDropdown(false);
        setShowDoctorDropdown(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleInputKeyDown = (e, field, idx) => {
    const list = suggestions[idx] || [];
    if (field === 'productName' && list.length > 0) {
      const currentActive = activeSuggestionIdx[idx] || 0;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveSuggestionIdx((prev) => ({ ...prev, [idx]: (currentActive + 1) % list.length }));
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveSuggestionIdx((prev) => ({
          ...prev,
          [idx]: (currentActive - 1 + list.length) % list.length
        }));
        return;
      }
      if (e.key === 'Escape') {
        setSuggestions((prev) => ({ ...prev, [idx]: [] }));
        return;
      }
      if (e.key === 'Tab' || e.key === 'Enter') {
        e.preventDefault();
        selectMedicine(idx, list[currentActive] || list[0]);
        setTimeout(() => document.getElementById(`qty-${idx}`)?.focus(), 40);
        return;
      }
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      let nextId = '';
      if (field === 'productName') nextId = `pack-${idx}`;
      else if (field === 'packing') nextId = `batch-${idx}`;
      else if (field === 'batchNo') nextId = `exp-${idx}`;
      else if (field === 'exp') nextId = `qty-${idx}`;
      else if (field === 'quantity') nextId = `mrp-${idx}`;
      else if (field === 'mrp') nextId = `disc-${idx}`;
      else if (field === 'discount') {
        if (idx === items.length - 1) {
          addRow();
          setTimeout(() => document.getElementById(`prod-${idx + 1}`)?.focus(), 40);
          return;
        }
        nextId = `prod-${idx + 1}`;
      }
      setTimeout(() => document.getElementById(nextId)?.focus(), 40);
    }
  };

  return (
    <div>
      <header className="toolbar">
        <div className="toolbar-right" style={{ width: '100%', justifyContent: 'space-between', display: 'flex', gap: '8px', alignItems: 'center' }}>
          <button
            className="btn btn-sm btn-outline"
            onClick={() => navigate('/')}
          >
            <IconArrowLeft size={14} />
            <span>Dashboard</span>
          </button>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <button
              className={`btn btn-sm ${showLivePreview ? 'btn-primary' : 'btn-outline'}`}
              onClick={() => setShowLivePreview((v) => !v)}
            >
              <IconEye size={14} />
              <span><span className="hide-mobile">Live </span>Preview</span>
            </button>
            <button
              className="btn btn-sm btn-outline"
              onClick={() => setStorePanelOpen(true)}
            >
              Store <span className="hide-mobile">Details</span>
            </button>
            {currentUser && (
              <span className="role-pill hide-mobile">{currentUser.role === 'owner' ? 'Owner' : 'Staff'}</span>
            )}
            <button
              type="button"
              className="icon-btn"
              onClick={toggleDark}
              title={dark ? 'Switch to light theme' : 'Switch to dark theme'}
              aria-label="Toggle theme"
            >
              {dark ? <IconSun size={15} /> : <IconMoon size={15} />}
            </button>
          </div>
        </div>
      </header>

      <main className={`container ${showLivePreview ? 'billing-split-wrap' : ''}`}>
        <div className="billing-main-col">
          {storePanelOpen && <div className="panel-overlay" onClick={() => setStorePanelOpen(false)}></div>}
          <aside className={`store-panel ${storePanelOpen ? 'open' : ''}`}>
            <div className="panel-header">
              <div>
                <p className="eyebrow">Store &amp; Bill</p>
                <h3>Store &amp; Bill Details</h3>
              </div>
              <button className="btn btn-muted" onClick={() => setStorePanelOpen(false)}>
                Back
              </button>
            </div>
            <div className="panel-body">
              <label>
                Store Name
                <input value={form.storeName} onChange={(e) => updateForm('storeName', e.target.value)} />
              </label>
              <label>
                GSTIN
                <input value={form.gstin} onChange={(e) => updateForm('gstin', e.target.value)} />
              </label>
              <label>
                Bill No
                <input
                  value={form.billNo}
                  placeholder="KMS00226"
                  onChange={(e) => updateForm('billNo', e.target.value)}
                />
              </label>
              <label>
                Tagline
                <input value={form.storeTagline} onChange={(e) => updateForm('storeTagline', e.target.value)} />
              </label>
              <label>
                Address
                <input value={form.storeAddress} onChange={(e) => updateForm('storeAddress', e.target.value)} />
              </label>
              <label>
                Store Phone
                <input value={form.storePhone} onChange={(e) => updateForm('storePhone', e.target.value)} />
              </label>
              <label>
                Store Email
                <input value={form.storeEmail} onChange={(e) => updateForm('storeEmail', e.target.value)} />
              </label>
              <label>
                Drug License 1
                <input value={form.drugLicense1} onChange={(e) => updateForm('drugLicense1', e.target.value)} />
              </label>
              <label>
                Drug License 2
                <input value={form.drugLicense2} onChange={(e) => updateForm('drugLicense2', e.target.value)} />
              </label>
              <label>
                Signatory Name
                <input value={form.signatoryName || ''} onChange={(e) => updateForm('signatoryName', e.target.value)} />
              </label>
              <label>
                Footer Note (Optional)
                <input
                  value={form.footerNote || ''}
                  placeholder="Special note on bill bottom"
                  onChange={(e) => updateForm('footerNote', e.target.value)}
                />
              </label>
            </div>
          </aside>

          {/* Store & Bill Header Bar */}
          <section className="card chip-bar">
            <div>
              <div className="chip-title">Store</div>
              <div className="chip-value">{form.storeName || 'Tap to set store details'}</div>
              <div className="shortcut-bar">
                <span><kbd>F2</kbd> Medicine</span>
                <span><kbd>F4</kbd> +Row</span>
                <span><kbd>⌘/Ctrl+Enter</kbd> PDF</span>
              </div>
            </div>
            <div className="chip-input">
              <div className="chip-title">Bill No</div>
              <input
                value={form.billNo}
                placeholder="Enter Bill No"
                onChange={(e) => updateForm('billNo', e.target.value)}
              />
            </div>
          </section>

          <section className="card">
            <div className="section-head">
              <div>
                <p className="eyebrow">Patient &amp; Payment</p>
                <h2>Patient Details</h2>
              </div>
            </div>
            <div className="grid grid-3 patient-grid patient-details-grid">
              <label style={{ position: 'relative' }}>
                Patient Name (Type to search existing)
                <input
                  value={form.patientName}
                  autoComplete="off"
                  onChange={(e) => handlePatientQuery('patientName', e.target.value)}
                  onBlur={() => setTimeout(() => setShowPatientDropdown(false), 180)}
                  placeholder="Full name (or leave blank for Walk-in)"
                />
                {showPatientDropdown && patientSuggestions.length > 0 && (
                  <div className="autocomplete-dropdown">
                    {patientSuggestions.map((p) => (
                      <div key={p._id} className="autocomplete-item" onMouseDown={() => selectPatient(p)}>
                        <strong>{p.name}</strong>
                        <span className="autocomplete-meta">
                          {p.phone || 'No mobile'} {p.address ? `• ${p.address}` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </label>
              <label>
                Patient Mobile
                <input
                  value={form.patientMobile}
                  autoComplete="off"
                  onChange={(e) => handlePatientQuery('patientMobile', e.target.value)}
                  placeholder="10 digit mobile"
                />
              </label>
              <label style={{ position: 'relative' }}>
                Doctor Name
                <input
                  value={form.doctorName}
                  autoComplete="off"
                  onFocus={() => fetchDoctorSuggestions(form.doctorName)}
                  onChange={(e) => handleDoctorQuery(e.target.value)}
                  onKeyDown={handleDoctorKeyDown}
                  onBlur={() => setTimeout(() => setShowDoctorDropdown(false), 180)}
                  placeholder="Dr. Name"
                />
                {showDoctorDropdown && doctorSuggestions.length > 0 && (
                  <div className="autocomplete-dropdown">
                    {doctorSuggestions.map((d, dIdx) => (
                      <div
                        key={d.name}
                        className={`autocomplete-item ${activeDoctorIdx === dIdx ? 'active' : ''}`}
                        onMouseDown={() => selectDoctor(d)}
                      >
                        <strong>{d.name}</strong>
                        <span className="autocomplete-meta">
                          {d.count} {d.count === 1 ? 'bill' : 'bills'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </label>
              <label className="span-2">
                Patient Address
                <input
                  value={form.patientAddress}
                  onChange={(e) => updateForm('patientAddress', e.target.value)}
                  placeholder="Street, City"
                />
              </label>
              <label>
                Bill Date
                <input
                  value={form.billDate}
                  placeholder="DD/MM/YYYY"
                  onChange={(e) => updateForm('billDate', e.target.value)}
                />
              </label>
            </div>

            <div
              className={`grid ${form.paymentStatus === 'Partial' ? 'grid-4 partial-grid' : 'grid-3'} payment-details-grid`}
              style={{ marginTop: '12px' }}
            >
              <label>
                Payment Mode
                <select
                  className="styled-select"
                  value={form.paymentMode || 'Cash'}
                  onChange={(e) => updateForm('paymentMode', e.target.value)}
                >
                  <option value="Cash">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="Card">Card</option>
                  <option value="Credit">Credit (Udhaar)</option>
                </select>
              </label>
              <label>
                Payment Status
                <select
                  className="styled-select"
                  value={form.paymentStatus || 'Paid'}
                  onChange={(e) => updateForm('paymentStatus', e.target.value)}
                >
                  <option value="Paid">Paid</option>
                  <option value="Pending">Pending</option>
                  <option value="Partial">Partial</option>
                </select>
              </label>
              {form.paymentStatus === 'Partial' && (
                <label>
                  Amount Paid Now (₹)
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.paidAmount || ''}
                    onChange={(e) => updateForm('paidAmount', e.target.value)}
                    placeholder="Paid amount"
                  />
                </label>
              )}
              <label>
                Print Paper Size
                <select
                  className="styled-select"
                  value={printFormat}
                  onChange={(e) => setPrintFormat(e.target.value)}
                >
                  <option value="a4">A4 Full Invoice</option>
                  <option value="thermal">80mm Thermal Receipt</option>
                </select>
              </label>
            </div>

            <div className="grid grid-1 prescription-wrap">
              <label>
                Dawa / Prescription
                <textarea
                  rows="2"
                  value={form.prescription}
                  placeholder="e.g. DOLO 650 - 1-0-1 FOR 3 DAYS"
                  onChange={(e) => uppercaseInputChange(e, (v) => updateForm('prescription', v))}
                ></textarea>
              </label>
            </div>
          </section>

          <section className="card">
            <div className="line-items-head">
              <div>
                <p className="eyebrow">Medicines</p>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                  <h2 style={{ margin: 0 }}>Dispensed Medicines</h2>
                  <span
                    style={{
                      fontSize: '11.5px',
                      fontWeight: 600,
                      padding: '3px 9px',
                      borderRadius: '999px',
                      background:
                        activeItems.length >= MAX_BILL_ITEMS
                          ? 'rgba(220,38,38,0.16)'
                          : activeItems.length >= MAX_BILL_ITEMS - 10
                            ? 'rgba(217,119,6,0.16)'
                            : 'rgba(99,102,241,0.14)',
                      color:
                        activeItems.length >= MAX_BILL_ITEMS
                          ? '#ef4444'
                          : activeItems.length >= MAX_BILL_ITEMS - 10
                            ? '#f59e0b'
                            : 'var(--muted)'
                    }}
                  >
                    {activeItems.length} / {MAX_BILL_ITEMS} Items •{' '}
                    {printFormat === 'thermal'
                      ? '80mm Auto-Length'
                      : `${Math.max(1, Math.ceil(activeItems.length / ITEMS_PER_PAGE))} A4 Page${
                          Math.ceil(activeItems.length / ITEMS_PER_PAGE) > 1 ? 's' : ''
                        } (${ITEMS_PER_PAGE}/page)`}
                  </span>
                </div>
              </div>
            </div>

            <div className="table-wrap billing-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Sno</th>
                    <th>Medicine Name</th>
                    <th>Packing</th>
                    <th>Batch No</th>
                    <th>Exp</th>
                    <th>Quantity</th>
                    <th>M.R.P.</th>
                    <th>Disc%</th>
                    <th>Amount</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody id="itemsBody">
                  {items.map((item, idx) => {
                    const expStatusClass = getExpiryClass(item.exp);
                    const remainingStock =
                      typeof item.stock === 'number' && !Number.isNaN(item.stock)
                        ? item.stock - (Number(item.quantity) || 0)
                        : null;

                    return (
                      <tr key={idx}>
                        <td className="center row-no" data-label="Item">
                          {idx + 1}
                        </td>
                        <td data-label="Product Name" style={{ position: 'relative' }}>
                          <input
                            id={`prod-${idx}`}
                            name="productName"
                            autoComplete="off"
                            value={item.productName}
                            onChange={(e) => uppercaseInputChange(e, (v) => handleMedicineSearch(idx, v))}
                            onKeyDown={(e) => handleInputKeyDown(e, 'productName', idx)}
                            onBlur={() => setTimeout(() => setSuggestions((p) => ({ ...p, [idx]: [] })), 180)}
                          />
                          {suggestions[idx] && suggestions[idx].length > 0 && (
                            <div className="autocomplete-dropdown">
                              {suggestions[idx].map((med, sIdx) => {
                                const medExpCls = getExpiryClass(med.exp);
                                return (
                                  <div
                                    key={med._id}
                                    className={`autocomplete-item ${
                                      (activeSuggestionIdx[idx] || 0) === sIdx ? 'active' : ''
                                    }`}
                                    onMouseDown={() => selectMedicine(idx, med)}
                                  >
                                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                                      <strong>
                                        {med.name}{' '}
                                        {med.fefoRecommended && <span className="fefo-pill">FEFO</span>}
                                        {med.scheduleType && med.scheduleType !== 'OTC' && (
                                          <span className="schedule-pill">Sch {med.scheduleType}</span>
                                        )}
                                      </strong>
                                      <span>₹{med.price}</span>
                                    </div>
                                    <div className="autocomplete-meta">
                                      Batch: {med.batchNo || 'NA'} • Stock: {med.stock ?? 0} •{' '}
                                      <span className={medExpCls}>Exp: {med.exp || '-'}</span>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                          {item.productName && item.scheduleType && item.scheduleType !== 'OTC' && (
                            <div style={{ marginTop: '3px' }}>
                              <span className="schedule-pill">Sch {item.scheduleType}</span>
                            </div>
                          )}
                        </td>
                        <td data-label="Packing">
                          <PackingInput
                            compact
                            id={`pack-${idx}`}
                            name="packing"
                            value={item.packing}
                            onChange={(v) => updateItem(idx, 'packing', v)}
                            onKeyDown={(e) => handleInputKeyDown(e, 'packing', idx)}
                          />
                        </td>
                        <td data-label="Batch No.">
                          <input
                            id={`batch-${idx}`}
                            name="batchNo"
                            value={item.batchNo}
                            onChange={(e) => uppercaseInputChange(e, (v) => updateItem(idx, 'batchNo', v))}
                            onKeyDown={(e) => handleInputKeyDown(e, 'batchNo', idx)}
                          />
                        </td>
                        <td data-label="Exp.">
                          <input
                            id={`exp-${idx}`}
                            name="exp"
                            placeholder="MM/YY"
                            value={item.exp}
                            onChange={(e) => handleExpChange(idx, e.target.value)}
                            onKeyDown={(e) => handleInputKeyDown(e, 'exp', idx)}
                          />
                          {item.productName && expStatusClass === 'expiry-expired' && (
                            <div className="inline-badge-danger">Expired!</div>
                          )}
                        </td>
                        <td data-label="Quantity" style={{ position: 'relative' }}>
                          <input
                            id={`qty-${idx}`}
                            name="quantity"
                            type="number"
                            min="0"
                            step="1"
                            value={item.quantity}
                            onChange={(e) => updateItem(idx, 'quantity', e.target.value)}
                            onKeyDown={(e) => handleInputKeyDown(e, 'quantity', idx)}
                            className={remainingStock !== null && remainingStock < 0 ? 'input-error' : ''}
                          />
                          {remainingStock !== null && (
                            <div
                              style={{
                                fontSize: '11px',
                                marginTop: '4px',
                                color: remainingStock <= 0 ? '#ef4444' : '#10b981',
                                fontWeight: 700,
                                textAlign: 'center'
                              }}
                            >
                              {remainingStock < 0
                                ? `Short by ${Math.abs(remainingStock)}`
                                : remainingStock === 0
                                  ? 'Stock: 0 left'
                                  : `Stock: ${remainingStock}`}
                            </div>
                          )}
                        </td>
                        <td data-label="M.R.P.">
                          <input
                            id={`mrp-${idx}`}
                            name="mrp"
                            type="number"
                            min="0"
                            step="0.01"
                            value={item.mrp}
                            onChange={(e) => updateItem(idx, 'mrp', e.target.value)}
                            onKeyDown={(e) => handleInputKeyDown(e, 'mrp', idx)}
                          />
                        </td>
                        <td data-label="Disc.%" style={{ position: 'relative' }}>
                          <input
                            id={`disc-${idx}`}
                            name="discount"
                            type="number"
                            min="0"
                            step="1"
                            value={item.discount}
                            onChange={(e) => updateItem(idx, 'discount', e.target.value)}
                            onKeyDown={(e) => handleInputKeyDown(e, 'discount', idx)}
                            style={{ paddingRight: '20px' }}
                          />
                          {item.discount && (
                            <span
                              style={{
                                position: 'absolute',
                                right: '12px',
                                top: '50%',
                                transform: 'translateY(-50%)',
                                color: '#64748b',
                                fontSize: '13px',
                                pointerEvents: 'none',
                                fontWeight: 600
                              }}
                            >
                              %
                            </span>
                          )}
                        </td>
                        <td data-label="Amount">
                          <input
                            name="amount"
                            type="number"
                            min="0"
                            step="0.01"
                            value={computeAmount(item) || item.amount}
                            onChange={(e) => updateItem(idx, 'amount', e.target.value)}
                          />
                        </td>
                        <td data-label="Action" className="billing-row-action">
                          <button className="btn btn-sm btn-danger" type="button" onClick={() => removeRow(idx)}>
                            Remove
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="billing-footer-bar">
              <div className="total-preview">
                <span>Computed Total</span>
                <strong id="computedTotal">₹ {summary.netTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
              </div>
              <div className="billing-footer-actions">
                {pdfUrl ? (
                  <>
                    <button className="btn btn-primary" onClick={() => setShowPdfPopup(true)}>
                      Show Document
                    </button>
                    <button className="btn btn-outline" onClick={() => handleReset(true)}>
                      New Bill
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      className="btn btn-outline"
                      type="button"
                      onClick={addRow}
                      disabled={items.length >= MAX_BILL_ITEMS}
                      title={items.length >= MAX_BILL_ITEMS ? `Max ${MAX_BILL_ITEMS} rows reached` : 'Add medicine row (F4)'}
                    >
                      + Add Row
                    </button>
                    <button className="btn btn-outline" type="button" onClick={() => handleReset(false)}>
                      Reset
                    </button>
                    <button
                      className="btn btn-primary"
                      id="generateBtn"
                      type="button"
                      onClick={requestGenerate}
                      disabled={generating}
                    >
                      {generating ? 'Generating...' : `Generate ${printFormat === 'thermal' ? 'Thermal' : 'A4'} PDF`}
                    </button>
                  </>
                )}
              </div>
            </div>
          </section>
        </div>

        {/* Live Mini Bill Preview Side Panel */}
        {showLivePreview && (
          <aside className="card live-preview-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', gap: '8px' }}>
              <span className="eyebrow">
                {printFormat === 'thermal' ? '80mm Thermal Preview' : 'A4 Bill Preview'}
              </span>
              <button className="btn btn-sm btn-muted" onClick={() => setShowLivePreview(false)}>
                ✕
              </button>
            </div>
            {printFormat === 'thermal' ? (
              <div className="live-bill-paper thermal">
                <div className="live-bill-header">
                  <strong>{form.storeName}</strong>
                  {form.storeAddress && <div>{form.storeAddress}</div>}
                  {form.storePhone && <div>Ph: {form.storePhone}</div>}
                  {form.gstin && <div>GSTIN: {form.gstin}</div>}
                  {form.drugLicense1 && <div>DL: {form.drugLicense1}</div>}
                </div>
                <div className="live-bill-meta">
                  <div>Bill: {form.billNo || 'NEW'} &nbsp; Date: {form.billDate}</div>
                  <div>
                    Patient: {form.patientName || 'Walk-in'}
                    {form.patientMobile ? ` (${form.patientMobile})` : ''}
                  </div>
                  {form.doctorName && <div>Dr: {form.doctorName}</div>}
                  <div>Pay: {form.paymentMode} ({form.paymentStatus})</div>
                </div>
                <table className="live-bill-table">
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th style={{ textAlign: 'center' }}>Qty</th>
                      <th style={{ textAlign: 'right' }}>MRP</th>
                      <th style={{ textAlign: 'right' }}>Amt</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeItems.length === 0 ? (
                      <tr>
                        <td colSpan="4" style={{ textAlign: 'center', padding: '14px', color: '#64748b' }}>
                          Add medicines to preview...
                        </td>
                      </tr>
                    ) : (
                      activeItems.map((it, i) => (
                        <tr key={i}>
                          <td>
                            <strong>{it.productName}</strong>
                            {(it.batchNo || it.exp) && (
                              <div style={{ fontSize: '9.5px', color: '#475569' }}>
                                {it.batchNo || ''} {it.exp ? `Exp:${it.exp}` : ''}
                              </div>
                            )}
                          </td>
                          <td style={{ textAlign: 'center' }}>{it.quantity || 1}</td>
                          <td style={{ textAlign: 'right' }}>{Number(it.mrp || 0).toFixed(2)}</td>
                          <td style={{ textAlign: 'right' }}>{Number(computeAmount(it) || it.amount || 0).toFixed(2)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
                <div className="live-bill-totals">
                  <div><span>Sub Total</span><span>Rs.{summary.grossTotal.toFixed(2)}</span></div>
                  {summary.discountTotal > 0 && (
                    <div><span>Discount</span><span>-Rs.{summary.discountTotal.toFixed(2)}</span></div>
                  )}
                  {summary.gstTotal > 0 && (
                    <div><span>Incl. GST</span><span>Rs.{summary.gstTotal.toFixed(2)}</span></div>
                  )}
                  <div className="grand"><span>GRAND TOTAL</span><span>Rs.{summary.netTotal.toFixed(2)}</span></div>
                </div>
                <div className="live-thermal-footer">
                  Thank you! Get well soon.
                </div>
              </div>
            ) : (
              <div className="live-bill-paper" style={{ borderTop: `4px solid ${form.invoiceThemeColor || '#60dde5'}` }}>
                <div className="live-bill-header">
                  <strong>{form.storeName}</strong>
                  <div>{form.storeAddress}</div>
                  <div>GSTIN: {form.gstin}</div>
                </div>
                <div className="live-bill-meta">
                  <div><strong>Bill:</strong> {form.billNo || 'NEW'}</div>
                  <div><strong>Date:</strong> {form.billDate}</div>
                  <div><strong>Patient:</strong> {form.patientName || 'Walk-in'}</div>
                  <div><strong>Mode:</strong> {form.paymentMode} ({form.paymentStatus})</div>
                </div>
                <table className="live-bill-table">
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th>Qty</th>
                      <th style={{ textAlign: 'right' }}>Amt</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeItems.length === 0 ? (
                      <tr>
                        <td colSpan="3" style={{ textAlign: 'center', padding: '14px', color: '#64748b' }}>
                          Add medicines to preview...
                        </td>
                      </tr>
                    ) : (
                      activeItems.map((it, i) => (
                        <tr key={i}>
                          <td>
                            {it.productName}
                            <div style={{ fontSize: '10px', color: '#64748b' }}>
                              {it.batchNo} {it.exp ? `• ${it.exp}` : ''}
                            </div>
                          </td>
                          <td>{it.quantity || 1}</td>
                          <td style={{ textAlign: 'right' }}>₹{Number(computeAmount(it) || it.amount || 0).toFixed(2)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
                <div className="live-bill-totals">
                  <div><span>Sub Total</span><span>₹{summary.grossTotal.toFixed(2)}</span></div>
                  {summary.discountTotal > 0 && (
                    <div><span>Discount</span><span>-₹{summary.discountTotal.toFixed(2)}</span></div>
                  )}
                  {summary.gstTotal > 0 && (
                    <div><span>Incl. GST</span><span>₹{summary.gstTotal.toFixed(2)}</span></div>
                  )}
                  <div className="grand"><span>GRAND TOTAL</span><span>₹{summary.netTotal.toFixed(2)}</span></div>
                </div>
              </div>
            )}
          </aside>
        )}
      </main>

      {showConfirmGenerate && (
        <div className="pdf-popup-overlay" onClick={() => setShowConfirmGenerate(false)}>
          <div className="pdf-popup-card" style={{ maxWidth: '420px', textAlign: 'left' }} onClick={(e) => e.stopPropagation()}>
            <button className="pdf-popup-close" onClick={() => setShowConfirmGenerate(false)}>
              ✕
            </button>
            <h3 className="pdf-popup-title" style={{ marginBottom: '6px' }}>Confirm Bill &amp; Generate PDF</h3>
            <p className="pdf-popup-desc" style={{ marginBottom: '12px' }}>
              Bill save hoga aur medicine stock deduct ho jayega. Continue karein?
            </p>
            <div style={{ background: 'rgba(148,163,184,0.12)', borderRadius: '10px', padding: '10px 12px', fontSize: '13px', display: 'grid', gap: '4px', marginBottom: '16px' }}>
              <div><strong>Bill No:</strong> {form.billNo}</div>
              <div><strong>Patient:</strong> {form.patientName || 'Walk-in'}</div>
              <div><strong>Items:</strong> {activeItems.length} medicine(s)</div>
              <div><strong>Payment:</strong> {form.paymentMode} ({form.paymentStatus})</div>
              <div><strong>Format:</strong> {printFormat === 'thermal' ? '80mm Thermal' : 'A4 Full Invoice'}</div>
              <div style={{ fontSize: '15px', marginTop: '4px' }}><strong>Grand Total: ₹ {summary.netTotal.toFixed(2)}</strong></div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button className="btn btn-muted" onClick={() => setShowConfirmGenerate(false)}>
                Cancel
              </button>
              <button className="btn btn-primary" onClick={handleGenerate} disabled={generating}>
                {generating ? 'Generating...' : 'Confirm & Generate PDF'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showPdfPopup && pdfUrl && (
        <div className="pdf-popup-overlay">
          <div className="pdf-popup-card">
            <button className="pdf-popup-close" onClick={() => setShowPdfPopup(false)}>
              ✕
            </button>
            <div className="pdf-icon-wrapper">
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                />
              </svg>
            </div>
            <h3 className="pdf-popup-title">PDF Generated Successfully!</h3>
            <p className="pdf-popup-desc">
              Invoice <strong>{lastBillSnapshot?.billNo}</strong> is ready to download, print, or share.
            </p>
            <div className="pdf-popup-actions">
              <button
                type="button"
                className="pdf-btn-download"
                onClick={() => {
                  const filename = `Medical-Bill-${lastBillSnapshot?.billNo || 'invoice'}.pdf`;
                  if (pdfBlob) {
                    triggerBlobDownload(pdfBlob, filename);
                    toast.success(`Downloading ${filename}`);
                  } else if (pdfUrl) {
                    const a = document.createElement('a');
                    a.href = pdfUrl;
                    a.download = filename;
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                  } else {
                    toast.error('PDF not ready yet. Please generate again.');
                  }
                }}
              >
                ↓ Download PDF
              </button>

              {lastBillSnapshot && (() => {
                const waPhone = normalizeIndianPhone(lastBillSnapshot.patientMobile);
                return (
                  <>
                    <button
                      type="button"
                      className="whatsapp-btn"
                      onClick={() => {
                        const filename = `Medical-Bill-${lastBillSnapshot.billNo || 'invoice'}.pdf`;
                        if (pdfBlob) triggerBlobDownload(pdfBlob, filename);
                        const { phone } = openWhatsAppBill(lastBillSnapshot);
                        if (phone) {
                          toast.success(`WhatsApp opened for +${phone} & PDF downloaded. Attach PDF in chat to send!`);
                        } else {
                          toast.warning('Valid mobile number not found. PDF downloaded — select contact in WhatsApp.');
                        }
                      }}
                    >
                      Send on WhatsApp{waPhone ? ` (+${waPhone})` : ''}
                    </button>
                    <div style={{ fontSize: '11.5px', color: '#94a3b8', textAlign: 'center', marginTop: '-6px' }}>
                      {waPhone
                        ? 'Chat direct open hogi + PDF auto-download hoga (chat mein attach karke bhej dein).'
                        : 'Valid 10-digit mobile number nahi mila — WhatsApp par contact choose karein.'}
                    </div>
                  </>
                );
              })()}

              {pdfBlob && typeof navigator !== 'undefined' && navigator.share && (
                <button
                  className="pdf-btn-new"
                  onClick={() =>
                    sharePdfFile(
                      pdfBlob,
                      `Medical-Bill-${lastBillSnapshot?.billNo || 'invoice'}.pdf`,
                      `Invoice ${lastBillSnapshot?.billNo || ''}`
                    )
                  }
                >
                  Share PDF File
                </button>
              )}

              <button
                className="pdf-btn-new"
                onClick={() => {
                  if (pdfUrl) {
                    const printWindow = window.open(pdfUrl, '_blank');
                    if (printWindow) {
                      printWindow.addEventListener('load', () => printWindow.print());
                    }
                  }
                }}
              >
                Print Invoice
              </button>
              <button className="pdf-btn-new" onClick={clearPdfPreview}>
                Create New Bill
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={showConfirmReset}
        title="Reset billing form?"
        message="All entered patient details and medicine rows for this draft bill will be cleared."
        confirmLabel="Reset Form"
        danger
        onCancel={() => setShowConfirmReset(false)}
        onConfirm={performReset}
      />
    </div>
  );
}

export default Dashboard;
