import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileDown,
  LogOut,
  MoreHorizontal,
  RefreshCw,
  Undo2,
} from 'lucide-react';
import { attendanceTakerAPI } from '../services/api.js';
import logo from '../assets/image/logo.png';
import { DuroodLoader } from '../components/DuroodLoader.jsx';

const OFFICES = [
  { key: 'AMIN_PARK', label: 'Amin Park' },
  { key: 'BAHRIA', label: 'Bahria Town' },
];

const OFFICE_STORAGE_KEY = 'attendance_taker_office';

const STATUS = {
  PRESENT: { label: 'On time', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  LATE: { label: 'Late', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  HALF_DAY: { label: 'Half day', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  ABSENT: { label: 'Absent', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
  LEAVE: { label: 'Leave', cls: 'bg-sky-50 text-sky-700 border-sky-200' },
  NOT_MARKED: { label: 'Not marked', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
};

const formatTime12h = (value) => {
  if (!/^\d{2}:\d{2}$/.test(value || '')) return '—';
  const [h, m] = value.split(':').map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
};

const formatLate = (minutes) => {
  const m = Math.max(0, Number(minutes) || 0);
  const h = Math.floor(m / 60);
  return h > 0 ? `${h}h ${m % 60}m` : `${m} min`;
};

const shiftDate = (dateStr, days) => {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

const formatDateLabel = (dateStr) =>
  new Date(`${dateStr}T00:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

const initials = (name = '') =>
  name
    .replace(/\b(miss|mr|mrs|ms|sb)\b/gi, '')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');

const usePakistanClock = () => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(timer);
  }, []);
  return now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Karachi' });
};

const EmployeeCard = ({ row, canEdit, saving, onAction }) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [editTime, setEditTime] = useState('');
  const [editDepartureTime, setEditDepartureTime] = useState('');
  const status = STATUS[row.status] || STATUS.NOT_MARKED;
  const isMarked = row.status !== 'NOT_MARKED';
  const hasTimeIn = row.status === 'PRESENT' || row.status === 'LATE' || row.status === 'HALF_DAY';

  const run = async (action, arrivalTime) => {
    const ok = await onAction(row, action, arrivalTime);
    if (ok) {
      setMenuOpen(false);
      setEditTime('');
      setEditDepartureTime('');
    }
  };

  return (
    <li className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3.5 shadow-sm">
      <div className="flex items-start gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 text-sm font-bold text-white-keep">
          {initials(row.name)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-[15px] font-semibold text-white">{row.name}</p>
              <p className="truncate text-xs text-slate-400">{row.designation || 'Staff'}</p>
            </div>
            <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${status.cls}`}>
              {status.label}
            </span>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            <span className="text-slate-400">
              Shift in <span className="font-semibold text-slate-200">{formatTime12h(row.shiftOpeningTime)}</span>
            </span>
            <span className="text-slate-400">
              Shift out <span className="font-semibold text-slate-200">{formatTime12h(row.shiftClosingTime)}</span>
            </span>
            {hasTimeIn && (
              <span className="text-slate-400">
                Time in <span className="font-semibold text-white">{formatTime12h(row.arrivalTime)}</span>
              </span>
            )}
            {hasTimeIn && (
              <span className="text-slate-400">
                Time out <span className="font-semibold text-white">{formatTime12h(row.departureTime)}</span>
              </span>
            )}
            {hasTimeIn &&
              (row.lateMinutes > 0 ? (
                <span className="font-semibold text-amber-700">Late by {formatLate(row.lateMinutes)}</span>
              ) : (
                <span className="font-semibold text-emerald-700">On time</span>
              ))}
          </div>
        </div>
      </div>

      {canEdit && !isMarked && (
        <div className="mt-3 space-y-2">
          <label className="block text-xs font-semibold text-slate-400">
            Actual arrival time
            <input
              type="time"
              required
              value={editTime || row.shiftOpeningTime || ''}
              onChange={(e) => setEditTime(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-3 text-base font-semibold text-white"
              aria-label={`Actual arrival time for ${row.name}`}
            />
          </label>
          <div className="grid grid-cols-[1fr_auto_auto] gap-2">
            <button
              type="button"
              disabled={saving || !(editTime || row.shiftOpeningTime)}
              onClick={() => run('IN', editTime || row.shiftOpeningTime)}
              className="flex items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white-keep active:scale-[0.98] disabled:opacity-60"
            >
              {saving ? (
                <DuroodLoader variant="inline" className="text-white" />
              ) : (
                <>
                  <Clock size={16} /> Save time in
                </>
              )}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => run('ABSENT')}
              className="rounded-xl border border-rose-300 px-3.5 text-sm font-semibold text-rose-700 disabled:opacity-60"
            >
              Absent
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => run('LEAVE')}
              className="rounded-xl border border-sky-300 px-3.5 text-sm font-semibold text-sky-700 disabled:opacity-60"
            >
              Leave
            </button>
          </div>
        </div>
      )}

      {canEdit && isMarked && (
        <div className="mt-3">
          <button
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-700 py-2 text-xs font-semibold text-slate-300"
          >
            <MoreHorizontal size={15} /> {menuOpen ? 'Close' : 'Change'}
          </button>
          {menuOpen && (
            <div className="mt-2 space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-2.5">
              <div className="flex gap-2">
                <input
                  type="time"
                  value={editTime || row.arrivalTime || ''}
                  onChange={(e) => setEditTime(e.target.value)}
                  className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                  aria-label={`Time in for ${row.name}`}
                />
                <button
                  type="button"
                  disabled={saving || !(editTime || row.arrivalTime)}
                  onClick={() => run('IN', editTime || row.arrivalTime)}
                  className="rounded-lg bg-indigo-600 px-3 text-sm font-semibold text-white-keep disabled:opacity-50"
                >
                  Save time
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {[
                  ['HALF_DAY', 'Half day', 'border-indigo-300 text-indigo-700'],
                  ['ABSENT', 'Absent', 'border-rose-300 text-rose-700'],
                  ['LEAVE', 'Leave', 'border-sky-300 text-sky-700'],
                ].map(([action, label, cls]) => (
                  <button
                    key={action}
                    type="button"
                    disabled={saving || row.status === action}
                    onClick={() => run(action)}
                    className={`rounded-lg border py-2 text-xs font-semibold disabled:opacity-40 ${cls}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  if (window.confirm(`Remove today's attendance for ${row.name}?`)) run('CLEAR');
                }}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold text-slate-400"
              >
                <Undo2 size={14} /> Undo (not marked)
              </button>
            </div>
          )}
        </div>
      )}
      {canEdit && (!isMarked || hasTimeIn) && (
        <div className="mt-2 flex gap-2">
          <label className="min-w-0 flex-1 text-xs font-semibold text-slate-400">
            Actual time out
            <input
              type="time"
              required
              value={editDepartureTime || row.departureTime || row.shiftClosingTime || ''}
              onChange={(e) => setEditDepartureTime(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-semibold text-white"
              aria-label={`Actual time out for ${row.name}`}
            />
          </label>
          <button
            type="button"
            disabled={saving || !hasTimeIn || !(editDepartureTime || row.departureTime || row.shiftClosingTime)}
            onClick={() =>
              run('OUT', editDepartureTime || row.departureTime || row.shiftClosingTime)
            }
            className="self-end rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white-keep disabled:opacity-60"
          >
            {saving ? <DuroodLoader variant="inline" className="text-white" /> : 'Save time out'}
          </button>
        </div>
      )}
      {canEdit && !isMarked && (
        <p className="mt-1 text-[11px] text-slate-500">Record time in before saving time out.</p>
      )}
    </li>
  );
};

export const AttendanceTakerApp = ({ user, onLogout }) => {
  const clock = usePakistanClock();
  const [office, setOffice] = useState(() => {
    try {
      return localStorage.getItem(OFFICE_STORAGE_KEY) || 'AMIN_PARK';
    } catch {
      return 'AMIN_PARK';
    }
  });
  const [date, setDate] = useState('');
  const [sheet, setSheet] = useState(null);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState(null);
  const [downloading, setDownloading] = useState(false);
  const [toast, setToast] = useState(null);

  const showToast = (type, text) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 3500);
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await attendanceTakerAPI.getSheet({ office, date: date || undefined });
      setSheet(res.data);
      if (!date) setDate(res.data.dateStr);
    } catch (err) {
      showToast('error', err?.response?.data?.message || 'Could not load attendance. Check the internet connection.');
    } finally {
      setLoading(false);
    }
  }, [office, date]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    try {
      localStorage.setItem(OFFICE_STORAGE_KEY, office);
    } catch {
      // ignore storage errors
    }
  }, [office]);

  const handleAction = async (row, action, time) => {
    setSavingId(row.employeeId);
    try {
      const res = await attendanceTakerAPI.mark({
        office,
        employeeId: row.employeeId,
        action,
        arrivalTime: action === 'IN' ? time : undefined,
        departureTime: action === 'OUT' ? time : undefined,
      });
      const updated = res.data.row;
      setSheet((prev) => {
        if (!prev) return prev;
        const rows = prev.rows.map((r) => (r.employeeId === updated.employeeId ? updated : r));
        return { ...prev, rows, summary: summarize(rows) };
      });
      showToast('success', res.message || 'Saved');
      return true;
    } catch (err) {
      showToast('error', err?.response?.data?.message || 'Not saved. Please try again.');
      return false;
    } finally {
      setSavingId(null);
    }
  };

  const handleDownload = async () => {
    if (!sheet) return;
    setDownloading(true);
    try {
      const officeName = office === 'AMIN_PARK' ? 'Amin_Park' : 'Bahria_Town';
      await attendanceTakerAPI.downloadPdf({
        office,
        date: sheet.dateStr,
        fileName: `${officeName}_Attendance_${sheet.dateStr}.pdf`,
      });
    } catch (err) {
      showToast('error', err.message || 'PDF download failed.');
    } finally {
      setDownloading(false);
    }
  };

  const summary = sheet?.summary;
  const isToday = sheet && sheet.dateStr === sheet.today;
  const officeLabel = OFFICES.find((o) => o.key === office)?.label;

  const chips = useMemo(
    () =>
      summary
        ? [
            ['Staff', summary.total, 'text-white'],
            ['On time', summary.onTime, 'text-emerald-700'],
            ['Late', summary.late, 'text-amber-700'],
            ['Absent', summary.absent, 'text-rose-700'],
            ['Leave', summary.leave, 'text-sky-700'],
            ['Not marked', summary.notMarked, 'text-slate-600'],
          ]
        : [],
    [summary]
  );

  return (
    <div className="min-h-screen bg-slate-950 pb-28 text-slate-100">
      <header className="sticky top-0 z-20 border-b border-slate-800 bg-slate-950/95 backdrop-blur">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <img src={logo} alt="Pixx Technologies" className="h-8 w-auto" />
            <div className="min-w-0">
              <p className="text-sm font-bold leading-tight text-white">Staff Attendance</p>
              <p className="truncate text-[11px] text-slate-400">{user?.name}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold tabular-nums text-slate-200">
              {clock}
            </span>
            <button
              type="button"
              onClick={onLogout}
              className="rounded-lg border border-slate-800 p-2 text-slate-400"
              aria-label="Log out"
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>

        <div className="mx-auto max-w-xl px-4 pb-3">
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-900 p-1">
            {OFFICES.map((o) => (
              <button
                key={o.key}
                type="button"
                onClick={() => setOffice(o.key)}
                className={`rounded-lg py-2.5 text-sm font-semibold transition ${
                  office === o.key ? 'bg-indigo-600 text-white-keep shadow' : 'text-slate-400'
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>

          <div className="mt-2 flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={!date || loading}
              onClick={() => setDate(shiftDate(date, -1))}
              className="rounded-lg border border-slate-800 p-2 text-slate-300 disabled:opacity-40"
              aria-label="Previous day"
            >
              <ChevronLeft size={18} />
            </button>
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <CalendarDays size={16} className="text-indigo-600" />
              {date ? formatDateLabel(date) : '…'}
              {isToday && <span className="rounded bg-emerald-50 px-1.5 text-[10px] text-emerald-700">TODAY</span>}
            </div>
            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={!sheet || isToday || loading}
                onClick={() => setDate(shiftDate(date, 1))}
                className="rounded-lg border border-slate-800 p-2 text-slate-300 disabled:opacity-40"
                aria-label="Next day"
              >
                <ChevronRight size={18} />
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={load}
                className="rounded-lg border border-slate-800 p-2 text-slate-300 disabled:opacity-40"
                aria-label="Refresh"
              >
                {loading ? <DuroodLoader variant="inline" /> : <RefreshCw size={16} />}
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-xl px-4 pt-3">
        {sheet && !isToday && (
          <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            Past day: view only. Attendance can only be marked for today.
          </div>
        )}

        {chips.length > 0 && (
          <div className="mb-3 grid grid-cols-3 gap-2">
            {chips.map(([label, value, cls]) => (
              <div key={label} className="rounded-xl border border-slate-800 bg-slate-900/60 px-2 py-2 text-center">
                <p className={`text-lg font-bold leading-none ${cls}`}>{value}</p>
                <p className="mt-1 text-[10px] uppercase tracking-wide text-slate-500">{label}</p>
              </div>
            ))}
          </div>
        )}
        {summary?.totalLateMinutes > 0 && (
          <p className="mb-3 text-center text-xs font-semibold text-amber-700">
            Total late today: {formatLate(summary.totalLateMinutes)} (after 15 min grace)
          </p>
        )}

        {loading && !sheet ? (
          <DuroodLoader variant="section" className="py-16" />
        ) : sheet?.rows.length === 0 ? (
          <p className="py-16 text-center text-sm text-slate-400">No staff listed for {officeLabel}.</p>
        ) : (
          <ul className="space-y-2.5">
            {sheet?.rows.map((row) => (
              <EmployeeCard
                key={row.employeeId}
                row={row}
                canEdit={Boolean(sheet.canEdit)}
                saving={savingId === row.employeeId}
                onAction={handleAction}
              />
            ))}
          </ul>
        )}
      </main>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-800 bg-slate-950/95 backdrop-blur">
        <div className="mx-auto max-w-xl px-4 py-3">
          <button
            type="button"
            disabled={!sheet || downloading}
            onClick={handleDownload}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 py-3.5 text-sm font-bold text-white-keep disabled:opacity-60"
          >
            {downloading ? (
              <DuroodLoader variant="inline" className="text-white" />
            ) : (
              <>
                <FileDown size={18} /> Download {officeLabel} PDF
              </>
            )}
          </button>
        </div>
      </div>

      {toast && (
        <div
          role="status"
          className={`fixed left-1/2 top-4 z-30 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 rounded-xl px-4 py-3 text-sm font-semibold shadow-lg ${
            toast.type === 'error' ? 'bg-rose-600 text-white-keep' : 'bg-emerald-600 text-white-keep'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
};

function summarize(rows) {
  const s = { total: rows.length, onTime: 0, late: 0, halfDay: 0, absent: 0, leave: 0, notMarked: 0, totalLateMinutes: 0 };
  for (const r of rows) {
    if (r.status === 'PRESENT') s.onTime += 1;
    else if (r.status === 'LATE') s.late += 1;
    else if (r.status === 'HALF_DAY') s.halfDay += 1;
    else if (r.status === 'ABSENT') s.absent += 1;
    else if (r.status === 'LEAVE') s.leave += 1;
    else s.notMarked += 1;
    s.totalLateMinutes += r.lateMinutes || 0;
  }
  return s;
}

export default AttendanceTakerApp;
