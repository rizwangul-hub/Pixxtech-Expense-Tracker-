import axios from 'axios';
import { beginLoadingOperation, endLoadingOperation } from '../utils/loadingTracker.js';

const configuredApiURL = import.meta.env.VITE_API_URL?.replace(/\/+$/, '');
const apiBaseURL = configuredApiURL
  ? `${configuredApiURL.replace(/\/api$/i, '')}/api`
  : '/api';

const api = axios.create({
  baseURL: apiBaseURL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Lightweight in-memory cache for master dropdowns & rapid page navigation
const clientMemoryCache = new Map();

export const getCachedOrFetch = async (key, ttlMs, fetchFn, force = false) => {
  const now = Date.now();
  const cached = clientMemoryCache.get(key);

  if (!force && cached && cached.data && now - cached.timestamp < ttlMs) {
    return cached.data;
  }

  if (cached && cached.promise) {
    return cached.promise;
  }

  const promise = (async () => {
    try {
      const data = await fetchFn();
      clientMemoryCache.set(key, { data, timestamp: Date.now(), promise: null });
      return data;
    } catch (err) {
      clientMemoryCache.delete(key);
      throw err;
    }
  })();

  clientMemoryCache.set(key, {
    data: cached?.data || null,
    timestamp: cached?.timestamp || 0,
    promise,
  });

  return promise;
};

export const invalidateCacheKey = (prefix) => {
  if (!prefix) {
    clientMemoryCache.clear();
  } else {
    for (const k of clientMemoryCache.keys()) {
      if (k.startsWith(prefix)) clientMemoryCache.delete(k);
    }
  }
};

export const uploadAPI = {
  images: async (files) => {
    const formData = new FormData();
    files.forEach((file) => formData.append('images', file));
    const res = await api.post('/uploads/images', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return res.data;
  },
};

export const communicationsAPI = {
  getBootstrap: async (config = {}) => (await api.get('/communications/bootstrap', config)).data,
  getToken: async (config = {}) => (await api.post('/communications/token', undefined, config)).data,
  getMessages: async (params = {}, config = {}) => (await api.get('/communications/messages', { params, ...config })).data,
  sendMessage: async (data) => (await api.post('/communications/messages', data)).data,
  markDelivered: async (id) => (await api.post(`/communications/messages/${id}/delivered`, undefined, { silentLoading: true })).data,
  markRead: async () => (await api.post('/communications/messages/read', undefined, { silentLoading: true })).data,
  uploadAttachment: async (file, onUploadProgress) => {
    const formData = new FormData();
    formData.append('file', file);
    return (await api.post('/communications/attachments', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress,
    })).data;
  },
  getAttachmentUrl: async (id, config = {}) => (await api.get(`/communications/attachments/${id}/url`, config)).data,
  getCalls: async (params = {}, config = {}) => (await api.get('/communications/calls', { params, ...config })).data,
  createCall: async (data) => (await api.post('/communications/calls', data)).data,
  updateCall: async (id, data) => (await api.patch(`/communications/calls/${id}`, data)).data,
  sendSignal: async (id, data) => (await api.post(`/communications/calls/${id}/signals`, data, { silentLoading: true })).data,
  setTyping: async (typing) => (await api.post('/communications/typing', { typing }, { silentLoading: true })).data,
};

let activeRequestsCount = 0;
export const getActiveRequestsCount = () => activeRequestsCount;

export const waitForActiveRequests = async (timeoutMs = 6000) => {
  const startTime = Date.now();
  while (activeRequestsCount > 0 && Date.now() - startTime < timeoutMs) {
    await new Promise((r) => setTimeout(r, 150));
  }
  return activeRequestsCount === 0;
};

const releaseLoadingToken = (config) => {
  if (config && config.__duroodLoadingToken) {
    endLoadingOperation(config.__duroodLoadingToken);
    config.__duroodLoadingToken = null;
  }
};

// Request interceptor: attach JWT token if present in localStorage and track in-flight count
api.interceptors.request.use(
  (config) => {
    activeRequestsCount++;
    if (!config?.silentLoading) {
      config.__duroodLoadingToken = beginLoadingOperation();
    }
    const token = localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    activeRequestsCount = Math.max(0, activeRequestsCount - 1);
    releaseLoadingToken(error?.config);
    return Promise.reject(error);
  }
);

// Response interceptor: decrement in-flight count and catch 401 unauthenticated
api.interceptors.response.use(
  (response) => {
    activeRequestsCount = Math.max(0, activeRequestsCount - 1);
    releaseLoadingToken(response?.config);
    return response;
  },
  (error) => {
    activeRequestsCount = Math.max(0, activeRequestsCount - 1);
    releaseLoadingToken(error?.config);
    if (error.response && error.response.status === 401) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      // Dispatch custom event so React app knows user was logged out
      window.dispatchEvent(new Event('auth:logout'));
    }
    return Promise.reject(error);
  }
);

export const authAPI = {
  login: async (email, password) => {
    const res = await api.post('/auth/login', { email, password });
    return res.data;
  },
  logout: async () => {
    try {
      const res = await api.post('/auth/logout');
      return res.data;
    } catch {
      return { success: true };
    }
  },
  heartbeat: async () => {
    const res = await api.post('/auth/heartbeat', undefined, { silentLoading: true });
    return res.data;
  },
  getMe: async (config = {}) => {
    const res = await api.get('/auth/me', config);
    return res.data;
  },
};

export const usersAPI = {
  getUsers: async (params = {}) => {
    const res = await api.get('/users', { params });
    return res.data;
  },
  createUser: async (userData) => {
    const res = await api.post('/users', userData);
    return res.data;
  },
  toggleUserStatus: async (id) => {
    const res = await api.patch(`/users/${id}/status`);
    return res.data;
  },
  resetPassword: async (id, data) => {
    const res = await api.post(`/users/${id}/reset-password`, data);
    return res.data;
  },
  deleteUser: async (id) => {
    const res = await api.delete(`/users/${id}`);
    return res.data;
  },
  getUserActivity: async (id, params = {}) => {
    const res = await api.get(`/users/${id}/activity`, { params });
    return res.data;
  },
  exportUserActivityCsv: async (id, params = {}, filename = 'user_activity_history.csv') => {
    const res = await api.get(`/users/${id}/activity/export`, {
      params,
      responseType: 'blob',
    });
    const blob = new Blob([res.data], { type: 'text/csv;charset=utf-8;' });
    const downloadUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => window.URL.revokeObjectURL(downloadUrl), 10000);
    return true;
  },
  getAllAuditLogs: async (params = {}) => {
    const res = await api.get('/audit-logs', { params });
    return res.data;
  },
  exportAllAuditLogsCsv: async (params = {}, filename = 'audit_activity_logs.csv') => {
    const res = await api.get('/audit-logs/export', {
      params,
      responseType: 'blob',
    });
    const blob = new Blob([res.data], { type: 'text/csv;charset=utf-8;' });
    const downloadUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => window.URL.revokeObjectURL(downloadUrl), 10000);
    return true;
  },
};

export const propertiesAPI = {
  getProperties: async (params = {}) => {
    const res = await api.get('/properties', { params });
    return res.data;
  },
  getPropertyById: async (id) => {
    const res = await api.get(`/properties/${id}`);
    return res.data;
  },
  createProperty: async (propertyData) => {
    const res = await api.post('/properties', propertyData);
    invalidateCacheKey('properties-list');
    return res.data;
  },
  updateProperty: async (id, propertyData) => {
    const res = await api.put(`/properties/${id}`, propertyData);
    invalidateCacheKey('properties-list');
    return res.data;
  },
  togglePropertyStatus: async (id) => {
    const res = await api.patch(`/properties/${id}/status`);
    invalidateCacheKey('properties-list');
    return res.data;
  },
  getPropertyUnits: async (id, params = {}) => {
    const res = await api.get(`/properties/${id}/units`, { params });
    return res.data;
  },
  addUnit: async (propertyId, unitData) => {
    const res = await api.post(`/properties/${propertyId}/units`, unitData);
    return res.data;
  },
};

export const unitsAPI = {
  getUnitById: async (id) => {
    const res = await api.get(`/units/${id}`);
    return res.data;
  },
  updateUnit: async (id, unitData) => {
    const res = await api.put(`/units/${id}`, unitData);
    return res.data;
  },
  toggleUnitStatus: async (id, statusData) => {
    const res = await api.patch(`/units/${id}/status`, statusData);
    return res.data;
  },
};

export const tenantsAPI = {
  getTenants: async (params = {}) => {
    const res = await api.get('/tenants', { params });
    return res.data;
  },
  getTenantById: async (id) => {
    const res = await api.get(`/tenants/${id}`);
    return res.data;
  },
  createTenant: async (data) => {
    const res = await api.post('/tenants', data);
    return res.data;
  },
  updateTenant: async (id, data) => {
    const res = await api.put(`/tenants/${id}`, data);
    return res.data;
  },
  toggleTenantStatus: async (id) => {
    const res = await api.patch(`/tenants/${id}/status`);
    return res.data;
  },
};

export const agreementsAPI = {
  getAgreements: async (params = {}) => {
    const res = await api.get('/agreements', { params });
    return res.data;
  },
  getAgreementById: async (id) => {
    const res = await api.get(`/agreements/${id}`);
    return res.data;
  },
  getNextNumber: async () => {
    const res = await api.get('/agreements/next-number');
    return res.data;
  },
  createAgreement: async (data) => {
    const res = await api.post('/agreements', data);
    return res.data;
  },
  updateAgreement: async (id, data) => {
    const res = await api.put(`/agreements/${id}`, data);
    return res.data;
  },
  toggleAgreementStatus: async (id, statusData) => {
    const res = await api.patch(`/agreements/${id}/status`, statusData);
    return res.data;
  },
  deleteAgreement: async (id) => {
    const res = await api.delete(`/agreements/${id}`);
    return res.data;
  },
};

export const rentDueAPI = {
  getRentDue: async (params = {}) => {
    const res = await api.get('/rent-due', { params });
    return res.data;
  },
  getRentDueSummary: async (params = {}) => {
    const res = await api.get('/rent-due/summary', { params });
    return res.data;
  },
  generateRentDue: async (data) => {
    const res = await api.post('/rent-due/generate', data);
    return res.data;
  },
  getRentDueById: async (id) => {
    const res = await api.get(`/rent-due/${id}`);
    return res.data;
  },
};

export const transactionsAPI = {
  recordVoucher: async (voucherData) => {
    const res = await api.post('/transactions/voucher', voucherData);
    return res.data;
  },
  getMyEntries: async () => {
    const res = await api.get('/transactions/my-entries');
    return res.data;
  },
  suggestVoucherNo: async (arg) => {
    const params = typeof arg === 'string' ? (arg.includes('-') && arg.length <= 7 ? { month: arg } : { date: arg }) : (arg || {});
    const res = await api.get('/transactions/suggest-vn', { params });
    return res.data;
  },
  updatePending: async (id, data) => {
    const res = await api.put(`/transactions/${id}`, data);
    return res.data;
  },
  deleteTransaction: async (id) => {
    const res = await api.delete(`/transactions/${id}`);
    return res.data;
  },
};

export const rentAPI = {
  collectRent: async (data) => {
    const res = await api.post('/rent/collect', data);
    return res.data;
  },
  getPlazaUnits: async (propertyId, month) => {
    const params = month ? { month } : {};
    const res = await api.get(`/rent/plaza-units/${propertyId}`, { params });
    return res.data;
  },
};

export const rentReceivedAPI = {
  getRentReceipts: async (params = {}) => {
    const res = await api.get('/rent-received', { params });
    return res.data;
  },
  getRentReceiptById: async (id) => {
    const res = await api.get(`/rent-received/${id}`);
    return res.data;
  },
  recordRentReceived: async (data) => {
    const res = await api.post('/rent-received', data);
    return res.data;
  },
  getSummary: async (params = {}) => {
    const res = await api.get('/rent-received/summary', { params });
    return res.data;
  },
  getPropertySummary: async (params = {}) => {
    const res = await api.get('/rent-received/property-summary', { params });
    return res.data;
  },
  getAccountSummary: async (params = {}) => {
    const res = await api.get('/rent-received/account-summary', { params });
    return res.data;
  },
  getTenantActiveLease: async (tenantId, params = {}) => {
    const res = await api.get(`/rent-received/tenant-lease/${tenantId}`, { params });
    return res.data;
  },
  reverseReceipt: async (id, data = {}) => {
    const res = await api.patch(`/rent-received/${id}/reverse`, data);
    return res.data;
  },
};

export const vouchersAPI = {
  getAllTransactions: async (params = {}) => {
    const res = await api.get('/vouchers/transactions', { params });
    return res.data;
  },
  getVoucherById: async (id) => {
    const res = await api.get(`/vouchers/${id}`);
    return res.data;
  },
  getVoucherByNumber: async (voucherNo) => {
    const res = await api.get(`/vouchers/number/${voucherNo}`);
    return res.data;
  },
  createVoucher: async (data) => {
    const res = await api.post('/vouchers', data);
    return res.data;
  },
  suggestNextVoucherNo: async () => {
    const res = await api.get('/vouchers/suggest-vn');
    return res.data;
  },
  reverseVoucher: async (id, data = {}) => {
    const res = await api.patch(`/vouchers/${id}/reverse`, data);
    return res.data;
  },
  syncLegacy: async () => {
    const res = await api.post('/vouchers/sync-legacy');
    return res.data;
  },
  getPrintDetail: async (id) => {
    const res = await api.get(`/vouchers/print-detail/${id}`);
    return res.data;
  },
  downloadSingleVoucherPDF: async (id, voucherNo) => {
    const res = await api.get(`/vouchers/download-pdf/${id}`, {
      responseType: 'blob',
    });
    const blob = new Blob([res.data], { type: 'application/pdf' });
    const downloadUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = `Voucher_${voucherNo || id}.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(downloadUrl);
    return true;
  },
  printSingleVoucherPDF: async (id) => {
    const res = await api.get(`/vouchers/download-pdf/${id}`, {
      responseType: 'blob',
    });
    const blob = new Blob([res.data], { type: 'application/pdf' });
    const blobUrl = window.URL.createObjectURL(blob);

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.visibility = 'hidden';
    iframe.src = blobUrl;

    document.body.appendChild(iframe);

    return new Promise((resolve) => {
      iframe.onload = () => {
        setTimeout(() => {
          try {
            iframe.contentWindow.focus();
            iframe.contentWindow.print();
          } catch (e) {
            console.error('Iframe print failed, falling back to window.open:', e);
            window.open(blobUrl, '_blank');
          }
          setTimeout(() => {
            if (document.body.contains(iframe)) {
              document.body.removeChild(iframe);
            }
            window.URL.revokeObjectURL(blobUrl);
            resolve(true);
          }, 60000);
        }, 500);
      };
    });
  },
};

export const accountsAPI = {
  getAccounts: async (params = {}) => {
    const res = await api.get('/accounts', { params });
    return res.data;
  },
  getAccountById: async (id) => {
    const res = await api.get(`/accounts/${id}`);
    return res.data;
  },
  createAccount: async (data) => {
    const res = await api.post('/accounts', data);
    return res.data;
  },
  updateAccount: async (id, data) => {
    const res = await api.put(`/accounts/${id}`, data);
    return res.data;
  },
  toggleAccountStatus: async (id) => {
    const res = await api.patch(`/accounts/${id}/status`);
    return res.data;
  },
  getAccountLedger: async (id, params = {}) => {
    const res = await api.get(`/accounts/${id}/ledger`, { params });
    return res.data;
  },
  getMonthlySummary: async (params = {}) => {
    const res = await api.get('/accounts/monthly-summary', { params });
    return res.data;
  },
  getActiveSummary: async (force = false) => {
    return getCachedOrFetch('active-summary', 30000, async () => {
      const res = await api.get('/accounts/active-summary');
      return res.data;
    }, force);
  },
  getCategories: async (force = false) => {
    return getCachedOrFetch('categories-list', 60000, async () => {
      const res = await api.get('/accounts/categories-list');
      return res.data;
    }, force);
  },
  createCategory: async (data) => {
    const res = await api.post('/accounts/categories', data);
    invalidateCacheKey('categories-list');
    return res.data;
  },
  updateCategory: async (id, data) => {
    const res = await api.patch(`/accounts/categories/${id}`, data);
    invalidateCacheKey('categories-list');
    return res.data;
  },
  deleteCategory: async (id) => {
    const res = await api.delete(`/accounts/categories/${id}`);
    invalidateCacheKey('categories-list');
    return res.data;
  },
  getProperties: async (force = false) => {
    return getCachedOrFetch('properties-list', 60000, async () => {
      const res = await api.get('/accounts/properties-list');
      return res.data;
    }, force);
  },
  recalculateBalances: async () => {
    const res = await api.post('/accounts/recalculate-balances');
    invalidateCacheKey('active-summary');
    return res.data;
  },
};

export const transfersAPI = {
  getTransfers: async (params = {}) => {
    const res = await api.get('/transfers', { params });
    return res.data;
  },
  getTransferById: async (id) => {
    const res = await api.get(`/transfers/${id}`);
    return res.data;
  },
  executeTransfer: async (data) => {
    const res = await api.post('/transfers', data);
    return res.data;
  },
};

export const adminAPI = {
  getFinancialAtAGlance: async (month) => {
    const params = month ? { month } : {};
    const res = await api.get('/admin/financial-at-a-glance', { params });
    return res.data;
  },
  getMasterLedger: async (params = {}) => {
    const res = await api.get('/admin/master-ledger', { params });
    return res.data;
  },
  verifyTransaction: async (id) => {
    const res = await api.patch(`/admin/transactions/${id}/verify`);
    return res.data;
  },
  updateTransaction: async (id, data) => {
    const res = await api.put(`/admin/transactions/${id}`, data);
    return res.data;
  },
  deleteTransaction: async (id) => {
    const res = await api.delete(`/admin/transactions/${id}`);
    return res.data;
  },
  getRentalIncomeSummary: async (month) => {
    const params = month ? { month } : {};
    const res = await api.get('/admin/rental-income-summary', { params });
    return res.data;
  },
  getAccountReconciliation: async (accountId, month) => {
    const params = month ? { month } : {};
    const res = await api.get(`/admin/reconcile/account-statement/${accountId}`, { params });
    return res.data;
  },
  getHeadWiseExpenses: async (month) => {
    const params = month ? { month } : {};
    const res = await api.get('/admin/head-wise-summary', { params });
    return res.data;
  },
  // Database Backup & Restore System
  createBackup: async (data) => {
    const res = await api.post('/admin/backups/create', data);
    return res.data;
  },
  getBackupHistory: async () => {
    const res = await api.get('/admin/backups/history');
    return res.data;
  },
  downloadBackup: async (id, filename) => {
    const res = await api.get(`/admin/backups/download/${id}`, {
      responseType: 'blob',
    });
    const blob = new Blob([res.data], { type: 'application/zip' });
    const downloadUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = filename || `PixxTechnologies_Backup_${id}.zip`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(downloadUrl);
    return true;
  },
  validateBackup: async (file) => {
    const formData = new FormData();
    formData.append('backupFile', file);
    const res = await api.post('/admin/backups/validate', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return res.data;
  },
  restoreBackup: async (file, { mode = 'merge', updateExisting = false, confirmation = '' }) => {
    const formData = new FormData();
    formData.append('backupFile', file);
    formData.append('mode', mode);
    formData.append('updateExisting', String(updateExisting));
    formData.append('confirmation', confirmation);
    const res = await api.post('/admin/backups/restore', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return res.data;
  },
};

export const reportsAPI = {
  downloadFundsReportPDF: async (month) => {
    const params = month ? { month } : {};
    let res;
    try {
      res = await api.get('/reports/funds-management-pdf', {
        params,
        responseType: 'blob', // Important for handling binary PDF stream
      });
    } catch (error) {
      const responseData = error?.response?.data;
      if (typeof Blob !== 'undefined' && responseData instanceof Blob) {
        const responseText = await responseData.text();
        let message = error.message;
        try {
          const errorBody = JSON.parse(responseText);
          message = errorBody?.error || errorBody?.message || message;
        } catch (parseError) {
          if (!(parseError instanceof SyntaxError)) throw parseError;
        }
        throw new Error(message);
      }
      throw error;
    }

    // Create a Blob URL and trigger automatic browser file download
    const blob = new Blob([res.data], { type: 'application/pdf' });
    const downloadUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = `Pixx_Technologies_Funds_Report_${month || 'August-2026'}.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(downloadUrl);
    return true;
  },
};

export const otherIncomeAPI = {
  getHeads: async (params = {}, force = false) => {
    const hasParams = Object.keys(params).length > 0;
    if (hasParams) {
      const res = await api.get('/other-income/heads', { params });
      return res.data;
    }
    return getCachedOrFetch('other-income-heads', 60000, async () => {
      const res = await api.get('/other-income/heads');
      return res.data;
    }, force);
  },
  createHead: async (data) => {
    const res = await api.post('/other-income/heads', data);
    invalidateCacheKey('other-income-heads');
    return res.data;
  },
  updateHead: async (id, data) => {
    const res = await api.put(`/other-income/heads/${id}`, data);
    invalidateCacheKey('other-income-heads');
    return res.data;
  },
  deleteHead: async (id) => {
    const res = await api.delete(`/other-income/heads/${id}`);
    invalidateCacheKey('other-income-heads');
    return res.data;
  },
  getAll: async (params = {}) => {
    const res = await api.get('/other-income', { params });
    return res.data;
  },
  getById: async (id) => {
    const res = await api.get(`/other-income/${id}`);
    return res.data;
  },
  record: async (data) => {
    const res = await api.post('/other-income', data);
    return res.data;
  },
  getMonthlySummary: async (params = {}) => {
    const res = await api.get('/other-income/monthly-summary', { params });
    return res.data;
  },
  reverse: async (id, data = {}) => {
    const res = await api.post(`/other-income/${id}/reverse`, data);
    return res.data;
  },
};

// Financial Reports, Ledgers, Summaries & Exports
export const financialReportsAPI = {
  getMonthlySummary: async (month) => {
    const params = month ? { month } : {};
    const res = await api.get('/reports/monthly-financial-summary', { params });
    return res.data;
  },
  getAccountLedger: async (accountId, params = {}) => {
    const res = await api.get(`/reports/account-ledger/${accountId}`, { params });
    return res.data;
  },
  getExpenseSummary: async (params = {}) => {
    const res = await api.get('/reports/expense-summary', { params });
    return res.data;
  },
  getPropertyExpense: async (params = {}) => {
    const res = await api.get('/reports/property-expense', { params });
    return res.data;
  },
  getAllTransactions: async (params = {}) => {
    const res = await api.get('/reports/all-transactions', { params });
    return res.data;
  },
  getReconciliation: async (params = {}) => {
    const res = await api.get('/reports/reconciliation', { params });
    return res.data;
  },
  downloadPDF: async (month) => {
    const params = month ? { month } : {};
    let res;
    try {
      res = await api.get('/reports/funds-management-pdf', {
        params,
        responseType: 'blob',
      });
    } catch (error) {
      const responseData = error?.response?.data;
      if (typeof Blob !== 'undefined' && responseData instanceof Blob) {
        const responseText = await responseData.text();
        let message = responseText || error.message;
        try {
          const errorBody = JSON.parse(responseText);
          message = errorBody?.error || errorBody?.message || message;
        } catch (parseError) {
          if (!(parseError instanceof SyntaxError)) throw parseError;
        }
        throw new Error(message);
      }
      throw error;
    }
    const blob = new Blob([res.data], { type: 'application/pdf' });
    const downloadUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = `Pixx_Technologies_Funds_Report_${month || 'Monthly'}.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(downloadUrl);
    return true;
  },
  downloadExcel: async (params = {}) => {
    const res = await api.get('/reports/export/excel', {
      params,
      responseType: 'blob',
    });
    const type = params.type || 'report';
    const period = params.month || 'All';
    const blob = new Blob([res.data], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const downloadUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = `Pixx_${type}_${period}.xlsx`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(downloadUrl);
    return true;
  },
  downloadCSV: async (params = {}) => {
    const res = await api.get('/reports/export/csv', {
      params,
      responseType: 'blob',
    });
    const type = params.type || 'report';
    const period = params.month || 'All';
    const blob = new Blob([res.data], { type: 'text/csv;charset=utf-8;' });
    const downloadUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = `Pixx_${type}_${period}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(downloadUrl);
    return true;
  },
};

// Monthly Report Lifecycle, Status & Audit
export const monthlyReportsAPI = {
  getReports: async () => {
    const res = await api.get('/monthly-reports');
    return res.data;
  },
  getReportByMonth: async (month) => {
    const res = await api.get(`/monthly-reports/${month}`);
    return res.data;
  },
  generateReport: async (data) => {
    const res = await api.post('/monthly-reports/generate', data);
    return res.data;
  },
  resetReport: async (month) => {
    const res = await api.post(`/monthly-reports/${month}/reset`);
    return res.data;
  },
  validateReconciliation: async (month) => {
    const res = await api.get(`/monthly-reports/${month}/validate`);
    return res.data;
  },
  updateStatus: async (month, data) => {
    const res = await api.patch(`/monthly-reports/${month}/status`, data);
    return res.data;
  },
};

// Bank Statement Attachments API
export const bankStatementsAPI = {
  getStatements: async (month) => {
    const res = await api.get(`/bank-statements/${month}`);
    return res.data;
  },
  uploadStatements: async (month, formData) => {
    const res = await api.post(`/bank-statements/${month}/upload`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return res.data;
  },
  deleteStatement: async (id, fileId) => {
    const params = fileId ? { fileId } : {};
    const res = await api.delete(`/bank-statements/${id}`, { params });
    return res.data;
  },
  getPreviewUrl: (id, fileId) => {
    return `/api/bank-statements/${id}/files/${fileId}`;
  },
  getStatementFile: async (id, fileId) => {
    const res = await api.get(`/bank-statements/${id}/files/${fileId}`, { responseType: 'blob' });
    return res.data;
  },
};

// Verification & Temporary Pending Entries API (Sarfraz -> Khurshid Anwar -> Central Ledger)
export const verificationAPI = {
  getPending: async (params = {}) => {
    const res = await api.get('/verification/pending', { params });
    return res.data;
  },
  getSummary: async (config = {}) => {
    const res = await api.get('/verification/summary', config);
    return res.data;
  },
  getMySubmissions: async () => {
    const res = await api.get('/verification/my-submissions');
    return res.data;
  },
  getEntryById: async (id) => {
    const res = await api.get(`/verification/${id}`);
    return res.data;
  },
  submitPending: async (data) => {
    const res = await api.post('/verification/submit', data);
    return res.data;
  },
  updatePending: async (id, data) => {
    const res = await api.put(`/verification/${id}`, data);
    return res.data;
  },
  verifyEntry: async (id) => {
    const res = await api.post(`/verification/${id}/verify`);
    return res.data;
  },
  unverifyEntry: async (id) => {
    const res = await api.post(`/verification/${id}/unverify`);
    return res.data;
  },
  rejectEntry: async (id, reason = '') => {
    const res = await api.post(`/verification/${id}/reject`, { rejectionReason: reason });
    return res.data;
  },
  deletePending: async (id) => {
    const res = await api.delete(`/verification/${id}`);
    return res.data;
  },
  downloadReceiptEvidencePDF: async (id, voucherNo) => {
    const res = await api.get(`/verification/${id}/receipt-pdf`, {
      responseType: 'blob',
    });
    const blob = new Blob([res.data], { type: 'application/pdf' });
    const downloadUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = `Voucher_${voucherNo || id}_Receipt_Evidence.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(downloadUrl);
    return true;
  },
  downloadAllReceiptEvidencePDF: async (params = {}) => {
    let res;
    try {
      res = await api.get('/verification/receipt-evidence-pdf', {
        params,
        responseType: 'blob',
      });
    } catch (error) {
      const responseData = error.response?.data;
      if (responseData instanceof Blob) {
        try {
          const payload = JSON.parse(await responseData.text());
          error.message = payload.message || error.message;
        } catch {
          // Keep the original request error when the response is not JSON.
        }
      }
      throw error;
    }

    const label = params.month || (params.status ? `Queue_${params.status}` : `Transactions_${new Date().toISOString().slice(0, 10)}`);
    const blob = new Blob([res.data], { type: 'application/pdf' });
    const downloadUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = `All_Vouchers_Receipt_Evidence_${label}.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => window.URL.revokeObjectURL(downloadUrl), 1000);
    return true;
  },
  downloadAllReceiptEvidenceZIP: async (params = {}) => {
    let res;
    try {
      res = await api.get('/verification/receipt-evidence-zip', {
        params,
        responseType: 'blob',
      });
    } catch (error) {
      const responseData = error.response?.data;
      if (responseData instanceof Blob) {
        try {
          const payload = JSON.parse(await responseData.text());
          error.message = payload.message || error.message;
        } catch {
          // Keep the original request error when the response is not JSON.
        }
      }
      throw error;
    }

    const label = params.month || (params.status ? `Queue_${params.status}` : `Transactions_${new Date().toISOString().slice(0, 10)}`);
    const blob = new Blob([res.data], { type: 'application/zip' });
    const downloadUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = `All_Vouchers_Receipt_Evidence_${label}.zip`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => window.URL.revokeObjectURL(downloadUrl), 1000);
    return true;
  },
  printReceiptEvidencePDF: async (id) => {
    const res = await api.get(`/verification/${id}/receipt-pdf`, {
      responseType: 'blob',
    });
    const blob = new Blob([res.data], { type: 'application/pdf' });
    const blobUrl = window.URL.createObjectURL(blob);

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.src = blobUrl;
    document.body.appendChild(iframe);

    iframe.onload = () => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      setTimeout(() => {
        iframe.remove();
        window.URL.revokeObjectURL(blobUrl);
      }, 60000);
    };
    return true;
  },
};


// Central Ledger API
export const ledgersAPI = {
  getEntities: async (type) => {
    const params = type ? { type } : {};
    const res = await api.get('/ledgers/entities', { params });
    return res.data;
  },
  queryLedger: async (params = {}) => {
    const res = await api.get('/ledgers/query', { params });
    return res.data;
  },
  downloadLedgerPDF: async (params = {}, fallbackFilename) => {
    const res = await api.get('/ledgers/download-pdf', {
      params,
      responseType: 'blob',
    });
    const blob = new Blob([res.data], { type: 'application/pdf' });
    const downloadUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = fallbackFilename || 'Pixx_Technologies_Ledger_Statement.pdf';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(downloadUrl);
    return true;
  },
  downloadAllTransactionsPDF: async (params = {}, fallbackFilename) => {
    const res = await api.get('/ledgers/download-all-transactions-pdf', {
      params,
      responseType: 'blob',
    });
    const blob = new Blob([res.data], { type: 'application/pdf' });
    const downloadUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = fallbackFilename || 'Pixx_Technologies_Central_Ledger.pdf';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(downloadUrl);
    return true;
  },
};


// Staff Management API
export const staffAPI = {
  getEmployees: async (params = {}) => {
    const res = await api.get('/staff/employees', { params });
    return res.data;
  },
  getEmployeeById: async (id) => {
    const res = await api.get(`/staff/employees/${id}`);
    return res.data;
  },
  createEmployee: async (data) => {
    const res = await api.post('/staff/employees', data);
    return res.data;
  },
  updateEmployee: async (id, data) => {
    const res = await api.put(`/staff/employees/${id}`, data);
    return res.data;
  },
  deleteEmployee: async (id) => {
    const res = await api.delete(`/staff/employees/${id}`);
    return res.data;
  },
  recordLoan: async (id, data) => {
    const res = await api.post(`/staff/employees/${id}/loan`, data);
    return res.data;
  },
  getLoanLedger: async (params = {}) => {
    const res = await api.get('/staff/loan-ledger', { params });
    return res.data;
  },
  getLoans: async (params = {}) => {
    const res = await api.get('/staff/loans', { params });
    return res.data;
  },
  getDashboardStats: async () => {
    const res = await api.get('/staff/dashboard');
    return res.data;
  },
  getLocations: async () => {
    const res = await api.get('/staff/locations');
    return res.data;
  },
  createLocation: async (data) => {
    const res = await api.post('/staff/locations', data);
    return res.data;
  },
  getDesignations: async () => {
    const res = await api.get('/staff/designations');
    return res.data;
  },
  createDesignation: async (data) => {
    const res = await api.post('/staff/designations', data);
    return res.data;
  },
  getSettings: async () => {
    const res = await api.get('/staff/settings');
    return res.data;
  },
  updateSettings: async (data) => {
    const res = await api.put('/staff/settings', data);
    return res.data;
  },
  getAuditLogs: async () => {
    const res = await api.get('/staff/audit-logs');
    return res.data;
  },
  getLoans: async (params = {}) => {
    const res = await api.get('/staff/loans', { params });
    return res.data;
  },
  getLeaves: async (params = {}) => {
    const res = await api.get('/staff/leaves', { params });
    return res.data;
  },
  createLeave: async (data) => {
    const res = await api.post('/staff/leaves', data);
    return res.data;
  },
  updateLeaveStatus: async (id, data) => {
    const res = await api.put(`/staff/leaves/${id}/status`, data);
    return res.data;
  },
};

// Attendance API
export const attendanceAPI = {
  getDailyAttendance: async (params = {}) => {
    const res = await api.get('/staff/attendance/daily', { params });
    return res.data;
  },
  markAttendance: async (data) => {
    const res = await api.post('/staff/attendance/mark', data);
    return res.data;
  },
  bulkMarkAttendance: async (data) => {
    const res = await api.post('/staff/attendance/bulk-mark', data);
    return res.data;
  },
  getMonthlyAttendanceSummary: async (params = {}) => {
    const res = await api.get('/staff/attendance/monthly-summary', { params });
    return res.data;
  },
};

// Office attendance taking (mobile screen for ATTENDANCE_TAKER)
const fetchAttendanceTakerPdfBlob = async ({ office, date }) => {
  try {
    const res = await api.get('/staff/attendance/taker/pdf', { params: { office, date }, responseType: 'blob' });
    return new Blob([res.data], { type: 'application/pdf' });
  } catch (error) {
    const data = error?.response?.data;
    if (typeof Blob !== 'undefined' && data instanceof Blob) {
      let message = error.message;
      try {
        message = JSON.parse(await data.text())?.message || message;
      } catch {
        // keep the original message
      }
      throw new Error(message);
    }
    throw error;
  }
};

export const attendanceTakerAPI = {
  getSheet: async ({ office, date } = {}) => {
    const res = await api.get('/staff/attendance/taker/sheet', { params: { office, date } });
    return res.data;
  },
  mark: async ({ office, employeeId, action, arrivalTime, departureTime, date }) => {
    const res = await api.post('/staff/attendance/taker/mark', { office, employeeId, action, arrivalTime, departureTime, date });
    return res.data;
  },
  fetchPdfBlob: fetchAttendanceTakerPdfBlob,
  downloadPdf: async ({ office, date, fileName }) => {
    const pdfBlob = await fetchAttendanceTakerPdfBlob({ office, date });
    const blobUrl = window.URL.createObjectURL(pdfBlob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = fileName || `Attendance_${office}_${date}.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => window.URL.revokeObjectURL(blobUrl), 60000);
  },
  getReminder: async () => {
    const res = await api.get('/staff/attendance/taker/reminder', { silentLoading: true });
    return res.data;
  },
  updateReminder: async (payload) => {
    const res = await api.put('/staff/attendance/taker/reminder', payload);
    return res.data;
  },
};

export const getFullApiUrl = (endpointPath) => {
  const token = localStorage.getItem('token');
  const cleanPath = endpointPath.startsWith('/') ? endpointPath : `/${endpointPath}`;
  let fullUrl = '';

  if (apiBaseURL.startsWith('http://') || apiBaseURL.startsWith('https://')) {
    const base = apiBaseURL.endsWith('/') ? apiBaseURL.slice(0, -1) : apiBaseURL;
    fullUrl = `${base}${cleanPath}`;
  } else {
    const origin = window.location.origin;
    const base = apiBaseURL.endsWith('/') ? apiBaseURL.slice(0, -1) : apiBaseURL;
    fullUrl = `${origin}${base}${cleanPath}`;
  }

  const separator = fullUrl.includes('?') ? '&' : '?';
  return `${fullUrl}${separator}token=${encodeURIComponent(token || '')}`;
};

// Payroll API
const parseBlobApiError = async (error) => {
  const responseData = error.response?.data;
  if (responseData instanceof Blob) {
    try {
      const payload = JSON.parse(await responseData.text());
      error.message = payload.message || error.message;
    } catch {
      // Keep the original request error when the response is not JSON.
    }
  }
  return error;
};

export const payrollAPI = {
  getMonthlyPayroll: async (params = {}) => {
    const res = await api.get('/staff/payroll', { params });
    return res.data;
  },
  savePayroll: async (data) => {
    const res = await api.post('/staff/payroll/save', data);
    return res.data;
  },
  paySingleSalary: async (data) => {
    const res = await api.post('/staff/payroll/pay-single', data);
    return res.data;
  },
  payBulkSalary: async (data) => {
    const res = await api.post('/staff/payroll/pay-bulk', data);
    return res.data;
  },
  reverseSalaryPayment: async (data) => {
    const res = await api.post('/staff/payroll/reverse', data);
    return res.data;
  },
  getSalaryReconciliation: async (params = {}) => {
    const res = await api.get('/staff/payroll/reconciliation', { params });
    return res.data;
  },
  getEmployeeLedger: async (employeeId, params = {}) => {
    const res = await api.get(`/staff/payroll/employee-ledger/${employeeId}`, { params });
    return res.data;
  },
  downloadSalarySheetExcelUrl: (month) => {
    return getFullApiUrl(`/staff/payroll/excel?month=${encodeURIComponent(month)}`);
  },
  downloadSalarySlipPDFUrl: (employeeId, month) => {
    return getFullApiUrl(`/staff/payroll/slip/${employeeId}/pdf?month=${encodeURIComponent(month)}`);
  },
  downloadSalarySlipPDF: async (employeeId, month, employeeName = 'Employee', params = {}) => {
    const res = await api.get(`/staff/payroll/slip/${employeeId}/pdf`, {
      params: { month, ...params },
      responseType: 'blob',
    });
    const blob = new Blob([res.data], { type: 'application/pdf' });
    const downloadUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    const cleanName = (employeeName || 'Employee').replace(/\s+/g, '_');
    link.download = `Salary_Slip_${cleanName}_${month}.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(downloadUrl);
    return true;
  },
  printSalarySlipPDF: async (employeeId, month, params = {}) => {
    const res = await api.get(`/staff/payroll/slip/${employeeId}/pdf`, {
      params: { month, ...params },
      responseType: 'blob',
    });

    // Detect JSON error blob
    const contentType = res.headers['content-type'] || '';
    if (contentType.includes('application/json') || !contentType.includes('application/pdf')) {
      const text = await res.data.text();
      let msg = 'PDF generation failed on the server.';
      try { msg = JSON.parse(text).message || msg; } catch (_) {}
      throw new Error(msg);
    }

    const blob = new Blob([res.data], { type: 'application/pdf' });
    const blobUrl = window.URL.createObjectURL(blob);

    // Open in new tab — user can print from the browser's built-in PDF viewer
    const newTab = window.open(blobUrl, '_blank');
    if (!newTab) {
      // Popup blocked — fallback: trigger download with print-hint name
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = `Salary_Slip_Print_${month}.pdf`;
      link.click();
    } else {
      // Auto-trigger print after PDF loads
      newTab.addEventListener('load', () => {
        setTimeout(() => {
          try { newTab.print(); } catch (e) { /* user can print manually */ }
        }, 800);
      });
    }

    // Cleanup blob URL after delay
    setTimeout(() => window.URL.revokeObjectURL(blobUrl), 30000);
    return true;
  },
  downloadMonthlySalarySheetPDF: async (month = '2026-08') => {
    const res = await api.get('/staff/payroll/monthly-sheet-pdf', {
      params: { month },
      responseType: 'blob',
    });

    // Check if backend returned an error JSON instead of a real PDF
    const contentType = res.headers['content-type'] || '';
    if (contentType.includes('application/json') || !contentType.includes('application/pdf')) {
      // Read the error message from the blob
      const text = await res.data.text();
      let msg = 'PDF generation failed on the server.';
      try { msg = JSON.parse(text).message || msg; } catch (_) {}
      throw new Error(msg);
    }

    const blob = new Blob([res.data], { type: 'application/pdf' });
    const downloadUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = `Monthly_Salary_Sheet_${month}.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(downloadUrl);
    return true;
  },
  printMonthlySalarySheetPDF: async (month = '2026-08') => {
    const res = await api.get('/staff/payroll/monthly-sheet-pdf', {
      params: { month },
      responseType: 'blob',
    });

    // Check if backend returned an error JSON instead of a real PDF
    const contentType = res.headers['content-type'] || '';
    if (contentType.includes('application/json') || !contentType.includes('application/pdf')) {
      const text = await res.data.text();
      let msg = 'PDF generation failed on the server.';
      try { msg = JSON.parse(text).message || msg; } catch (_) {}
      throw new Error(msg);
    }

    const blob = new Blob([res.data], { type: 'application/pdf' });
    const blobUrl = window.URL.createObjectURL(blob);

    // Open PDF in new tab — triggers browser's native PDF viewer with print option
    const newTab = window.open(blobUrl, '_blank');
    if (!newTab) {
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = `Monthly_Salary_Sheet_${month}.pdf`;
      link.click();
    } else {
      newTab.addEventListener('load', () => {
        setTimeout(() => {
          try { newTab.print(); } catch (e) { /* user can print manually */ }
        }, 800);
      });
    }

    setTimeout(() => window.URL.revokeObjectURL(blobUrl), 30000);
    return true;
  },
  getPendingSalaryBossReport: async (params = {}, data = null) => {
    if (data || params.payrollRecords) {
      const res = await api.post('/staff/payroll/boss-pending-report', data || params, { params });
      return res.data;
    }
    const res = await api.get('/staff/payroll/boss-pending-report', { params });
    return res.data;
  },
  downloadPendingSalaryBossReportPDF: async (month, params = {}, data = null) => {
    let res;
    try {
      if (data || params.payrollRecords) {
        res = await api.post('/staff/payroll/boss-pending-report-pdf', data || { month, ...params }, {
          params: { month, ...params },
          responseType: 'blob',
        });
      } else {
        res = await api.get('/staff/payroll/boss-pending-report-pdf', {
          params: { month, ...params },
          responseType: 'blob',
        });
      }
    } catch (error) {
      throw await parseBlobApiError(error);
    }

    const contentType = res.headers['content-type'] || '';
    if (contentType.includes('application/json') || !contentType.includes('application/pdf')) {
      const text = await res.data.text();
      let msg = 'PDF generation failed on the server.';
      try { msg = JSON.parse(text).message || msg; } catch (_) {}
      throw new Error(msg);
    }

    const blob = new Blob([res.data], { type: 'application/pdf' });
    const downloadUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = `Pending_Salary_Report_Boss_${month}.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(downloadUrl);
    return true;
  },
  printPendingSalaryBossReportPDF: async (month, params = {}, data = null) => {
    let res;
    try {
      if (data || params.payrollRecords) {
        res = await api.post('/staff/payroll/boss-pending-report-pdf', data || { month, ...params }, {
          params: { month, ...params },
          responseType: 'blob',
        });
      } else {
        res = await api.get('/staff/payroll/boss-pending-report-pdf', {
          params: { month, ...params },
          responseType: 'blob',
        });
      }
    } catch (error) {
      throw await parseBlobApiError(error);
    }

    const contentType = res.headers['content-type'] || '';
    if (contentType.includes('application/json') || !contentType.includes('application/pdf')) {
      const text = await res.data.text();
      let msg = 'PDF generation failed on the server.';
      try { msg = JSON.parse(text).message || msg; } catch (_) {}
      throw new Error(msg);
    }

    const blob = new Blob([res.data], { type: 'application/pdf' });
    const blobUrl = window.URL.createObjectURL(blob);

    const newTab = window.open(blobUrl, '_blank');
    if (!newTab) {
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = `Pending_Salary_Report_Boss_${month}.pdf`;
      link.click();
    } else {
      newTab.addEventListener('load', () => {
        setTimeout(() => {
          try { newTab.print(); } catch (e) { /* user can print manually */ }
        }, 800);
      });
    }

    setTimeout(() => window.URL.revokeObjectURL(blobUrl), 30000);
    return true;
  },
};

export const aiAPI = {
  enhanceNarration: async (text, context = {}) => {
    const res = await api.post('/ai/enhance-narration', { text, context });
    return res.data;
  },
  chat: async (message, history = [], signal, context = {}) => {
    const res = await api.post('/ai/chat', { message, history, ...context }, { signal, timeout: 90000 });
    return res.data;
  },
  confirmAction: async (actionId) => {
    const res = await api.post('/ai/confirm-action', { actionId });
    return res.data;
  },
  cancelAction: async (actionId) => {
    const res = await api.post('/ai/cancel-action', { actionId });
    return res.data;
  },
  downloadReport: async (downloadUrl) => {
    if (!downloadUrl) throw new Error('Download URL is required.');
    // Handle absolute URLs directly
    if (/^https?:\/\//i.test(downloadUrl)) {
      const res = await api.get(downloadUrl, { responseType: 'blob' });
      return res.data;
    }
    // Strip leading /api/ so axios doesn't duplicate into /api/api/...
    const cleanPath = downloadUrl.replace(/^\/?api\/?/i, '');
    const res = await api.get(cleanPath, { responseType: 'blob' });
    return res.data;
  },
  getStatus: async () => {
    const res = await api.get('/ai/status');
    return res.data;
  },
};

export const systemAPI = {
  getVersion: async () => (await api.get('/system/version', { silentLoading: true })).data,
  getHistory: async () => (await api.get('/system/history')).data,
  publishUpdate: async (payload) => (await api.post('/system/publish-update', payload)).data,
  toggleUpdate: async (id) => (await api.patch(`/system/update/${id}/toggle`)).data,
};

export default api;
