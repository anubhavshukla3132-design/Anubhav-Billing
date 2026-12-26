import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useToast } from '../components/Toast.jsx';
import CountUp from '../components/CountUp.jsx';
import { SkeletonTable, SkeletonCard } from '../components/Skeleton.jsx';
import EmptyState from '../components/EmptyState.jsx';
import ZReportModal from '../components/ZReportModal.jsx';
import ReportPreviewModal from '../components/ReportPreviewModal.jsx';
import ConfirmModal from '../components/ConfirmModal.jsx';
import PackingInput, { uppercaseInputChange } from '../components/PackingInput.jsx';
import {
  IconBarChart,
  IconFileText,
  IconReceipt,
  IconWallet,
  IconUsers,
  IconPill,
  IconPackage,
  IconSettings,
  IconPlus,
  IconSun,
  IconMoon,
  IconLogOut,
  IconPanelLeft,
  IconPanelLeftClose,
  IconAlertTriangle,
  IconClock,
  IconStethoscope,
  IconShield,
  IconTable,
  IconTrendingUp,
  IconDownload
} from '../components/Icons.jsx';
import ReturnItemsModal from '../components/ReturnItemsModal.jsx';
import PurchaseModal from '../components/PurchaseModal.jsx';
import KhataCollectModal from '../components/KhataCollectModal.jsx';
import { useDarkMode } from '../hooks/useDarkMode.js';
import { API_BASE } from '../config.js';
import {
  getExpiryClass,
  getExpiryLabel,
  downloadAuthenticatedFile,
  parseCsvToMedicines,
  openWhatsAppBill,
  openWhatsAppReminder
} from '../utils/billing.js';

function useDebouncedValue(value, delay = 250) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

const THEME_COLORS = [
  { label: 'Classic Teal', hex: '#60dde5' },
  { label: 'Royal Blue', hex: '#2563eb' },
  { label: 'Emerald Care', hex: '#10b981' },
  { label: 'Indigo Pro', hex: '#6366f1' },
  { label: 'Slate Dark', hex: '#1e293b' }
];

function Records() {
  const navigate = useNavigate();
  const toast = useToast();
  const { dark, toggle: toggleDark } = useDarkMode();
  const [activeTab, setActiveTab] = useState('analytics');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem('medbill-sidebar-collapsed') === 'true';
    } catch (_e) {
      return false;
    }
  });
  const [currentUser, setCurrentUser] = useState({ role: 'owner', name: 'Administrator', username: 'admin' });
  const isOwner = (currentUser?.role || 'owner') === 'owner';

  const [zReportOpen, setZReportOpen] = useState(false);
  const [reportPreview, setReportPreview] = useState(null);
  const [returnBillTarget, setReturnBillTarget] = useState(null);
  const [collectBillTarget, setCollectBillTarget] = useState(null);
  const [purchaseModalOpen, setPurchaseModalOpen] = useState(false);
  const [installPromptEvent, setInstallPromptEvent] = useState(null);
  const [confirmState, setConfirmState] = useState({
    open: false,
    title: '',
    message: '',
    confirmLabel: 'Confirm',
    danger: false,
    onConfirm: null
  });

  const askConfirm = ({ title, message, confirmLabel = 'Confirm', danger = false, onConfirm }) => {
    setConfirmState({ open: true, title, message, confirmLabel, danger, onConfirm });
  };

  const closeConfirm = () => setConfirmState((prev) => ({ ...prev, open: false, onConfirm: null }));

  useEffect(() => {
    const onBeforeInstall = (e) => {
      e.preventDefault();
      setInstallPromptEvent(e);
    };
    const onInstalled = () => setInstallPromptEvent(null);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const handleInstallApp = async () => {
    if (!installPromptEvent) return;
    try {
      installPromptEvent.prompt();
      const choice = await installPromptEvent.userChoice;
      if (choice?.outcome === 'accepted') toast.success('App installed!');
    } catch (_e) {
    } finally {
      setInstallPromptEvent(null);
    }
  };

  const [storeMeta, setStoreMeta] = useState(() => {
    try {
      const saved = sessionStorage.getItem('medbill_store_meta');
      if (saved) return JSON.parse(saved);
    } catch (_e) {}
    return {
      appBrandName: 'MedBill Pro',
      storeName: 'KRISHNA MEDICAL STORE',
      storeLogo: '',
      planName: 'PRO COMMERCIAL',
      upiId: ''
    };
  });

  useEffect(() => {
    async function initUser() {
      try {
        const [meRes, setRes] = await Promise.all([
          fetch(`${API_BASE}/auth/me`, { credentials: 'include' }),
          fetch(`${API_BASE}/api/settings`, { credentials: 'include' })
        ]);
        if (meRes.status === 401) {
          sessionStorage.removeItem('medbill_analytics_owner');
          sessionStorage.removeItem('medbill_analytics_staff');
          sessionStorage.removeItem('medbill_store_meta');
          navigate('/login', { replace: true });
          return;
        }
        if (meRes.ok) {
          const data = await meRes.json();
          if (data.user) setCurrentUser(data.user);
        }
        if (setRes.ok) {
          const s = await setRes.json();
          setStoreMeta(s);
          setSettingsForm(s);
          try {
            const { storeLogo, ...lite } = s;
            sessionStorage.setItem('medbill_store_meta', JSON.stringify(lite));
          } catch (_e) {}
        }
      } catch (_e) {}
    }
    initUser();
  }, [navigate]);

  const toggleSidebarCollapse = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('medbill-sidebar-collapsed', String(next));
      } catch (_e) {}
      return next;
    });
  };

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setSidebarOpen(false);
        setPdfConfirmTarget(null);
        setEditingMed(null);
        setImportModalOpen(false);
        closeConfirm();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // --- Invoices & Khata State ---
  const [pdfConfirmTarget, setPdfConfirmTarget] = useState(null);
  const [bills, setBills] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 250);
  const [billStatusFilter, setBillStatusFilter] = useState('');
  const [billFromDate, setBillFromDate] = useState('');
  const [billToDate, setBillToDate] = useState('');
  const [billPage, setBillPage] = useState(1);
  const [billTotalPages, setBillTotalPages] = useState(1);
  const [billTotal, setBillTotal] = useState(0);

  const fetchBills = async (forceKhata = false) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        search: debouncedSearch,
        page: String(billPage),
        limit: '10'
      });
      if (forceKhata || activeTab === 'khata') {
        params.set('khataOnly', 'true');
      } else if (billStatusFilter) {
        params.set('paymentStatus', billStatusFilter);
      }
      if (billFromDate) params.set('from', billFromDate);
      if (billToDate) params.set('to', billToDate);

      const res = await fetch(`${API_BASE}/api/bills?${params.toString()}`, { credentials: 'include' });
      if (res.status === 401) {
        navigate('/login', { replace: true });
        return;
      }
      if (res.ok) {
        const data = await res.json();
        setBills(data.data || []);
        setBillTotal(data.total || 0);
        setBillTotalPages(data.totalPages || 1);
      }
    } catch (e) {
      console.error('Failed to fetch bills', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'invoices' || activeTab === 'khata') {
      fetchBills(activeTab === 'khata');
    }
  }, [debouncedSearch, billStatusFilter, billFromDate, billToDate, activeTab, billPage]);

  const handleDownloadSavedPdf = async (billId, billNo, format = 'a4') => {
    try {
      toast.info(`Preparing ${format === 'thermal' ? '80mm Thermal' : 'A4'} PDF...`);
      await downloadAuthenticatedFile(
        `/api/bills/${billId}/pdf?format=${format}`,
        `Medical-Bill-${billNo || billId}${format === 'thermal' ? '-80mm' : ''}.pdf`
      );
    } catch (e) {
      if (e.status === 401) navigate('/login', { replace: true });
      else toast.error(e.message || 'Failed to download PDF');
    }
  };

  const handleDelete = (id, billNo) => {
    askConfirm({
      title: `Delete bill ${billNo}?`,
      message: 'Medicine stock from this bill will be restored automatically. This action cannot be undone.',
      confirmLabel: 'Delete Bill',
      danger: true,
      onConfirm: async () => {
        closeConfirm();
        try {
          const res = await fetch(`${API_BASE}/api/bills/${id}`, { method: 'DELETE', credentials: 'include' });
          if (res.ok) {
            toast.success(`Bill ${billNo} deleted & stock restored`);
            fetchBills();
          } else {
            const err = await res.json().catch(() => ({}));
            toast.error(err.error || 'Failed to delete bill.');
          }
        } catch (_e) {
          toast.error('Error deleting bill.');
        }
      }
    });
  };

  const loadBillIntoEditor = async (id, duplicate = false) => {
    try {
      const res = await fetch(`${API_BASE}/api/bills/${id}`, { credentials: 'include' });
      if (!res.ok) throw new Error('Failed to load bill details');
      const bill = await res.json();

      const ist = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
      const todayIST = `${String(ist.getUTCDate()).padStart(2, '0')}/${String(ist.getUTCMonth() + 1).padStart(2, '0')}/${ist.getUTCFullYear()}`;
      const store = bill.storeSnapshot || {};

      const form = {
        storeName: store.storeName || storeMeta.storeName || 'KRISHNA MEDICAL STORE',
        storeTagline: store.storeTagline || storeMeta.storeTagline || '',
        storeAddress: store.storeAddress || storeMeta.storeAddress || '',
        storePhone: store.storePhone || storeMeta.storePhone || '',
        storeEmail: store.storeEmail || storeMeta.storeEmail || '',
        gstin: store.gstin || storeMeta.gstin || '',
        drugLicense1: store.drugLicense1 || storeMeta.drugLicense1 || '',
        drugLicense2: store.drugLicense2 || storeMeta.drugLicense2 || '',
        signatoryName: store.signatoryName || storeMeta.signatoryName || '',
        jurisdictionCity: store.jurisdictionCity || storeMeta.jurisdictionCity || 'Lucknow',
        termsLine1: store.termsLine1 || storeMeta.termsLine1 || '',
        termsLine2: store.termsLine2 || storeMeta.termsLine2 || '',
        invoiceThemeColor: store.invoiceThemeColor || storeMeta.invoiceThemeColor || '#60dde5',
        billNo: duplicate ? '' : bill.invoiceNumber || '',
        billDate: duplicate ? todayIST : bill.billDate || todayIST,
        patientName: bill.patient?.name || bill.patientSnapshot?.name || '',
        patientAddress: bill.patient?.address || bill.patientSnapshot?.address || '',
        patientMobile: bill.patient?.phone || bill.patientSnapshot?.phone || '',
        doctorName: bill.doctorName || '',
        prescription: String(bill.prescription || '').toUpperCase(),
        footerNote: bill.footerNote || '',
        paymentMode: duplicate ? 'Cash' : bill.paymentMode || 'Cash',
        paymentStatus: duplicate ? 'Paid' : bill.paymentStatus || 'Paid',
        paidAmount: duplicate ? '' : bill.paidAmount || ''
      };

      const blankItem = () => ({
        medicineId: '', productName: '', packing: '', batchNo: '', exp: '',
        hsn: '', scheduleType: 'OTC', gstRate: '', quantity: '', mrp: '', discount: '', amount: '', manual: false, stock: null
      });

      const items = (bill.items || [])
        .filter((item) => item.name && item.name.trim().toLowerCase() !== 'item')
        .map((item) => ({
          medicineId: item.medicineId || '',
          productName: String(item.name || '').toUpperCase(),
          packing: String(item.packing || '').toUpperCase(),
          batchNo: String(item.batchNo || '').toUpperCase(),
          exp: item.exp || '',
          hsn: item.hsn || '',
          scheduleType: item.scheduleType || 'OTC',
          gstRate: item.gstRate ?? '',
          quantity: item.quantity || '',
          mrp: item.mrp || item.price || '',
          discount: item.discount || '',
          amount: item.total || '',
          manual: false,
          stock: null
        }));

      while (items.length < 5) items.push(blankItem());

      sessionStorage.setItem('invoice_form', JSON.stringify(form));
      sessionStorage.setItem('invoice_items', JSON.stringify(items));
      if (duplicate) toast.info('Bill duplicated! Opening billing editor...');
      navigate('/billing');
    } catch (_e) {
      toast.error(duplicate ? 'Error duplicating bill.' : 'Error loading bill for edit.');
    }
  };

  // --- Medicines State ---
  const [medicines, setMedicines] = useState([]);
  const [medLoading, setMedLoading] = useState(false);
  const [medSearch, setMedSearch] = useState('');
  const debouncedMedSearch = useDebouncedValue(medSearch, 250);
  const [medFilter, setMedFilter] = useState('all');
  const [editingMed, setEditingMed] = useState(null);
  const [medTotal, setMedTotal] = useState(0);
  const [medPage, setMedPage] = useState(1);
  const [medTotalPages, setMedTotalPages] = useState(1);
  const [medLowThreshold, setMedLowThreshold] = useState(20);
  const [medSummary, setMedSummary] = useState(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importRows, setImportRows] = useState([]);
  const [importing, setImporting] = useState(false);

  const fetchMedicines = async () => {
    setMedLoading(true);
    try {
      const params = new URLSearchParams({
        search: debouncedMedSearch,
        filter: medFilter,
        page: String(medPage),
        limit: '10'
      });
      const res = await fetch(`${API_BASE}/api/medicines?${params.toString()}`, { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        setMedicines(data.data || []);
        setMedTotal(data.total || 0);
        setMedTotalPages(data.totalPages || 1);
        if (data.lowStockThreshold) setMedLowThreshold(data.lowStockThreshold);
        if (data.summary) setMedSummary(data.summary);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setMedLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'medicines') fetchMedicines();
  }, [debouncedMedSearch, medFilter, activeTab, medPage]);

  const handleMedDelete = (id, name) => {
    askConfirm({
      title: `Delete medicine "${name}"?`,
      message: 'This batch will be permanently removed from your inventory.',
      confirmLabel: 'Delete Medicine',
      danger: true,
      onConfirm: async () => {
        closeConfirm();
        try {
          const res = await fetch(`${API_BASE}/api/medicines/${id}`, { method: 'DELETE', credentials: 'include' });
          if (res.ok) {
            toast.success(`Medicine "${name}" deleted`);
            fetchMedicines();
          } else {
            const err = await res.json().catch(() => ({}));
            toast.error(err.error || 'Failed to delete medicine.');
          }
        } catch (e) {
          console.error(e);
        }
      }
    });
  };

  const handleMedSave = async (e) => {
    e.preventDefault();
    try {
      const res = await fetch(
        editingMed._id ? `${API_BASE}/api/medicines/${editingMed._id}` : `${API_BASE}/api/medicines`,
        {
          method: editingMed._id ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify(editingMed)
        }
      );
      if (res.ok) {
        toast.success(editingMed._id ? 'Medicine updated!' : 'Medicine added!');
        setEditingMed(null);
        fetchMedicines();
      } else {
        const err = await res.json().catch(() => ({}));
        toast.error(err.error || 'Failed to save medicine.');
      }
    } catch (_err) {
      toast.error('Error saving medicine.');
    }
  };

  const handleCsvFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const parsed = parseCsvToMedicines(text);
    setImportRows(parsed);
    if (!parsed.length) toast.warning('No valid rows found in CSV.');
  };

  const handleDownloadSampleCsv = () => {
    const sample =
      'name,batchNo,packing,exp,barcode,purchasePrice,price,stock,hsn,scheduleType,gstRate\nDolo 650mg,DL-9921,15 T,10/27,890123456,22.00,32.50,120,3004,OTC,12\nAzithral 500mg,AZ-1102,5 T,08/27,890123457,85.00,120.00,50,3004,H1,12\n';
    const blob = new Blob([sample], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sample-medicines-import.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const handleBulkImportSubmit = async () => {
    if (!importRows.length) return;
    setImporting(true);
    try {
      const res = await fetch(`${API_BASE}/api/medicines/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ medicines: importRows })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Import failed');
      toast.success(data.message);
      setImportModalOpen(false);
      setImportRows([]);
      fetchMedicines();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setImporting(false);
    }
  };

  // --- Purchases (Stock-In) State ---
  const [purchases, setPurchases] = useState([]);
  const [purLoading, setPurLoading] = useState(false);
  const [purSearch, setPurSearch] = useState('');
  const debouncedPurSearch = useDebouncedValue(purSearch, 250);

  const fetchPurchases = async () => {
    setPurLoading(true);
    try {
      const res = await fetch(
        `${API_BASE}/api/purchases?search=${encodeURIComponent(debouncedPurSearch)}`,
        { credentials: 'include' }
      );
      if (res.ok) {
        const data = await res.json();
        setPurchases(data.data || []);
      }
    } catch (_e) {
    } finally {
      setPurLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'purchases') fetchPurchases();
  }, [activeTab, debouncedPurSearch]);

  const handleDeletePurchase = (id, inv) => {
    askConfirm({
      title: `Delete purchase ${inv}?`,
      message: 'Stock quantity added from this supplier bill will be reverted.',
      confirmLabel: 'Delete Purchase',
      danger: true,
      onConfirm: async () => {
        closeConfirm();
        try {
          const res = await fetch(`${API_BASE}/api/purchases/${id}`, { method: 'DELETE', credentials: 'include' });
          if (res.ok) {
            toast.success('Purchase deleted & stock adjusted');
            fetchPurchases();
          } else {
            const err = await res.json().catch(() => ({}));
            toast.error(err.error || 'Failed to delete purchase');
          }
        } catch (_e) {
          toast.error('Error deleting purchase');
        }
      }
    });
  };

  // --- Analytics State (stale-while-revalidate for 0ms dashboard switches) ---
  const [analytics, setAnalytics] = useState(() => {
    try {
      const saved =
        sessionStorage.getItem('medbill_analytics_owner') ||
        sessionStorage.getItem('medbill_analytics_staff');
      return saved ? JSON.parse(saved) : null;
    } catch (_e) {
      return null;
    }
  });
  const [anLoading, setAnLoading] = useState(false);

  const fetchAnalytics = async () => {
    if (!analytics) setAnLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/analytics`, { credentials: 'include' });
      if (res.status === 401) {
        sessionStorage.removeItem('medbill_analytics_owner');
        sessionStorage.removeItem('medbill_analytics_staff');
        navigate('/login', { replace: true });
        return;
      }
      if (res.ok) {
        const data = await res.json();
        setAnalytics(data);
        try {
          const key = data.role === 'owner' ? 'medbill_analytics_owner' : 'medbill_analytics_staff';
          sessionStorage.setItem(key, JSON.stringify(data));
        } catch (_e) {}
      }
    } catch (e) {
      console.error(e);
    } finally {
      setAnLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'analytics') fetchAnalytics();
  }, [activeTab]);

  // --- Patient History State ---
  const [patients, setPatients] = useState([]);
  const [patLoading, setPatLoading] = useState(false);
  const [patSearch, setPatSearch] = useState('');
  const debouncedPatSearch = useDebouncedValue(patSearch, 250);
  const [patPage, setPatPage] = useState(1);
  const [patTotalPages, setPatTotalPages] = useState(1);
  const [selectedPatient, setSelectedPatient] = useState(null);
  const [patientHistory, setPatientHistory] = useState(null);

  const fetchPatients = async () => {
    setPatLoading(true);
    try {
      const params = new URLSearchParams({
        search: debouncedPatSearch,
        page: String(patPage),
        limit: '15'
      });
      const res = await fetch(`${API_BASE}/api/patients?${params.toString()}`, { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        setPatients(data.data || []);
        setPatTotalPages(data.totalPages || 1);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setPatLoading(false);
    }
  };

  const loadPatientHistory = async (id) => {
    try {
      const res = await fetch(`${API_BASE}/api/patients/${id}/history`, { credentials: 'include' });
      if (res.ok) setPatientHistory(await res.json());
    } catch (e) {
      console.error(e);
    }
  };

  const handlePatDelete = (id, name) => {
    askConfirm({
      title: `Delete customer "${name}"?`,
      message: 'The customer profile will be removed. Past invoices stay preserved.',
      confirmLabel: 'Delete Customer',
      danger: true,
      onConfirm: async () => {
        closeConfirm();
        try {
          const res = await fetch(`${API_BASE}/api/patients/${id}`, { method: 'DELETE', credentials: 'include' });
          if (res.ok) {
            if (selectedPatient && selectedPatient._id === id) {
              setSelectedPatient(null);
              setPatientHistory(null);
            }
            toast.success(`Patient "${name}" deleted`);
            fetchPatients();
          } else {
            const err = await res.json().catch(() => ({}));
            toast.error(err.error || 'Failed to delete patient.');
          }
        } catch (_e) {
          toast.error('Error deleting patient.');
        }
      }
    });
  };

  useEffect(() => {
    if (activeTab === 'patients' && !selectedPatient) fetchPatients();
  }, [debouncedPatSearch, patPage, activeTab, selectedPatient]);

  // --- Settings, White-Label Logo, Staff & Backup ---
  const [settingsForm, setSettingsForm] = useState(null);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [staffList, setStaffList] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [newStaff, setNewStaff] = useState({ username: '', name: '', password: '', role: 'staff' });
  const [restoring, setRestoring] = useState(false);

  const fetchOwnerAdminData = async () => {
    if (!isOwner) return;
    try {
      const [uRes, aRes] = await Promise.all([
        fetch(`${API_BASE}/api/users`, { credentials: 'include' }),
        fetch(`${API_BASE}/api/users/audit-logs?limit=40`, { credentials: 'include' })
      ]);
      if (uRes.ok) setStaffList(await uRes.json());
      if (aRes.ok) setAuditLogs(await aRes.json());
    } catch (_e) {}
  };

  useEffect(() => {
    if (activeTab === 'settings') {
      if (!settingsForm) {
        fetch(`${API_BASE}/api/settings`, { credentials: 'include' })
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => d && setSettingsForm(d))
          .catch(() => {});
      }
      if (isOwner) fetchOwnerAdminData();
    }
  }, [activeTab, isOwner]);

  const handleLogoUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 480 * 1024) {
      toast.warning('Please pick a logo image smaller than 480 KB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setSettingsForm((prev) => ({ ...prev, storeLogo: String(reader.result || '') }));
    };
    reader.readAsDataURL(file);
  };

  const handleBackupRestoreUpload = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    askConfirm({
      title: 'Restore backup JSON?',
      message: `Merge records from "${file.name}" into your store? Existing matching records will stay intact.`,
      confirmLabel: 'Restore Data',
      onConfirm: async () => {
        closeConfirm();
        setRestoring(true);
        try {
          const text = await file.text();
          const parsed = JSON.parse(text);
          const res = await fetch(`${API_BASE}/api/settings/restore`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify(parsed)
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Restore failed');
          toast.success(
            `Restored ${data.restoredCounts.bills} bills, ${data.restoredCounts.medicines} medicines!`
          );
          fetchOwnerAdminData();
        } catch (err) {
          toast.error(err.message);
        } finally {
          setRestoring(false);
        }
      }
    });
  };

  const handleSettingsSave = async (e) => {
    e.preventDefault();
    setSettingsSaving(true);
    try {
      const res = await fetch(`${API_BASE}/api/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(settingsForm)
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to save settings');
      }
      const updated = await res.json();
      setSettingsForm(updated);
      setStoreMeta(updated);
      if (Number(updated?.lowStockThreshold) > 0) setMedLowThreshold(Number(updated.lowStockThreshold));
      sessionStorage.removeItem('medbill_analytics_owner');
      sessionStorage.removeItem('medbill_analytics_staff');
      toast.success('White-label branding & store settings saved!');
      fetchOwnerAdminData();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSettingsSaving(false);
    }
  };

  const handleCreateStaff = async (e) => {
    e.preventDefault();
    try {
      const res = await fetch(`${API_BASE}/api/users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(newStaff)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create staff');
      toast.success(`Staff account "${data.username}" created!`);
      setNewStaff({ username: '', name: '', password: '', role: 'staff' });
      fetchOwnerAdminData();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleToggleStaff = async (u) => {
    try {
      const res = await fetch(`${API_BASE}/api/users/${u._id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ active: !u.active })
      });
      if (res.ok) {
        toast.info(`${u.username} ${u.active ? 'disabled' : 'activated'}`);
        fetchOwnerAdminData();
      }
    } catch (_e) {}
  };

  const handleDeleteStaff = (u) => {
    askConfirm({
      title: `Remove staff user "${u.username}"?`,
      message: 'This user will no longer be able to sign in to MedBill Pro.',
      confirmLabel: 'Remove User',
      danger: true,
      onConfirm: async () => {
        closeConfirm();
        try {
          const res = await fetch(`${API_BASE}/api/users/${u._id}`, { method: 'DELETE', credentials: 'include' });
          if (res.ok) {
            toast.success(`Removed "${u.username}"`);
            fetchOwnerAdminData();
          }
        } catch (_e) {}
      }
    });
  };

  const handleLogout = async () => {
    try {
      await fetch(`${API_BASE}/auth/logout`, { method: 'POST', credentials: 'include' });
    } catch (_e) {}
    sessionStorage.removeItem('medbill_analytics_owner');
    sessionStorage.removeItem('medbill_analytics_staff');
    sessionStorage.removeItem('medbill_store_meta');
    navigate('/login', { replace: true });
  };

  const startNewBill = () => {
    sessionStorage.removeItem('invoice_form');
    sessionStorage.removeItem('invoice_items');
    navigate('/billing');
  };

  const selectTab = (tab) => {
    setActiveTab(tab);
    setSelectedPatient(null);
    setSidebarOpen(false);
    if (tab === 'invoices' || tab === 'khata') setBillPage(1);
  };

  const maxDailySales = (analytics?.dailySales || []).reduce((max, d) => Math.max(max, Number(d.total) || 0), 0);

  const pageTitles = {
    analytics: ['Dashboard', "Today's sales, profit, and stock alerts"],
    invoices: ['Bills & Returns', 'View past bills, reprint PDF, or return medicines'],
    khata: ['Due Payments (Khata)', 'See unpaid bills, collect money, and send reminders'],
    medicines: ['Medicines & Stock', 'Manage stock quantity, batch, expiry dates, and H1 drugs'],
    purchases: ['Purchase / Add Stock', 'Enter supplier bills to add stock and purchase price'],
    patients: ['Customers / Patients', 'See customer bill history and pending dues'],
    settings: ['Store Settings & Staff', 'Store info, bill design, staff accounts, and backups']
  };

  const [headerTitle, headerSub] = pageTitles[activeTab] || pageTitles.analytics;

  return (
    <div className={`saas-shell ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
      <div className={`sidebar-backdrop ${sidebarOpen ? 'open' : ''}`} onClick={() => setSidebarOpen(false)} />

      {/* Left Sidebar (Collapsible on Desktop, Drawer on Mobile) */}
      <aside className={`saas-sidebar ${sidebarOpen ? 'open' : ''} ${sidebarCollapsed ? 'collapsed' : ''}`}>
        <div className="sidebar-brand">
          <img
            src={storeMeta.storeLogo || '/icons/icon-192.png'}
            alt="Store Logo"
            className="sidebar-logo"
          />
          <div className="sidebar-brand-text">
            <div className="sidebar-brand-title">{storeMeta.appBrandName || 'MedBill Pro'}</div>
            <div className="sidebar-brand-meta">{storeMeta.storeName || 'Pharmacy POS'}</div>
          </div>
          <button
            type="button"
            className="icon-btn sidebar-collapse-btn"
            onClick={() => {
              if (window.innerWidth <= 980) setSidebarOpen(false);
              else toggleSidebarCollapse();
            }}
            title="Hide sidebar"
            aria-label="Hide sidebar"
          >
            <IconPanelLeftClose size={16} />
          </button>
        </div>

        <nav className="sidebar-nav">
          <div className="sidebar-section-label">Summary</div>
          <button className={`sidebar-nav-item ${activeTab === 'analytics' ? 'active' : ''}`} onClick={() => selectTab('analytics')}>
            <IconBarChart size={16} />
            <span>Dashboard</span>
          </button>
          <button className="sidebar-nav-item" onClick={() => { setZReportOpen(true); setSidebarOpen(false); }}>
            <IconFileText size={16} />
            <span>Daily Closing Report</span>
          </button>

          <div className="sidebar-section-label">Billing</div>
          <button className={`sidebar-nav-item ${activeTab === 'invoices' ? 'active' : ''}`} onClick={() => selectTab('invoices')}>
            <IconReceipt size={16} />
            <span>Bills &amp; Returns</span>
          </button>
          <button className={`sidebar-nav-item ${activeTab === 'khata' ? 'active' : ''}`} onClick={() => selectTab('khata')}>
            <IconWallet size={16} />
            <span>Due Payments (Khata)</span>
          </button>
          <button className={`sidebar-nav-item ${activeTab === 'patients' ? 'active' : ''}`} onClick={() => selectTab('patients')}>
            <IconUsers size={16} />
            <span>Customers</span>
          </button>

          <div className="sidebar-section-label">Stock</div>
          <button className={`sidebar-nav-item ${activeTab === 'medicines' ? 'active' : ''}`} onClick={() => selectTab('medicines')}>
            <IconPill size={16} />
            <span>Medicines &amp; Stock</span>
          </button>
          <button className={`sidebar-nav-item ${activeTab === 'purchases' ? 'active' : ''}`} onClick={() => selectTab('purchases')}>
            <IconPackage size={16} />
            <span>Purchase / Add Stock</span>
          </button>

          <div className="sidebar-section-label">Settings</div>
          <button className={`sidebar-nav-item ${activeTab === 'settings' ? 'active' : ''}`} onClick={() => selectTab('settings')}>
            <IconSettings size={16} />
            <span>Store Settings &amp; Staff</span>
          </button>
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-user-card">
            <div className="sidebar-avatar">
              {(currentUser.name || currentUser.username || 'A').charAt(0).toUpperCase()}
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="sidebar-user-name">
                {currentUser.name || currentUser.username}
              </div>
              <div className="sidebar-user-role">
                {isOwner ? 'Owner' : 'Staff'}
              </div>
            </div>
          </div>
          {installPromptEvent && (
            <button type="button" className="sidebar-install-btn" onClick={handleInstallApp}>
              <IconDownload size={14} />
              <span>Install App</span>
            </button>
          )}
          <button type="button" className="sidebar-signout-btn" onClick={handleLogout}>
            <IconLogOut size={15} />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="saas-main">
        <header className="saas-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
            <button
              type="button"
              className={`icon-btn topbar-panel-btn ${sidebarCollapsed ? 'show-desktop' : ''}`}
              onClick={() => {
                if (window.innerWidth <= 980) setSidebarOpen(true);
                else toggleSidebarCollapse();
              }}
              title={sidebarCollapsed ? 'Show sidebar' : 'Menu'}
              aria-label={sidebarCollapsed ? 'Show sidebar' : 'Menu'}
            >
              <IconPanelLeft size={16} />
            </button>
            <div style={{ minWidth: 0 }}>
              <h1 className="saas-topbar-title">{headerTitle}</h1>
              <div className="saas-topbar-sub">
                {storeMeta.storeName}<span className="hide-mobile"> · {headerSub}</span>
              </div>
            </div>
          </div>

          <div className="topbar-actions">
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
        </header>

        <main className="container workspace-container">
          <section className="card workspace-card">
            <div className="section-head" style={{ marginBottom: '16px' }}>
              <div className="action-bar-group">
                {activeTab === 'analytics' && (
                  <>
                    <button className="btn btn-sm btn-outline report-quick-btn" onClick={() => setZReportOpen(true)}>
                      <IconFileText size={16} />
                      <span className="hide-mobile">Daily Closing Report</span>
                      <span className="show-mobile-only">Closing</span>
                    </button>
                    <button
                      className="btn btn-sm btn-outline report-quick-btn"
                      onClick={() => setReportPreview({ type: 'schedule-h1', from: '', to: '' })}
                    >
                      <IconShield size={16} />
                      <span className="hide-mobile">H1 Medicine Register</span>
                      <span className="show-mobile-only">H1 Register</span>
                    </button>
                    {isOwner && (
                      <button
                        className="btn btn-sm btn-outline report-quick-btn"
                        onClick={() => setReportPreview({ type: 'gstr1', from: '', to: '' })}
                      >
                        <IconTable size={16} />
                        <span className="hide-mobile">GST Report (For CA)</span>
                        <span className="show-mobile-only">GST Report</span>
                      </button>
                    )}
                  </>
                )}

                {activeTab === 'invoices' && (
                  <>
                    <button
                      className="btn btn-sm btn-outline report-quick-btn"
                      onClick={() =>
                        downloadAuthenticatedFile('/api/export/bills', 'MedBill_Pro_Invoices.csv').catch(
                          (e) => toast.error(e.message)
                        )
                      }
                    >
                      <IconDownload size={16} />
                      <span className="hide-mobile">Download Bills CSV</span>
                      <span className="show-mobile-only">Bills CSV</span>
                    </button>
                    <button
                      className="btn btn-sm btn-outline report-quick-btn"
                      onClick={() => setReportPreview({ type: 'schedule-h1', from: billFromDate, to: billToDate })}
                    >
                      <IconShield size={16} />
                      <span className="hide-mobile">H1 Medicine Register</span>
                      <span className="show-mobile-only">H1 Register</span>
                    </button>
                    {isOwner && (
                      <button
                        className="btn btn-sm btn-outline report-quick-btn"
                        onClick={() => setReportPreview({ type: 'gstr1', from: billFromDate, to: billToDate })}
                      >
                        <IconTable size={16} />
                        <span className="hide-mobile">GST Report (For CA)</span>
                        <span className="show-mobile-only">GST Report</span>
                      </button>
                    )}
                  </>
                )}

                {activeTab === 'medicines' && (
                  <>
                    <button
                      className="btn btn-sm btn-muted"
                      onClick={() =>
                        downloadAuthenticatedFile('/api/export/medicines', 'MedBill_Pro_Inventory.csv').catch(
                          (e) => toast.error(e.message)
                        )
                      }
                    >
                      Download Stock CSV
                    </button>
                    {isOwner && (
                      <button className="btn btn-sm btn-muted" onClick={() => setImportModalOpen(true)}>
                        Import CSV
                      </button>
                    )}
                    <button
                      className="btn btn-sm btn-primary"
                      onClick={() =>
                        setEditingMed({
                          name: '', price: '', purchasePrice: '', stock: '', packing: '10 T',
                          batchNo: '', exp: '', barcode: '', hsn: '', scheduleType: 'OTC', gstRate: '0'
                        })
                      }
                    >
                      + Add Medicine
                    </button>
                  </>
                )}

                {activeTab === 'purchases' && (
                  <button className="btn btn-sm btn-primary" onClick={() => setPurchaseModalOpen(true)}>
                    + New Stock-In Entry
                  </button>
                )}

                {activeTab === 'patients' && selectedPatient && (
                  <button
                    className="btn btn-sm btn-muted"
                    onClick={() => { setSelectedPatient(null); setPatientHistory(null); }}
                  >
                    ← Back to Patients
                  </button>
                )}
              </div>

              {activeTab !== 'analytics' && activeTab !== 'settings' && !selectedPatient && (
                <div style={{ width: '100%', maxWidth: '380px' }}>
                  {activeTab === 'invoices' || activeTab === 'khata' ? (
                    <input
                      type="text"
                      placeholder="Search bill no, customer name, or mobile..."
                      value={search}
                      onChange={(e) => { setSearch(e.target.value); setBillPage(1); }}
                      className="search-input"
                    />
                  ) : activeTab === 'patients' ? (
                    <input
                      type="text"
                      placeholder="Search customer name or mobile..."
                      value={patSearch}
                      onChange={(e) => { setPatSearch(e.target.value); setPatPage(1); }}
                      className="search-input"
                    />
                  ) : activeTab === 'purchases' ? (
                    <input
                      type="text"
                      placeholder="Search supplier or bill no..."
                      value={purSearch}
                      onChange={(e) => setPurSearch(e.target.value)}
                      className="search-input"
                    />
                  ) : (
                    <input
                      type="text"
                      placeholder="Search medicine, batch, barcode, or HSN..."
                      value={medSearch}
                      onChange={(e) => { setMedSearch(e.target.value); setMedPage(1); }}
                      className="search-input"
                    />
                  )}
                </div>
              )}
            </div>

            {activeTab === 'invoices' && (
              <div className="date-range-bar">
                <label>
                  Status:
                  <select
                    className="styled-select compact"
                    value={billStatusFilter}
                    onChange={(e) => { setBillStatusFilter(e.target.value); setBillPage(1); }}
                  >
                    <option value="">All</option>
                    <option value="Paid">Paid</option>
                    <option value="Pending">Pending (Credit)</option>
                    <option value="Partial">Partial</option>
                  </select>
                </label>
                <label>
                  From:
                  <input type="date" value={billFromDate} onChange={(e) => { setBillFromDate(e.target.value); setBillPage(1); }} />
                </label>
                <label>
                  To:
                  <input type="date" value={billToDate} onChange={(e) => { setBillToDate(e.target.value); setBillPage(1); }} />
                </label>
                {(billStatusFilter || billFromDate || billToDate) && (
                  <button
                    className="btn btn-sm btn-muted"
                    onClick={() => { setBillStatusFilter(''); setBillFromDate(''); setBillToDate(''); setBillPage(1); }}
                  >
                    Clear Filters
                  </button>
                )}
              </div>
            )}

            {activeTab === 'medicines' && (
              <>
                {isOwner && medSummary && (
                  <div className="stock-summary-strip">
                    <div className="stock-summary-chip">
                      <span>Stock Cost Value</span>
                      <strong>₹{Number(medSummary.totalCostValue || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}</strong>
                    </div>
                    <div className="stock-summary-chip">
                      <span>Stock MRP Value</span>
                      <strong>₹{Number(medSummary.totalMrpValue || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}</strong>
                    </div>
                    <div className="stock-summary-chip">
                      <span>Potential Margin</span>
                      <strong>₹{Number(Math.max(0, (medSummary.totalMrpValue || 0) - (medSummary.totalCostValue || 0))).toLocaleString('en-IN', { maximumFractionDigits: 0 })}</strong>
                    </div>
                    {medSummary.missingCostCount > 0 && (
                      <button
                        type="button"
                        className="stock-summary-chip warn"
                        onClick={() => { setMedFilter('missing_cost'); setMedPage(1); }}
                      >
                        <span>Missing Cost Price</span>
                        <strong>{medSummary.missingCostCount} items →</strong>
                      </button>
                    )}
                  </div>
                )}
                <div className="filter-pills">
                  {[
                    { key: 'all', label: `All Stock (${medTotal})` },
                    { key: 'low_stock', label: `Low Stock (<${medLowThreshold})` },
                    { key: 'expiring', label: 'Expiring Soon' },
                    { key: 'expired', label: 'Expired' },
                    { key: 'schedule_h1', label: 'Restricted (H / H1 / X)' },
                    ...(isOwner
                      ? [
                          {
                            key: 'missing_cost',
                            label: `Missing Cost${medSummary?.missingCostCount ? ` (${medSummary.missingCostCount})` : ''}`
                          }
                        ]
                      : [])
                  ].map((f) => (
                    <button
                      key={f.key}
                      className={`btn btn-sm ${medFilter === f.key ? 'btn-primary' : 'btn-muted'}`}
                      onClick={() => { setMedFilter(f.key); setMedPage(1); }}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </>
            )}

            <div
              className="table-wrap"
              style={{
                border: activeTab === 'analytics' || activeTab === 'settings' ? 'none' : undefined,
                boxShadow: activeTab === 'analytics' || activeTab === 'settings' ? 'none' : undefined,
                background: activeTab === 'analytics' || activeTab === 'settings' ? 'transparent' : undefined
              }}
            >
              {/* Analytics Tab */}
              {activeTab === 'analytics' && (
                <div className="animate-fade-in-up" style={{ padding: '6px 0' }}>
                  {anLoading || !analytics ? (
                    <div className="grid grid-3" style={{ marginBottom: '30px' }}>
                      <SkeletonCard /><SkeletonCard /><SkeletonCard />
                    </div>
                  ) : (
                    <>
                      <div className="kpi-grid">
                        <div className="kpi-card">
                          <div className="kpi-label">
                            <span className="kpi-dot blue" />
                            Today&apos;s Sales
                          </div>
                          <div className="kpi-value">
                            ₹ <CountUp end={analytics.revenue.today} />
                          </div>
                          <div className="kpi-sub">
                            {analytics.revenue.todayCount} {analytics.revenue.todayCount === 1 ? 'bill' : 'bills'} today
                          </div>
                        </div>

                        <div className="kpi-card">
                          <div className="kpi-label">
                            <span className="kpi-dot emerald" />
                            This Month&apos;s Sales
                          </div>
                          <div className="kpi-value">
                            ₹ <CountUp end={analytics.revenue.month} />
                          </div>
                          <div className="kpi-sub">
                            {analytics.revenue.monthCount} {analytics.revenue.monthCount === 1 ? 'bill' : 'bills'} this month
                          </div>
                        </div>

                        {analytics.revenue.monthProfit !== undefined ? (
                          <div className="kpi-card">
                            <div className="kpi-label">
                              <span className="kpi-dot slate" />
                              Estimated Profit
                            </div>
                            <div className="kpi-value">
                              ₹ <CountUp end={analytics.revenue.monthProfit} />
                            </div>
                            <div className="kpi-sub">
                              Margin {analytics.revenue.monthMarginPct}% · Today ₹{Number(analytics.revenue.todayProfit || 0).toLocaleString('en-IN')}
                            </div>
                          </div>
                        ) : (
                          <div className="kpi-card">
                            <div className="kpi-label">
                              <span className="kpi-dot slate" />
                              Total Sales
                            </div>
                            <div className="kpi-value">
                              ₹ <CountUp end={analytics.revenue.allTime} />
                            </div>
                            <div className="kpi-sub">
                              {analytics.revenue.totalBills || 0} total bills
                            </div>
                          </div>
                        )}

                        <div className="kpi-card kpi-clickable" onClick={() => selectTab('khata')}>
                          <div className="kpi-label">
                            <span className="kpi-dot amber" />
                            Pending Dues (Khata)
                          </div>
                          <div className="kpi-value">
                            ₹ <CountUp end={analytics.revenue.pendingDue || 0} />
                          </div>
                          <div className="kpi-sub">
                            {analytics.revenue.pendingCount || 0} unpaid · View all →
                          </div>
                        </div>
                      </div>

                      <div className="dashboard-two-col">
                        <div className="panel-card">
                          <div className="panel-head">
                            <h3 className="panel-title">
                              <IconTrendingUp size={15} />
                              <span>Last 7 Days Sales</span>
                            </h3>
                          </div>
                          <div className="sales-chart">
                            {(analytics.dailySales || []).map((day) => {
                              const pct = maxDailySales > 0 ? Math.max(4, (day.total / maxDailySales) * 100) : 0;
                              return (
                                <div key={day.date} className="sales-bar-col" title={`${day.label}: ₹${Number(day.total).toLocaleString('en-IN')} (${day.count} bills)`}>
                                  <span className="sales-bar-val">
                                    {day.total > 0 ? `₹${Math.round(day.total).toLocaleString('en-IN')}` : '—'}
                                  </span>
                                  <div className="sales-bar-track">
                                    <div className="sales-bar-fill" style={{ height: `${day.total > 0 ? pct : 0}%` }} />
                                  </div>
                                  <span className="sales-bar-lbl">{day.label}</span>
                                </div>
                              );
                            })}
                          </div>
                        </div>

                        <div className="panel-card">
                          <div className="panel-head">
                            <h3 className="panel-title">
                              <IconStethoscope size={15} />
                              <span>Top Doctors</span>
                            </h3>
                          </div>
                          {analytics.topDoctors && analytics.topDoctors.length > 0 ? (
                            <div className="panel-list">
                              {analytics.topDoctors.map((doc) => (
                                <div key={doc._id} className="panel-row">
                                  <span className="panel-row-name">{doc._id}</span>
                                  <span className="panel-row-meta">
                                    {doc.prescriptions} {doc.prescriptions === 1 ? 'bill' : 'bills'} · <strong>₹{Number(doc.revenue).toLocaleString('en-IN', { maximumFractionDigits: 0 })}</strong>
                                  </span>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <EmptyState type="invoices" title="No doctor records yet" message="Add a doctor name when creating bills to see them here." />
                          )}
                        </div>
                      </div>

                      <div className="dashboard-two-col">
                        {analytics.lowStock && analytics.lowStock.length > 0 && (
                          <div className="panel-card">
                            <div className="panel-head">
                              <h3 className="panel-title">
                                <IconAlertTriangle size={15} />
                                <span>Low Stock Alert (Below {analytics.lowStockThreshold || 20})</span>
                              </h3>
                              <button
                                className="btn btn-sm btn-ghost"
                                onClick={() => { setMedFilter('low_stock'); selectTab('medicines'); }}
                              >
                                View all
                              </button>
                            </div>
                            <div className="panel-list">
                              {analytics.lowStock.slice(0, 6).map((med, i) => (
                                <div key={i} className="panel-row">
                                  <span className="panel-row-name">
                                    {med.name} {med.batchNo && <span className="muted-code">{med.batchNo}</span>}
                                  </span>
                                  <span className="badge-subtle danger">Qty {med.stock}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {((analytics.expiredMeds && analytics.expiredMeds.length > 0) ||
                          (analytics.expiringSoonMeds && analytics.expiringSoonMeds.length > 0)) && (
                          <div className="panel-card">
                            <div className="panel-head">
                              <h3 className="panel-title">
                                <IconClock size={15} />
                                <span>Expiring &amp; Expired Medicines</span>
                              </h3>
                              <button
                                className="btn btn-sm btn-ghost"
                                onClick={() => {
                                  setMedFilter(analytics.expiredMeds?.length ? 'expired' : 'expiring');
                                  selectTab('medicines');
                                }}
                              >
                                View all
                              </button>
                            </div>
                            <div className="panel-list">
                              {(analytics.expiredMeds || []).slice(0, 3).map((m, i) => (
                                <div key={`exp-${i}`} className="panel-row">
                                  <span className="panel-row-name">
                                    {m.name} <span className="muted-code">{m.batchNo}</span>
                                  </span>
                                  <span className="badge-subtle danger">Exp {m.exp}</span>
                                </div>
                              ))}
                              {(analytics.expiringSoonMeds || []).slice(0, 4).map((m, i) => (
                                <div key={`soon-${i}`} className="panel-row">
                                  <span className="panel-row-name">
                                    {m.name} <span className="muted-code">{m.batchNo}</span>
                                  </span>
                                  <span className="badge-subtle warning">Exp {m.exp}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="dashboard-two-col" style={{ marginBottom: 0 }}>
                        <div className="panel-card">
                          <div className="panel-head">
                            <h3 className="panel-title">
                              <IconReceipt size={15} />
                              <span>Recent Bills</span>
                            </h3>
                          </div>
                          {analytics.recentBills && analytics.recentBills.length > 0 ? (
                            <div className="panel-list">
                              {analytics.recentBills.map((b) => (
                                <div key={b._id} className="panel-row">
                                  <div style={{ minWidth: 0, flex: 1 }}>
                                    <div className="panel-row-name">{b.patientName || 'Walk-in'}</div>
                                    <div style={{ fontSize: '11.5px', color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: '6px', marginTop: '2px' }}>
                                      <span style={{ fontVariantNumeric: 'tabular-nums' }}>{b.billNo}</span>
                                      <span className={`status-badge ${(b.paymentStatus || 'Paid') === 'Paid' ? 'paid' : 'pending'}`} style={{ fontSize: '10px', padding: '1px 6px' }}>
                                        {b.paymentMode || 'Cash'}
                                      </span>
                                    </div>
                                  </div>
                                  <span className="panel-row-meta amount-positive">
                                    ₹{Number(b.finalTotal || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                  </span>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <EmptyState type="invoices" title="No transactions yet" message="Bills will appear here once created." />
                          )}
                        </div>

                        <div className="panel-card">
                          <div className="panel-head">
                            <h3 className="panel-title">
                              <IconPill size={15} />
                              <span>Most Sold Medicines</span>
                            </h3>
                          </div>
                          {analytics.topMedicines && analytics.topMedicines.length > 0 ? (
                            <div className="panel-list">
                              {analytics.topMedicines.map((m, i) => (
                                <div key={i} className="panel-row">
                                  <span className="panel-row-name">{m._id || 'Unknown'}</span>
                                  <span className="badge-subtle neutral">{m.totalSold} units</span>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <EmptyState type="medicines" title="No sales data" message="Start billing to see top medicines." />
                          )}
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* Invoices OR Khata Table */}
              {(activeTab === 'invoices' || activeTab === 'khata') &&
                (loading ? (
                  <div style={{ padding: '10px' }}><SkeletonTable rows={5} cols={7} /></div>
                ) : bills.length === 0 ? (
                  <EmptyState
                    type="invoices"
                    title={activeTab === 'khata' ? 'No pending Udhaar dues!' : 'No invoices found'}
                    message={activeTab === 'khata' ? 'All customer bills are settled.' : 'Create your first bill or clear filters.'}
                  />
                ) : (
                  <div className="animate-fade-in-up">
                    <table className="bills-table">
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th>Bill No</th>
                          <th>Patient Name</th>
                          <th>Mobile</th>
                          <th>Payment / Due</th>
                          <th>Net Amount</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {bills.map((bill) => {
                          const netTotal = Math.max(0, (bill.finalTotal || 0) - (bill.returnedTotal || 0));
                          const payMode = bill.paymentMode || 'Cash';
                          const payStatus = bill.paymentStatus || 'Paid';
                          const isPaid = payStatus === 'Paid';
                          const dueAmount = isPaid ? 0 : Math.max(0, netTotal - (bill.paidAmount || 0));
                          const daysAgo = Math.max(
                            0,
                            Math.floor((Date.now() - new Date(bill.createdAt).getTime()) / (24 * 60 * 60 * 1000))
                          );
                          const patName = bill.patient?.name || bill.patientSnapshot?.name || 'Walk-in';
                          const patMobile = bill.patient?.phone || bill.patientSnapshot?.phone || '';

                          return (
                            <tr key={bill._id}>
                              <td data-label="Date">
                                {new Date(bill.createdAt).toLocaleDateString('en-GB')}
                                {activeTab === 'khata' && daysAgo > 0 && (
                                  <div style={{ fontSize: '11px', color: '#ea580c', fontWeight: 600 }}>{daysAgo}d ago</div>
                                )}
                              </td>
                              <td data-label="Bill No">
                                <strong>{bill.invoiceNumber}</strong>
                                {bill.returnedTotal > 0 && (
                                  <div style={{ fontSize: '11px', color: '#dc2626' }}>Ret: -₹{bill.returnedTotal.toFixed(2)}</div>
                                )}
                              </td>
                              <td data-label="Patient Name">{patName}</td>
                              <td data-label="Mobile">{patMobile || '-'}</td>
                              <td data-label="Payment / Due">
                                <span className={`status-badge ${isPaid ? 'paid' : 'pending'}`}>
                                  {payMode} • {payStatus}
                                </span>
                                {!isPaid && (
                                  <div style={{ fontSize: '11px', fontWeight: 700, color: '#ef4444', marginTop: '3px' }}>
                                    Due: ₹{dueAmount.toFixed(2)}
                                  </div>
                                )}
                              </td>
                              <td data-label="Net Amount">
                                <strong>₹ {netTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                              </td>
                              <td data-label="Actions">
                                <div className="td-actions">
                                  <button
                                    className="btn btn-sm btn-primary"
                                    onClick={() =>
                                      setPdfConfirmTarget({
                                        billId: bill._id,
                                        billNo: bill.invoiceNumber,
                                        patientName: patName,
                                        netTotal,
                                        format: 'a4'
                                      })
                                    }
                                  >
                                    PDF
                                  </button>
                                  <button
                                    className="btn btn-sm btn-muted"
                                    onClick={() =>
                                      activeTab === 'khata'
                                        ? openWhatsAppReminder({
                                            storeName: storeMeta.storeName,
                                            billNo: bill.invoiceNumber,
                                            patientName: patName,
                                            patientMobile: patMobile,
                                            dueAmount,
                                            upiId: storeMeta.upiId
                                          })
                                        : openWhatsAppBill({
                                            storeName: storeMeta.storeName,
                                            billNo: bill.invoiceNumber,
                                            billDate: bill.billDate,
                                            patientName: patName,
                                            patientMobile: patMobile,
                                            items: bill.items,
                                            grandTotal: netTotal,
                                            paymentMode: payMode,
                                            paymentStatus: payStatus,
                                            upiId: storeMeta.upiId
                                          })
                                    }
                                  >
                                    {activeTab === 'khata' ? 'Remind' : 'WhatsApp'}
                                  </button>
                                  {!isPaid && (
                                    <button className="btn btn-sm btn-success" onClick={() => setCollectBillTarget(bill)}>
                                      Collect Due
                                    </button>
                                  )}
                                  {activeTab === 'invoices' && (
                                    <>
                                      <button className="btn btn-sm btn-muted" onClick={() => setReturnBillTarget(bill)}>Return</button>
                                      <button className="btn btn-sm btn-muted" onClick={() => loadBillIntoEditor(bill._id, false)}>Edit</button>
                                      <button className="btn btn-sm btn-muted" onClick={() => loadBillIntoEditor(bill._id, true)}>Copy</button>
                                      {isOwner && (
                                        <button className="btn btn-sm btn-danger" onClick={() => handleDelete(bill._id, bill.invoiceNumber)}>Delete</button>
                                      )}
                                    </>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    {billTotalPages > 1 && (
                      <div className="pagination-bar">
                        <button className="btn btn-sm btn-muted" disabled={billPage <= 1} onClick={() => setBillPage((p) => p - 1)}>← Previous</button>
                        <span>Page {billPage} of {billTotalPages}</span>
                        <button className="btn btn-sm btn-muted" disabled={billPage >= billTotalPages} onClick={() => setBillPage((p) => p + 1)}>Next →</button>
                      </div>
                    )}
                  </div>
                ))}

              {/* Medicines Table */}
              {activeTab === 'medicines' &&
                (medLoading ? (
                  <div style={{ padding: '10px' }}><SkeletonTable rows={5} cols={8} /></div>
                ) : medicines.length === 0 ? (
                  <EmptyState type="medicines" title="No medicines found" message="Add medicines or adjust your filter." />
                ) : (
                  <div className="animate-fade-in-up">
                    <table className="medicines-table">
                      <thead>
                        <tr>
                          <th>Name / Schedule</th>
                          <th>Cost / MRP</th>
                          <th>Packing</th>
                          <th>Batch / Barcode</th>
                          <th>HSN / GST</th>
                          <th>Expiry</th>
                          <th>Stock</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {medicines.map((med) => (
                          <tr key={med._id}>
                            <td data-label="Name">
                              <strong>{med.name}</strong>
                              {med.scheduleType && med.scheduleType !== 'OTC' && (
                                <span className="schedule-pill">Sch {med.scheduleType}</span>
                              )}
                            </td>
                            <td data-label="Cost / MRP">
                              {med.purchasePrice > 0 ? (
                                <span style={{ color: 'var(--muted)', fontSize: '12px' }}>₹{med.purchasePrice} / </span>
                              ) : isOwner ? (
                                <span style={{ color: '#b45309', fontSize: '11px', marginRight: '4px' }}>No cost · </span>
                              ) : null}
                              <strong>₹{med.price}</strong>
                            </td>
                            <td data-label="Packing">{med.packing || '-'}</td>
                            <td data-label="Batch / Barcode">
                              {med.batchNo || '-'}
                              {med.barcode && <div style={{ fontSize: '11px', color: 'var(--muted)' }}>{med.barcode}</div>}
                            </td>
                            <td data-label="HSN / GST">{med.hsn || '-'} {med.gstRate ? `(${med.gstRate}%)` : ''}</td>
                            <td data-label="Expiry">
                              <span className={getExpiryClass(med.exp)}>{med.exp || '-'}{getExpiryLabel(med.exp)}</span>
                            </td>
                            <td data-label="Stock">
                              <span className={med.stock < medLowThreshold ? 'stock-low' : 'stock-ok'}>
                                {med.stock === 0 ? 'Out of Stock' : med.stock}
                              </span>
                            </td>
                            <td data-label="Actions">
                              <div className="td-actions">
                                <button className="btn btn-sm btn-primary" onClick={() => setEditingMed(med)}>Edit</button>
                                {isOwner && (
                                  <button className="btn btn-sm btn-danger" onClick={() => handleMedDelete(med._id, med.name)}>Delete</button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {medTotalPages > 1 && (
                      <div className="pagination-bar">
                        <button className="btn btn-sm btn-muted" disabled={medPage <= 1} onClick={() => setMedPage((p) => p - 1)}>← Previous</button>
                        <span>Page {medPage} of {medTotalPages}</span>
                        <button className="btn btn-sm btn-muted" disabled={medPage >= medTotalPages} onClick={() => setMedPage((p) => p + 1)}>Next →</button>
                      </div>
                    )}
                  </div>
                ))}

              {/* Purchases (Stock-In) Table */}
              {activeTab === 'purchases' &&
                (purLoading ? (
                  <div style={{ padding: '10px' }}><SkeletonTable rows={4} cols={6} /></div>
                ) : purchases.length === 0 ? (
                  <EmptyState type="medicines" title="No stock-in purchases yet" message="Add distributor purchase bills to track cost price & profit margins." />
                ) : (
                  <div className="animate-fade-in-up">
                    <table className="purchases-table">
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th>Supplier Invoice</th>
                          <th>Distributor</th>
                          <th>Items</th>
                          <th>Status</th>
                          <th>Total Cost</th>
                          {isOwner && <th>Action</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {purchases.map((p) => (
                          <tr key={p._id}>
                            <td data-label="Date">{p.purchaseDate || new Date(p.createdAt).toLocaleDateString('en-GB')}</td>
                            <td data-label="Supplier Invoice"><strong>{p.supplierInvoiceNo}</strong></td>
                            <td data-label="Distributor">{p.supplierName}</td>
                            <td data-label="Items">{p.items?.length || 0} batches</td>
                            <td data-label="Status">
                              <span className={`status-badge ${p.paymentStatus === 'Paid' ? 'paid' : 'pending'}`}>{p.paymentStatus}</span>
                            </td>
                            <td data-label="Total Cost"><strong>₹ {Number(p.totalAmount || 0).toFixed(2)}</strong></td>
                            {isOwner && (
                              <td data-label="Action">
                                <button className="btn btn-sm btn-danger" onClick={() => handleDeletePurchase(p._id, p.supplierInvoiceNo)}>Delete</button>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}

              {/* Patients Table */}
              {activeTab === 'patients' &&
                !selectedPatient &&
                (patLoading ? (
                  <div style={{ padding: '10px' }}><SkeletonTable rows={5} cols={6} /></div>
                ) : patients.length === 0 ? (
                  <EmptyState type="patients" title="No patients found" message="Patients will appear here after billing." />
                ) : (
                  <div className="animate-fade-in-up">
                    <table className="patients-table">
                      <thead>
                        <tr>
                          <th>Patient Name</th>
                          <th>Mobile</th>
                          <th>Address</th>
                          <th>Bills / LTV</th>
                          <th>Created On</th>
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {patients.map((p) => (
                          <tr key={p._id}>
                            <td data-label="Patient Name"><strong>{p.name}</strong></td>
                            <td data-label="Mobile">{p.phone || '-'}</td>
                            <td data-label="Address">{p.address || '-'}</td>
                            <td data-label="Bills / LTV">{p.billCount || 0} bills • ₹ {Number(p.totalSpent || 0).toFixed(0)}</td>
                            <td data-label="Created On">{new Date(p.createdAt).toLocaleDateString('en-GB')}</td>
                            <td data-label="Action">
                              <div className="td-actions">
                                <button className="btn btn-sm btn-primary" onClick={() => { setSelectedPatient(p); loadPatientHistory(p._id); }}>
                                  View History
                                </button>
                                {isOwner && (
                                  <button className="btn btn-sm btn-danger" onClick={() => handlePatDelete(p._id, p.name)}>
                                    Delete
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {patTotalPages > 1 && (
                      <div className="pagination-bar">
                        <button className="btn btn-sm btn-muted" disabled={patPage <= 1} onClick={() => setPatPage((p) => p - 1)}>← Previous</button>
                        <span>Page {patPage} of {patTotalPages}</span>
                        <button className="btn btn-sm btn-muted" disabled={patPage >= patTotalPages} onClick={() => setPatPage((p) => p + 1)}>Next →</button>
                      </div>
                    )}
                  </div>
                ))}

              {/* Patient History View */}
              {activeTab === 'patients' && selectedPatient && patientHistory && (
                <div className="animate-fade-in-up" style={{ padding: '0 10px 20px' }}>
                  <div className="card" style={{ display: 'flex', gap: '20px', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div>
                      <p className="eyebrow">Profile Info</p>
                      <h3 style={{ margin: '5px 0', fontSize: '20px' }}>{patientHistory.patient.name}</h3>
                      <p style={{ margin: 0, fontSize: '14px' }}>
                        Phone: {patientHistory.patient.phone || 'N/A'} &nbsp;|&nbsp; Address: {patientHistory.patient.address || 'N/A'}
                      </p>
                    </div>
                    <div style={{ display: 'flex', gap: '24px', textAlign: 'right' }}>
                      {patientHistory.pendingBalance > 0 && (
                        <div>
                          <p className="eyebrow" style={{ color: '#ef4444' }}>Pending Due</p>
                          <h2 style={{ fontSize: '24px', color: '#ef4444', margin: 0 }}>₹ <CountUp end={patientHistory.pendingBalance} /></h2>
                        </div>
                      )}
                      <div>
                        <p className="eyebrow" style={{ color: dark ? '#34d399' : '#10b981' }}>Lifetime Value</p>
                        <h2 style={{ fontSize: '26px', color: dark ? '#10b981' : '#047857', margin: 0 }}>₹ <CountUp end={patientHistory.totalSpent} /></h2>
                      </div>
                    </div>
                  </div>

                  <h3 style={{ margin: '20px 0 15px' }}>Billing &amp; Prescription History</h3>
                  {patientHistory.history.length === 0 ? (
                    <EmptyState type="invoices" title="No bills yet" message="No previous bills found for this patient." />
                  ) : (
                    patientHistory.history.map((bill) => {
                      const billNet = Math.max(0, (bill.finalTotal || 0) - (bill.returnedTotal || 0));
                      return (
                      <div key={bill._id} className="card" style={{ marginBottom: '15px', borderLeft: '4px solid #3b82f6' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--line)', paddingBottom: '10px', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
                          <div>
                            <strong>{bill.invoiceNumber}</strong> &nbsp;|&nbsp; {new Date(bill.createdAt).toLocaleDateString('en-GB')} &nbsp;|&nbsp;{' '}
                            <span className={`status-badge ${(bill.paymentStatus || 'Paid') === 'Paid' ? 'paid' : 'pending'}`}>
                              {bill.paymentMode || 'Cash'} ({bill.paymentStatus || 'Paid'})
                            </span>
                            {bill.returnedTotal > 0 && (
                              <span style={{ fontSize: '11px', color: '#dc2626', marginLeft: '6px' }}>
                                Ret: -₹{Number(bill.returnedTotal).toFixed(2)}
                              </span>
                            )}
                          </div>
                          <div style={{ fontWeight: 800 }}>₹ {billNet.toFixed(2)}</div>
                        </div>
                        {bill.doctorName && <p style={{ fontSize: '13px', margin: '0 0 5px' }}><strong>Doctor:</strong> {bill.doctorName}</p>}
                        {bill.prescription && <p style={{ fontSize: '13px', margin: '0 0 10px' }}><strong>Rx:</strong> {bill.prescription}</p>}

                        <div style={{ overflowX: 'auto' }}>
                          <table className="compact-scroll-table" style={{ minWidth: '100%', fontSize: '13px' }}>
                            <thead><tr><th>Medicine</th><th>Qty</th><th>Price</th></tr></thead>
                            <tbody>
                              {bill.items.map((item, idx) => (
                                <tr key={idx}>
                                  <td style={{ padding: '4px 8px' }}>{item.name}</td>
                                  <td style={{ padding: '4px 8px' }}>{item.quantity}</td>
                                  <td style={{ padding: '4px 8px' }}>₹ {item.total}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>

                        <div style={{ marginTop: '10px', display: 'flex', justifyContent: 'flex-end', gap: '8px', flexWrap: 'wrap' }}>
                          <button
                            className="btn btn-sm btn-primary"
                            onClick={() =>
                              setPdfConfirmTarget({
                                billId: bill._id,
                                billNo: bill.invoiceNumber,
                                patientName: patientHistory?.patient?.name || bill.patientSnapshot?.name || 'Walk-in',
                                netTotal: billNet,
                                format: 'a4'
                              })
                            }
                          >
                            PDF
                          </button>
                          {(bill.paymentStatus || 'Paid') !== 'Paid' && (
                            <button className="btn btn-sm btn-success" onClick={() => setCollectBillTarget(bill)}>Collect Due</button>
                          )}
                          <button className="btn btn-sm btn-muted" onClick={() => loadBillIntoEditor(bill._id, false)}>Edit / Reload Bill</button>
                        </div>
                      </div>
                      );
                    })
                  )}
                </div>
              )}

              {/* Store Settings, White-Label Branding, Staff Accounts, Backup & Audit Log Tab */}
              {activeTab === 'settings' && (
                <div className="animate-fade-in-up" style={{ padding: '6px 0' }}>
                  {!isOwner ? (
                    <EmptyState
                      type="invoices"
                      title="Owner Permission Required"
                      message="Store branding, licensing, staff accounts, backups, and audit logs can only be accessed by the Store Owner."
                    />
                  ) : !settingsForm ? (
                    <SkeletonCard />
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
                      <form onSubmit={handleSettingsSave} className="grid grid-2" style={{ gap: '16px' }}>
                        <label>
                          Software / App Brand Name
                          <input value={settingsForm.appBrandName || ''} onChange={(e) => setSettingsForm({ ...settingsForm, appBrandName: e.target.value })} placeholder="e.g. MedBill Pro" />
                        </label>
                        <label>
                          Medical Store Legal Name *
                          <input value={settingsForm.storeName || ''} onChange={(e) => setSettingsForm({ ...settingsForm, storeName: e.target.value })} required />
                        </label>
                        <label>
                          Tagline / Shop No.
                          <input value={settingsForm.storeTagline || ''} onChange={(e) => setSettingsForm({ ...settingsForm, storeTagline: e.target.value })} />
                        </label>
                        <label>
                          Store Address
                          <input value={settingsForm.storeAddress || ''} onChange={(e) => setSettingsForm({ ...settingsForm, storeAddress: e.target.value })} />
                        </label>
                        <label>
                          Store Phone
                          <input value={settingsForm.storePhone || ''} onChange={(e) => setSettingsForm({ ...settingsForm, storePhone: e.target.value })} />
                        </label>
                        <label>
                          Store Email
                          <input value={settingsForm.storeEmail || ''} onChange={(e) => setSettingsForm({ ...settingsForm, storeEmail: e.target.value })} />
                        </label>
                        <label>
                          GSTIN
                          <input value={settingsForm.gstin || ''} onChange={(e) => setSettingsForm({ ...settingsForm, gstin: e.target.value })} />
                        </label>
                        <label>
                          UPI ID (for Bill QR &amp; Reminders)
                          <input value={settingsForm.upiId || ''} onChange={(e) => setSettingsForm({ ...settingsForm, upiId: e.target.value })} />
                        </label>
                        <label>
                          Drug License 1
                          <input value={settingsForm.drugLicense1 || ''} onChange={(e) => setSettingsForm({ ...settingsForm, drugLicense1: e.target.value })} />
                        </label>
                        <label>
                          Drug License 2
                          <input value={settingsForm.drugLicense2 || ''} onChange={(e) => setSettingsForm({ ...settingsForm, drugLicense2: e.target.value })} />
                        </label>
                        <label>
                          Authorized Signatory Name
                          <input value={settingsForm.signatoryName || ''} onChange={(e) => setSettingsForm({ ...settingsForm, signatoryName: e.target.value })} />
                        </label>
                        <label>
                          Jurisdiction City (on Invoice)
                          <input value={settingsForm.jurisdictionCity || ''} onChange={(e) => setSettingsForm({ ...settingsForm, jurisdictionCity: e.target.value })} placeholder="Lucknow" />
                        </label>
                        <label>
                          Invoice Terms Line 1
                          <input value={settingsForm.termsLine1 || ''} onChange={(e) => setSettingsForm({ ...settingsForm, termsLine1: e.target.value })} />
                        </label>
                        <label>
                          Invoice Terms Line 2
                          <input value={settingsForm.termsLine2 || ''} onChange={(e) => setSettingsForm({ ...settingsForm, termsLine2: e.target.value })} />
                        </label>
                        <label>
                          Invoice Prefix
                          <input value={settingsForm.invoicePrefix || 'KMS'} onChange={(e) => setSettingsForm({ ...settingsForm, invoicePrefix: e.target.value })} />
                        </label>
                        <label>
                          Low Stock Alert / Max Staff Disc %
                          <div style={{ display: 'flex', gap: '8px' }}>
                            <input type="number" min="1" title="Low stock threshold" value={settingsForm.lowStockThreshold ?? 20} onChange={(e) => setSettingsForm({ ...settingsForm, lowStockThreshold: e.target.value })} />
                            <input type="number" min="0" max="100" title="Max staff discount %" value={settingsForm.maxStaffDiscountPct ?? 20} onChange={(e) => setSettingsForm({ ...settingsForm, maxStaffDiscountPct: e.target.value })} />
                          </div>
                        </label>

                        {/* Custom Logo Upload + PDF Theme Picker */}
                        <div>
                          <div style={{ fontSize: '12px', fontWeight: 600, marginBottom: '6px' }}>Custom Store Logo (App &amp; A4 Invoice)</div>
                          <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                            {settingsForm.storeLogo && (
                              <img src={settingsForm.storeLogo} alt="Preview" style={{ width: '44px', height: '44px', objectFit: 'contain', borderRadius: '8px', border: '1px solid var(--line)', background: '#fff', padding: '2px' }} />
                            )}
                            <input type="file" accept="image/*" onChange={handleLogoUpload} style={{ padding: '8px', flex: 1 }} />
                            {settingsForm.storeLogo && (
                              <button type="button" className="btn btn-sm btn-muted" onClick={() => setSettingsForm({ ...settingsForm, storeLogo: '' })}>
                                Reset Logo
                              </button>
                            )}
                          </div>
                        </div>

                        <div>
                          <div style={{ fontSize: '12px', fontWeight: 600, marginBottom: '8px' }}>A4 Invoice Header Accent Color</div>
                          <div className="color-swatch-row">
                            {THEME_COLORS.map((c) => (
                              <button
                                key={c.hex}
                                type="button"
                                title={c.label}
                                className={`color-swatch ${(settingsForm.invoiceThemeColor || '#60dde5') === c.hex ? 'active' : ''}`}
                                style={{ background: c.hex }}
                                onClick={() => setSettingsForm({ ...settingsForm, invoiceThemeColor: c.hex })}
                              />
                            ))}
                          </div>
                        </div>

                        <div className="span-2" style={{ display: 'flex', gap: '20px', flexWrap: 'wrap' }}>
                          <label style={{ flexDirection: 'row', alignItems: 'center', gap: '8px' }}>
                            <input type="checkbox" style={{ width: '18px', height: '18px' }} checked={Boolean(settingsForm.blockExpiredBilling)} onChange={(e) => setSettingsForm({ ...settingsForm, blockExpiredBilling: e.target.checked })} />
                            Block expired medicines
                          </label>
                          <label style={{ flexDirection: 'row', alignItems: 'center', gap: '8px' }}>
                            <input type="checkbox" style={{ width: '18px', height: '18px' }} checked={settingsForm.showLogoOnBill !== false} onChange={(e) => setSettingsForm({ ...settingsForm, showLogoOnBill: e.target.checked })} />
                            Show Store Logo on A4 PDF
                          </label>
                          <label style={{ flexDirection: 'row', alignItems: 'center', gap: '8px' }}>
                            <input type="checkbox" style={{ width: '18px', height: '18px' }} checked={settingsForm.showPaidStamp !== false} onChange={(e) => setSettingsForm({ ...settingsForm, showPaidStamp: e.target.checked })} />
                            Show PAID / DUE Stamp on PDF
                          </label>
                        </div>

                        <div className="span-2" style={{ display: 'flex', justifyContent: 'flex-end' }}>
                          <button type="submit" className="btn btn-primary" disabled={settingsSaving}>
                            {settingsSaving ? 'Saving...' : 'Save Branding & Settings'}
                          </button>
                        </div>
                      </form>

                      {/* Backup & Restore Card */}
                      <div className="card" style={{ margin: 0 }}>
                        <h3 style={{ margin: '0 0 8px', fontSize: '17px' }}>Store Backup &amp; Restore</h3>
                        <p style={{ fontSize: '13px', color: 'var(--muted)', margin: '0 0 14px' }}>
                          Download a complete JSON snapshot of all invoices, inventory, patients, purchases &amp; settings, or restore on a new machine.
                        </p>
                        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
                          <button
                            type="button"
                            className="btn btn-primary"
                            onClick={() =>
                              downloadAuthenticatedFile(
                                '/api/settings/backup',
                                `MedBill-Backup-${new Date().toISOString().slice(0, 10)}.json`
                              ).catch((e) => toast.error(e.message))
                            }
                          >
                            ↓ Download Full Backup (.json)
                          </button>
                          <label style={{ flexDirection: 'row', alignItems: 'center', gap: '8px' }}>
                            <span style={{ whiteSpace: 'nowrap' }}>{restoring ? 'Restoring...' : 'Restore JSON:'}</span>
                            <input type="file" accept=".json,application/json" disabled={restoring} onChange={handleBackupRestoreUpload} style={{ padding: '7px' }} />
                          </label>
                        </div>
                      </div>

                      {/* Staff Management */}
                      <div className="card" style={{ margin: 0 }}>
                        <h3 style={{ margin: '0 0 12px', fontSize: '17px' }}>Staff &amp; Pharmacist Accounts</h3>
                        <form onSubmit={handleCreateStaff} className="grid grid-4" style={{ gap: '10px', marginBottom: '16px', alignItems: 'end' }}>
                          <label>
                            Username
                            <input value={newStaff.username} onChange={(e) => setNewStaff({ ...newStaff, username: e.target.value })} placeholder="cashier1" required />
                          </label>
                          <label>
                            Full Name
                            <input value={newStaff.name} onChange={(e) => setNewStaff({ ...newStaff, name: e.target.value })} placeholder="Rohan" required />
                          </label>
                          <label>
                            Password
                            <input type="password" minLength={6} value={newStaff.password} onChange={(e) => setNewStaff({ ...newStaff, password: e.target.value })} placeholder="Min 6 chars" required />
                          </label>
                          <div style={{ display: 'flex', gap: '8px' }}>
                            <select className="styled-select" value={newStaff.role} onChange={(e) => setNewStaff({ ...newStaff, role: e.target.value })}>
                              <option value="staff">Staff</option>
                              <option value="owner">Owner</option>
                            </select>
                            <button type="submit" className="btn btn-primary">Add</button>
                          </div>
                        </form>

                        {staffList.length > 0 && (
                          <div style={{ overflowX: 'auto' }}>
                            <table className="compact-scroll-table" style={{ minWidth: '100%' }}>
                            <thead><tr><th>Username</th><th>Name</th><th>Role</th><th>Status</th><th>Actions</th></tr></thead>
                            <tbody>
                              {staffList.map((u) => (
                                <tr key={u._id}>
                                  <td><strong>{u.username}</strong></td>
                                  <td>{u.name}</td>
                                  <td>{u.role}</td>
                                  <td><span className={`status-badge ${u.active ? 'paid' : 'pending'}`}>{u.active ? 'Active' : 'Disabled'}</span></td>
                                  <td>
                                    <div className="td-actions">
                                      <button type="button" className="btn btn-sm btn-muted" onClick={() => handleToggleStaff(u)}>{u.active ? 'Disable' : 'Enable'}</button>
                                      <button type="button" className="btn btn-sm btn-danger" onClick={() => handleDeleteStaff(u)}>Remove</button>
                                    </div>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                            </table>
                          </div>
                        )}
                      </div>

                      {/* Audit Trail */}
                      <div className="card" style={{ margin: 0 }}>
                        <h3 style={{ margin: '0 0 12px', fontSize: '17px' }}>Recent Activity Log</h3>
                        {auditLogs.length === 0 ? (
                          <p style={{ color: 'var(--muted)', fontSize: '13px' }}>No audit events logged yet.</p>
                        ) : (
                          <div style={{ maxHeight: '280px', overflow: 'auto' }}>
                            <table className="compact-scroll-table" style={{ minWidth: '560px', fontSize: '12.5px' }}>
                              <thead><tr><th>Time</th><th>User</th><th>Action</th><th>Target</th><th>Details</th></tr></thead>
                              <tbody>
                                {auditLogs.map((log) => (
                                  <tr key={log._id}>
                                    <td>{new Date(log.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</td>
                                    <td><strong>{log.actor}</strong> ({log.role})</td>
                                    <td><span className="status-badge paid">{log.action}</span></td>
                                    <td>{log.target}</td>
                                    <td>{log.details}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>
        </main>
      </div>

      {pdfConfirmTarget && (
        <div className="pdf-popup-overlay" onClick={() => setPdfConfirmTarget(null)}>
          <div className="pdf-popup-card" style={{ maxWidth: '400px', textAlign: 'left' }} onClick={(e) => e.stopPropagation()}>
            <button className="pdf-popup-close" onClick={() => setPdfConfirmTarget(null)}>✕</button>
            <h3 className="pdf-popup-title" style={{ marginBottom: '6px' }}>Download Invoice PDF</h3>
            <p className="pdf-popup-desc" style={{ marginBottom: '12px' }}>
              Bill <strong>{pdfConfirmTarget.billNo}</strong> ({pdfConfirmTarget.patientName}) — ₹{Number(pdfConfirmTarget.netTotal || 0).toFixed(2)}
            </p>
            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '6px' }}>Paper Format</label>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  className={`btn btn-sm ${pdfConfirmTarget.format === 'a4' ? 'btn-primary' : 'btn-muted'}`}
                  onClick={() => setPdfConfirmTarget((prev) => ({ ...prev, format: 'a4' }))}
                >
                  A4 Full Bill
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${pdfConfirmTarget.format === 'thermal' ? 'btn-primary' : 'btn-muted'}`}
                  onClick={() => setPdfConfirmTarget((prev) => ({ ...prev, format: 'thermal' }))}
                >
                  80mm Thermal Receipt
                </button>
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button className="btn btn-muted" onClick={() => setPdfConfirmTarget(null)}>Cancel</button>
              <button
                className="btn btn-primary"
                onClick={() => {
                  const target = pdfConfirmTarget;
                  setPdfConfirmTarget(null);
                  handleDownloadSavedPdf(target.billId, target.billNo, target.format);
                }}
              >
                Confirm &amp; Download
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit / Add Medicine Modal */}
      {editingMed && (
        <div className="pdf-popup-overlay" onClick={() => setEditingMed(null)}>
          <div className="pdf-popup-card" style={{ maxWidth: '580px', textAlign: 'left' }} onClick={(e) => e.stopPropagation()}>
            <button className="pdf-popup-close" onClick={() => setEditingMed(null)}>✕</button>
            <h3 style={{ marginBottom: '16px', fontSize: '1.25rem' }}>
              {editingMed._id ? 'Edit Medicine' : '+ Add New Medicine'}
            </h3>
            <form onSubmit={handleMedSave} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', gap: '12px' }}>
                <label style={{ flex: 2 }}>
                  Medicine Name *
                  <input type="text" value={editingMed.name} onChange={(e) => uppercaseInputChange(e, (v) => setEditingMed({ ...editingMed, name: v }))} required />
                </label>
                <label style={{ flex: 1 }}>
                  Drug Schedule
                  <select className="styled-select" value={editingMed.scheduleType || 'OTC'} onChange={(e) => setEditingMed({ ...editingMed, scheduleType: e.target.value })}>
                    <option value="OTC">OTC (Normal)</option>
                    <option value="H">Schedule H</option>
                    <option value="H1">Schedule H1</option>
                    <option value="X">Schedule X</option>
                  </select>
                </label>
              </div>
              <div style={{ display: 'flex', gap: '12px' }}>
                <label style={{ flex: 1 }}>
                  Purchase Rate (₹)
                  <input type="number" step="0.01" min="0" value={editingMed.purchasePrice ?? ''} onChange={(e) => setEditingMed({ ...editingMed, purchasePrice: e.target.value })} />
                </label>
                <label style={{ flex: 1 }}>
                  Price (MRP ₹) *
                  <input type="number" step="0.01" min="0" value={editingMed.price} onChange={(e) => setEditingMed({ ...editingMed, price: e.target.value })} required />
                </label>
                <label style={{ flex: 1 }}>
                  Stock
                  <input type="number" min="0" value={editingMed.stock} onChange={(e) => setEditingMed({ ...editingMed, stock: e.target.value })} />
                </label>
              </div>
              <div style={{ display: 'flex', gap: '12px' }}>
                <label style={{ flex: 1 }}>
                  Packing
                  <PackingInput value={editingMed.packing || ''} onChange={(v) => setEditingMed({ ...editingMed, packing: v })} />
                </label>
                <label style={{ flex: 1 }}>
                  Batch No.
                  <input type="text" value={editingMed.batchNo || ''} onChange={(e) => uppercaseInputChange(e, (v) => setEditingMed({ ...editingMed, batchNo: v }))} />
                </label>
                <label style={{ flex: 1 }}>
                  Expiry (MM/YY)
                  <input type="text" placeholder="12/27" value={editingMed.exp || ''} onChange={(e) => setEditingMed({ ...editingMed, exp: e.target.value })} />
                </label>
              </div>
              <div style={{ display: 'flex', gap: '12px' }}>
                <label style={{ flex: 1 }}>
                  Barcode (Optional)
                  <input type="text" value={editingMed.barcode || ''} onChange={(e) => setEditingMed({ ...editingMed, barcode: e.target.value })} />
                </label>
                <label style={{ flex: 1 }}>
                  HSN Code
                  <input type="text" placeholder="3004" value={editingMed.hsn || ''} onChange={(e) => setEditingMed({ ...editingMed, hsn: e.target.value })} />
                </label>
                <label style={{ flex: 1 }}>
                  GST % (Incl.)
                  <input type="number" min="0" max="100" step="0.5" value={editingMed.gstRate ?? 0} onChange={(e) => setEditingMed({ ...editingMed, gstRate: e.target.value })} />
                </label>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '8px' }}>
                <button type="button" className="btn btn-muted" onClick={() => setEditingMed(null)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save Changes</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk CSV Import Modal */}
      {importModalOpen && (
        <div className="pdf-popup-overlay" onClick={() => setImportModalOpen(false)}>
          <div className="pdf-popup-card" style={{ maxWidth: '520px', textAlign: 'left' }} onClick={(e) => e.stopPropagation()}>
            <button className="pdf-popup-close" onClick={() => setImportModalOpen(false)}>✕</button>
            <h3 style={{ marginBottom: '10px', fontSize: '1.2rem' }}>Bulk Import Medicines (CSV)</h3>
            <p style={{ fontSize: '13px', marginBottom: '14px', color: 'var(--muted)' }}>
              Headers supported: <code>name, batchNo, packing, exp, barcode, purchasePrice, price, stock, hsn, scheduleType, gstRate</code>.
            </p>
            <div style={{ display: 'flex', gap: '10px', marginBottom: '14px' }}>
              <button type="button" className="btn btn-sm btn-muted" onClick={handleDownloadSampleCsv}>↓ Download Sample CSV</button>
            </div>
            <input type="file" accept=".csv,text/csv" onChange={handleCsvFileChange} style={{ padding: '8px' }} />
            {importRows.length > 0 && (
              <div style={{ marginTop: '12px', fontSize: '13px', fontWeight: 600, color: '#10b981' }}>
                Ready to import {importRows.length} medicine rows.
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '18px' }}>
              <button type="button" className="btn btn-muted" onClick={() => setImportModalOpen(false)}>Cancel</button>
              <button type="button" className="btn btn-primary" disabled={!importRows.length || importing} onClick={handleBulkImportSubmit}>
                {importing ? 'Importing...' : `Import ${importRows.length || ''} Rows`}
              </button>
            </div>
          </div>
        </div>
      )}

      <ZReportModal open={zReportOpen} onClose={() => setZReportOpen(false)} toast={toast} />

      <ReportPreviewModal
        reportType={reportPreview?.type || null}
        initialFrom={reportPreview?.from || ''}
        initialTo={reportPreview?.to || ''}
        onClose={() => setReportPreview(null)}
        toast={toast}
      />

      <ReturnItemsModal
        bill={returnBillTarget}
        onClose={() => setReturnBillTarget(null)}
        onSuccess={() => {
          fetchBills(activeTab === 'khata');
          if (selectedPatient) loadPatientHistory(selectedPatient._id);
        }}
        toast={toast}
      />

      <KhataCollectModal
        bill={collectBillTarget}
        onClose={() => setCollectBillTarget(null)}
        onSuccess={() => {
          fetchBills(activeTab === 'khata');
          if (selectedPatient) loadPatientHistory(selectedPatient._id);
        }}
        toast={toast}
      />

      <PurchaseModal
        open={purchaseModalOpen}
        onClose={() => setPurchaseModalOpen(false)}
        onSaved={() => fetchPurchases()}
        toast={toast}
      />

      <ConfirmModal
        open={confirmState.open}
        title={confirmState.title}
        message={confirmState.message}
        confirmLabel={confirmState.confirmLabel}
        danger={confirmState.danger}
        onCancel={closeConfirm}
        onConfirm={confirmState.onConfirm}
      />

      {/* Minimal Floating New Bill Button (Bottom-Right) */}
      <button type="button" className="fab-new-bill" onClick={startNewBill} title="Create new bill">
        <IconPlus size={17} />
        <span>New Bill</span>
      </button>
    </div>
  );
}

export default Records;
