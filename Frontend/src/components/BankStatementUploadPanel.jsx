import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileDown, FileText, Paperclip, Upload } from 'lucide-react';
import { bankStatementsAPI } from '../services/api.js';
import { DuroodLoader } from './DuroodLoader.jsx';
import { DUROOD_SHARIF_TEXT } from '../utils/loadingTracker.js';

const currentMonth = () => new Date().toISOString().slice(0, 7);

export function BankStatementUploadPanel() {
  const [month, setMonth] = useState(currentMonth);
  const [statementData, setStatementData] = useState({ accounts: [], totalStatementsAttached: 0 });
  const [accountId, setAccountId] = useState('');
  const [notes, setNotes] = useState('');
  const [files, setFiles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const fetchStatements = useCallback(async () => {
    try {
      const response = await bankStatementsAPI.getStatements(month);
      if (response?.success) {
        setStatementData(response);
      } else {
        setError(response?.message || 'Failed to load bank statements.');
      }
    } catch (err) {
      setError(err?.response?.data?.message || err.message || 'Failed to load bank statements.');
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => {
    fetchStatements();
  }, [fetchStatements]);

  const accounts = (statementData.accounts || []).filter(
    (account) => account.type === 'BANK' || account.type === 'CASH'
  );
  const selectedAccount = accounts.find((account) => String(account._id) === String(accountId));

  const handleUpload = async (event) => {
    event.preventDefault();
    if (!accountId || files.length === 0) {
      setError('Select a bank or cash account and at least one statement file.');
      return;
    }

    setUploading(true);
    setError('');
    setSuccess('');
    try {
      const formData = new FormData();
      formData.append('accountId', accountId);
      if (notes.trim()) formData.append('notes', notes.trim());
      files.forEach((file) => formData.append('statementFiles', file));

      const response = await bankStatementsAPI.uploadStatements(month, formData);
      if (!response?.success) {
        setError(response?.message || 'Failed to upload bank statements.');
        return;
      }

      setSuccess(response.message || 'Bank statement uploaded successfully.');
      setFiles([]);
      setNotes('');
      await fetchStatements();
    } catch (err) {
      setError(err?.response?.data?.message || err.message || 'Failed to upload bank statements.');
    } finally {
      setUploading(false);
    }
  };

  const handleDownload = async (attachmentId, file) => {
    setError('');
    try {
      const blob = await bankStatementsAPI.getStatementFile(attachmentId, file._id);
      const objectUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = file.fileName || file.originalName || 'bank-statement';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => window.URL.revokeObjectURL(objectUrl), 60000);
    } catch (err) {
      setError(err?.response?.data?.message || err.message || 'Failed to download the statement file.');
    }
  };

  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
            <Paperclip size={17} className="text-indigo-600" />
            Bank Statement Attachments
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            Upload PDF statements or image scans and attach them to a bank or cash account for the selected month.
          </p>
        </div>
        <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
          Statement month
          <input
            type="month"
            value={month}
            onChange={(event) => {
              setLoading(true);
              setMonth(event.target.value);
              setError('');
              setSuccess('');
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
          />
        </label>
      </div>

      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
          <AlertTriangle size={15} className="shrink-0" />
          {error}
        </div>
      )}
      {success && (
        <div role="status" className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
          <CheckCircle2 size={15} className="shrink-0" />
          {success}
        </div>
      )}

      <form onSubmit={handleUpload} className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs font-semibold text-slate-700">
            Bank / cash account
            <select
              value={accountId}
              onChange={(event) => setAccountId(event.target.value)}
              disabled={loading || accounts.length === 0}
              required
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-slate-900 disabled:bg-slate-100"
            >
              <option value="">{loading ? DUROOD_SHARIF_TEXT : 'Select account…'}</option>
              {accounts.map((account) => (
                <option key={account._id} value={account._id}>
                  {account.name}{account.accountNumber ? ` (${account.accountNumber})` : ''} — {account.type}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs font-semibold text-slate-700">
            Description (optional)
            <input
              type="text"
              maxLength={200}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="e.g. November bank statement"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-slate-900"
            />
          </label>
        </div>

        <label className="block space-y-1 text-xs font-semibold text-slate-700">
          Statement files (PDF, JPG, PNG, WEBP, or GIF; up to 10 files)
          <input
            type="file"
            multiple
            accept=".pdf,.jpg,.jpeg,.png,.webp,.gif,application/pdf,image/jpeg,image/png,image/webp,image/gif"
            onChange={(event) => setFiles(Array.from(event.target.files || []))}
            className="block w-full rounded-lg border border-slate-300 bg-white p-2 text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-indigo-100 file:px-3 file:py-1.5 file:font-semibold file:text-indigo-800"
          />
        </label>
        {files.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {files.map((file, index) => (
              <span key={`${file.name}-${index}`} className="rounded-md bg-white px-2 py-1 text-[11px] text-slate-600">
                {file.name}
              </span>
            ))}
          </div>
        )}
        {selectedAccount && (
          <p className="text-[11px] text-slate-500">
            Selected: {selectedAccount.name} · {month}
          </p>
        )}
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={uploading || loading || !accountId || files.length === 0 || files.length > 10}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {uploading ? (
              <DuroodLoader variant="inline" className="text-white" />
            ) : (
              <>
                <Upload size={14} />
                Upload statement
              </>
            )}
          </button>
        </div>
      </form>

      <div>
        <div className="mb-2 flex items-center justify-between text-xs">
          <h3 className="font-bold text-slate-800">Existing statements for {month}</h3>
          <span className="text-slate-500">{statementData.totalStatementsAttached || 0} file(s)</span>
        </div>
        {loading ? (
          <DuroodLoader variant="section" className="py-4" />
        ) : accounts.filter((account) => account.fileCount > 0).length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-300 py-5 text-center text-xs text-slate-500">
            No bank statements attached for this month.
          </p>
        ) : (
          <div className="space-y-3">
            {accounts.filter((account) => account.fileCount > 0).map((account) => (
              <div key={account._id} className="rounded-lg border border-slate-200">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-3 py-2">
                  <span className="text-xs font-bold text-slate-800">{account.name}</span>
                  <span className="text-[10px] text-slate-500">{account.fileCount} file(s)</span>
                </div>
                <ul className="divide-y divide-slate-100 px-3">
                  {account.files.map((file) => (
                    <li key={file._id} className="flex items-center justify-between gap-3 py-2">
                      <span className="flex min-w-0 items-center gap-2 text-xs text-slate-700">
                        <FileText size={14} className="shrink-0 text-indigo-500" />
                        <span className="truncate">{file.fileName || file.originalName}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDownload(account.attachmentId, file)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-200"
                      >
                        <FileDown size={12} />
                        Download
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

export default BankStatementUploadPanel;
