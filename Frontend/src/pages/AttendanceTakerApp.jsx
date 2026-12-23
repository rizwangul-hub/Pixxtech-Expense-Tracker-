import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  FileDown,
  LogOut,
  Moon,
  MoreHorizontal,
  RefreshCw,
  Sun,
  Undo2,
  X,
} from 'lucide-react';
import { attendanceTakerAPI } from '../services/api.js';
import logo from '../assets/image/logo.png';
import { AttendanceReminderModal } from '../components/AttendanceReminderModal.jsx';
import {
  findDueClientReminders,
  getFiredReminderKeys,
  getPakistanNowParts,
  isUsmanAttendanceUser,
  markReminderKeyFired,
  playReminderChime,
  sendBrowserAttendanceNotification,
} from '../utils/attendanceReminderClient.js';

const OFFICES = [
  { key: 'AMIN_PARK', label: 'Amin Park' },
  { key: 'BAHRIA', label: 'Bahria Town' },
];

const OFFICE_STORAGE_KEY = 'attendance_taker_office';
const THEME_STORAGE_KEY = 'attendance_taker_theme';

const STATUS = {
  PRESENT: { label: 'On time', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 att-badge-present' },
  LATE: { label: 'Late', cls: 'bg-amber-50 text-amber-700 border-amber-200 att-badge-late' },
  HALF_DAY: { label: 'Half day', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200 att-badge-half' },
  ABSENT: { label: 'Absent', cls: 'bg-rose-50 text-rose-700 border-rose-200 att-badge-absent' },
  LEAVE: { label: 'Leave', cls: 'bg-sky-50 text-sky-700 border-sky-200 att-badge-leave' },
  NOT_MARKED: { label: 'Not marked', cls: 'bg-slate-100 text-slate-600 border-slate-200 att-badge-unmarked' },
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

const WhatsAppIcon = ({ size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2 22l5.25-1.38c1.45.79 3.08 1.21 4.79 1.21 5.46 0 9.91-4.45 9.91-9.91C21.95 6.45 17.5 2 12.04 2m5.81 14.08c-.24.69-1.41 1.32-1.95 1.4-.5.07-1.13.1-1.82-.12-.42-.13-.96-.31-1.65-.61-2.9-1.25-4.79-4.18-4.94-4.37-.14-.19-1.18-1.57-1.18-3s.75-2.13 1.01-2.42c.27-.29.58-.36.78-.36h.56c.18 0 .42-.07.66.5.24.58.82 2 .89 2.15.07.15.12.32.02.51-.09.19-.14.31-.29.48-.14.17-.3.38-.43.51-.14.14-.29.3-.13.59.17.29.75 1.24 1.61 2.01 1.11.99 2.04 1.3 2.33 1.45.29.14.46.12.63-.07.17-.2.72-.84.91-1.13.2-.29.39-.24.65-.14.27.1 1.68.79 1.97.94.29.14.48.21.55.33.07.13.07.72-.17 1.41" />
  </svg>
);

const usePakistanClock = () => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(timer);
  }, []);
  return now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Karachi' });
};

const EmployeeCard = ({ row, date, canEdit, saving, onAction }) => {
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
    <li className="att-card rounded-2xl border p-3.5 shadow-sm">
      <div className="flex items-start gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 text-sm font-bold text-white-keep">
          {initials(row.name)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="att-text-primary truncate text-[15px] font-semibold">{row.name}</p>
              <p className="att-text-muted truncate text-xs">{row.designation || 'Staff'}</p>
            </div>
            <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${status.cls}`}>
              {status.label}
            </span>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            <span className="att-text-muted">
              Shift in <span className="att-text-secondary font-semibold">{formatTime12h(row.shiftOpeningTime)}</span>
            </span>
            <span className="att-text-muted">
              Shift out <span className="att-text-secondary font-semibold">{formatTime12h(row.shiftClosingTime)}</span>
            </span>
            {hasTimeIn && (
              <span className="att-text-muted">
                Time in <span className="att-text-primary font-semibold">{formatTime12h(row.arrivalTime)}</span>
              </span>
            )}
            {hasTimeIn && (
              <span className="att-text-muted">
                Time out <span className="att-text-primary font-semibold">{formatTime12h(row.departureTime)}</span>
              </span>
            )}
            {hasTimeIn &&
              (row.lateMinutes > 0 ? (
                <span className="att-chip-late font-semibold">Late by {formatLate(row.lateMinutes)}</span>
              ) : (
                <span className="att-chip-present font-semibold">On time</span>
              ))}
          </div>
        </div>
      </div>

      {canEdit && !isMarked && (
        <div className="mt-3 space-y-2">
          <label className="att-text-muted block text-xs font-semibold">
            Actual arrival time
            <input
              type="time"
              required
              value={editTime || row.shiftOpeningTime || ''}
              onChange={(e) => setEditTime(e.target.value)}
              className="mt-1.5 w-full rounded-xl border px-3 py-3 text-base font-semibold"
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
              <Clock size={16} /> Save time in
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => run('ABSENT')}
              className="att-btn-absent rounded-xl border border-rose-300 px-3.5 text-sm font-semibold text-rose-700 disabled:opacity-60"
            >
              Absent
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => run('LEAVE')}
              className="att-btn-leave rounded-xl border border-sky-300 px-3.5 text-sm font-semibold text-sky-700 disabled:opacity-60"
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
            className="att-icon-btn flex w-full items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-semibold"
          >
            <MoreHorizontal size={15} /> {menuOpen ? 'Close' : 'Change'}
          </button>
          {menuOpen && (
            <div className="att-surface-muted mt-2 space-y-2 rounded-xl border p-2.5">
              <div className="flex gap-2">
                <input
                  type="time"
                  value={editTime || row.arrivalTime || ''}
                  onChange={(e) => setEditTime(e.target.value)}
                  className="min-w-0 flex-1 rounded-lg border px-3 py-2 text-sm"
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
                  ['HALF_DAY', 'Half day', 'att-btn-half border-indigo-300 text-indigo-700'],
                  ['ABSENT', 'Absent', 'att-btn-absent border-rose-300 text-rose-700'],
                  ['LEAVE', 'Leave', 'att-btn-leave border-sky-300 text-sky-700'],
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
                  if (window.confirm(`Remove attendance for ${date} for ${row.name}?`)) run('CLEAR');
                }}
                className="att-text-muted flex w-full items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold"
              >
                <Undo2 size={14} /> Undo (not marked)
              </button>
            </div>
          )}
        </div>
      )}
      {canEdit && (!isMarked || hasTimeIn) && (
        <div className="mt-2 flex gap-2">
          <label className="att-text-muted min-w-0 flex-1 text-xs font-semibold">
            Actual time out
            <input
              type="time"
              required
              value={editDepartureTime || row.departureTime || row.shiftClosingTime || ''}
              onChange={(e) => setEditDepartureTime(e.target.value)}
              className="mt-1 w-full rounded-lg border px-3 py-2 text-sm font-semibold"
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
            Save time out
          </button>
        </div>
      )}
      {canEdit && !isMarked && (
        <p className="att-text-muted mt-1 text-[11px]">Record time in before saving time out.</p>
      )}
    </li>
  );
};

export const AttendanceTakerApp = ({ user, onLogout }) => {
  const clock = usePakistanClock();
  const isUsmanUser = useMemo(() => isUsmanAttendanceUser(user), [user]);

  const [theme, setTheme] = useState(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      return saved === 'dark' || saved === 'light' ? saved : 'light';
    } catch {
      return 'light';
    }
  });
  const [office, setOffice] = useState(() => {
    try {
      return localStorage.getItem(OFFICE_STORAGE_KEY) || 'AMIN_PARK';
    } catch {
      return 'AMIN_PARK';
    }
  });
  const [date, setDate] = useState('');
  const isSunday = Boolean(date && new Date(`${date}T00:00:00Z`).getUTCDay() === 0);
  const [sheet, setSheet] = useState(null);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState(null);
  const [downloading, setDownloading] = useState(false);
  const [sharingWhatsApp, setSharingWhatsApp] = useState(false);
  const [toast, setToast] = useState(null);

  // PWA / WebView Install state
  const [installPrompt, setInstallPrompt] = useState(null);
  const [showInstallHelp, setShowInstallHelp] = useState(false);
  const [isInstalled, setIsInstalled] = useState(
    () => window.matchMedia?.('(display-mode: standalone)').matches || Boolean(window.navigator.standalone)
  );

  // Usman-only Notification Reminder state
  const [reminderEligible, setReminderEligible] = useState(false);
  const [reminderConfig, setReminderConfig] = useState(null);
  const [reminderModalOpen, setReminderModalOpen] = useState(false);
  const [savingReminder, setSavingReminder] = useState(false);
  const [activeReminderAlert, setActiveReminderAlert] = useState(null);
  const [notifPermission, setNotifPermission] = useState(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );
  const sheetRef = useRef(sheet);
  const officeRef = useRef(office);
  useEffect(() => {
    sheetRef.current = sheet;
    officeRef.current = office;
  }, [sheet, office]);

  const showToast = useCallback((type, text) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 3800);
  }, []);

  // Persist theme & keep overscroll background aligned while mounted
  useEffect(() => {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore
    }
    const bgColor = theme === 'dark' ? '#020617' : '#f8fafc';
    const prevBodyBg = document.body.style.getPropertyValue('background-color');
    const prevPriority = document.body.style.getPropertyPriority('background-color');
    document.body.style.setProperty('background-color', bgColor, 'important');
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    const prevMetaTheme = metaTheme?.getAttribute('content');
    if (metaTheme) metaTheme.setAttribute('content', theme === 'dark' ? '#020617' : '#0f172a');

    return () => {
      if (prevBodyBg) {
        document.body.style.setProperty('background-color', prevBodyBg, prevPriority);
      } else {
        document.body.style.removeProperty('background-color');
      }
      if (metaTheme && prevMetaTheme) metaTheme.setAttribute('content', prevMetaTheme);
    };
  }, [theme]);

  // PWA beforeinstallprompt listener for downloading WebView
  useEffect(() => {
    const handleBeforeInstall = (event) => {
      event.preventDefault();
      setInstallPrompt(event);
    };
    const handleInstalled = () => {
      setIsInstalled(true);
      setInstallPrompt(null);
      setShowInstallHelp(false);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  const handleInstallApp = async () => {
    if (!installPrompt) {
      setShowInstallHelp((open) => !open);
      return;
    }
    await installPrompt.prompt();
    const { outcome } = await installPrompt.userChoice;
    if (outcome === 'accepted') {
      setInstallPrompt(null);
      setIsInstalled(true);
    }
  };

  // Load Usman's reminder settings strictly when Usman is logged in
  useEffect(() => {
    if (!isUsmanUser) {
      setReminderEligible(false);
      setReminderConfig(null);
      return;
    }
    let mounted = true;
    attendanceTakerAPI
      .getReminder()
      .then((res) => {
        if (!mounted) return;
        const eligible = Boolean(res?.data?.eligible);
        setReminderEligible(eligible);
        if (eligible) setReminderConfig(res.data.config);
      })
      .catch(() => {
        if (mounted) setReminderEligible(false);
      });
    return () => {
      mounted = false;
    };
  }, [isUsmanUser]);

  // Usman-only Pakistan-time notification reminder scheduler
  const checkDueReminders = useCallback(async () => {
    if (!isUsmanUser || !reminderEligible || !reminderConfig?.enabled) return;
    const { dateStr, time } = getPakistanNowParts();
    const firedKeys = getFiredReminderKeys(dateStr);
    const currentSheet = sheetRef.current;
    const notMarkedCount =
      currentSheet && currentSheet.dateStr === dateStr ? currentSheet.summary?.notMarked : undefined;

    const dueList = findDueClientReminders({
      config: reminderConfig,
      nowTime: time,
      dateStr,
      firedKeys,
      currentOffice: officeRef.current,
      notMarkedCount,
    });

    if (dueList.length === 0) return;

    const first = dueList[0];
    for (const item of dueList) {
      markReminderKeyFired(item.fireKey, dateStr);
    }

    const officeText =
      first.office === 'AMIN_PARK'
        ? 'Amin Park Office'
        : first.office === 'BAHRIA'
        ? 'Bahria Town Office'
        : 'Amin Park & Bahria Town';
    const title = `Attendance Reminder (${formatTime12h(first.time)})`;
    const body = first.label || `Please mark ${officeText} staff attendance now.`;

    setActiveReminderAlert({
      title,
      body,
      office: first.office,
      time: first.time,
    });

    if (reminderConfig.soundEnabled !== false) {
      playReminderChime();
    }
    await sendBrowserAttendanceNotification({
      title: `Pak Expense Tracker • ${title}`,
      body,
      tag: first.fireKey,
    });
  }, [isUsmanUser, reminderEligible, reminderConfig]);

  useEffect(() => {
    if (!isUsmanUser || !reminderEligible || !reminderConfig?.enabled) return undefined;
    checkDueReminders();
    const interval = setInterval(checkDueReminders, 10000);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') checkDueReminders();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [isUsmanUser, reminderEligible, reminderConfig, checkDueReminders]);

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
  }, [office, date, showToast]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (isSunday && office !== 'BAHRIA') setOffice('BAHRIA');
  }, [isSunday, office]);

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
        date: sheet?.dateStr,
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

  const officeLabel = OFFICES.find((o) => o.key === office)?.label;
  const pdfFileName = sheet
    ? `${office === 'AMIN_PARK' ? 'Amin_Park' : 'Bahria_Town'}_Attendance_${sheet.dateStr}.pdf`
    : 'Attendance.pdf';

  const handleDownload = async () => {
    if (!sheet) return;
    setDownloading(true);
    try {
      await attendanceTakerAPI.downloadPdf({
        office,
        date: sheet.dateStr,
        fileName: pdfFileName,
      });
    } catch (err) {
      showToast('error', err.message || 'PDF download failed.');
    } finally {
      setDownloading(false);
    }
  };

  const handleExportWhatsAppPdf = async () => {
    if (!sheet) return;
    setSharingWhatsApp(true);
    try {
      const pdfBlob = await attendanceTakerAPI.fetchPdfBlob({ office, date: sheet.dateStr });
      const pdfFile = new File([pdfBlob], pdfFileName, { type: 'application/pdf' });
      const s = sheet.summary || {};
      const caption = [
        `*Pak Expense Tracker — ${officeLabel} Attendance*`,
        `Date: ${formatDateLabel(sheet.dateStr)}`,
        `On time: ${s.onTime ?? 0} | Late: ${s.late ?? 0} | Absent: ${s.absent ?? 0} | Leave: ${s.leave ?? 0} | Not marked: ${s.notMarked ?? 0}`,
      ].join('\n');

      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [pdfFile] })
      ) {
        try {
          await navigator.share({
            files: [pdfFile],
            title: `${officeLabel} Attendance — ${sheet.dateStr}`,
            text: caption,
          });
          showToast('success', 'Shared attendance PDF.');
          return;
        } catch (shareErr) {
          if (shareErr?.name === 'AbortError') return;
        }
      }

      // Desktop / unsupported WebView fallback: save PDF locally and open WhatsApp with summary
      const blobUrl = window.URL.createObjectURL(pdfBlob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = pdfFileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => window.URL.revokeObjectURL(blobUrl), 60000);

      const waUrl = `https://wa.me/?text=${encodeURIComponent(`${caption}\n\nAttached PDF: ${pdfFileName}`)}`;
      window.open(waUrl, '_blank', 'noopener,noreferrer');
      showToast('success', 'PDF downloaded. Attach it in the WhatsApp chat.');
    } catch (err) {
      showToast('error', err?.message || 'Could not export PDF to WhatsApp.');
    } finally {
      setSharingWhatsApp(false);
    }
  };

  const handleRequestNotifPermission = async () => {
    if (typeof Notification === 'undefined') {
      setNotifPermission('unsupported');
      return;
    }
    try {
      const result = await Notification.requestPermission();
      setNotifPermission(result);
      if (result === 'granted') {
        showToast('success', 'Phone notifications enabled for Usman.');
      }
    } catch {
      showToast('error', 'Could not request notification permission.');
    }
  };

  const handleTestNotification = async () => {
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      const res = await Notification.requestPermission().catch(() => 'default');
      setNotifPermission(res);
    }
    if (reminderConfig?.soundEnabled !== false) playReminderChime();
    const sent = await sendBrowserAttendanceNotification({
      title: 'Pak Expense Tracker • Attendance Reminder',
      body: 'Test reminder for Usman — daily attendance notifications are working.',
      tag: 'attendance-reminder-test',
    });
    setActiveReminderAlert({
      title: 'Test Attendance Reminder',
      body: 'Notifications are active only for Usman on scheduled times.',
      office: 'ALL',
      time: getPakistanNowParts().time,
    });
    showToast('success', sent ? 'Test notification sent.' : 'In-app test alert shown.');
  };

  const handleSaveReminderConfig = async (payload) => {
    setSavingReminder(true);
    try {
      const res = await attendanceTakerAPI.updateReminder(payload);
      setReminderConfig(res.data.config);
      setReminderModalOpen(false);
      showToast('success', 'Attendance notification reminders saved.');
    } catch (err) {
      showToast('error', err?.response?.data?.message || 'Failed to save reminders.');
    } finally {
      setSavingReminder(false);
    }
  };

  const summary = sheet?.summary;
  const isToday = sheet && sheet.dateStr === sheet.today;
  const activeReminderCount = reminderConfig?.enabled
    ? (reminderConfig.schedules || []).filter((s) => s.enabled !== false).length
    : 0;

  const chips = useMemo(
    () =>
      summary
        ? [
            ['Staff', summary.total, 'att-text-primary'],
            ['On time', summary.onTime, 'att-chip-present'],
            ['Late', summary.late, 'att-chip-late'],
            ['Absent', summary.absent, 'att-chip-absent'],
            ['Leave', summary.leave, 'att-chip-leave'],
            ['Not marked', summary.notMarked, 'att-chip-unmarked'],
          ]
        : [],
    [summary]
  );

  return (
    <div className="attendance-taker-root min-h-screen pb-28" data-theme={theme}>
      <header className="att-bar sticky top-0 z-20 border-b backdrop-blur">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-2 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <img src={logo} alt="Pixx Technologies" className="h-9 w-auto rounded bg-white p-0.5 object-contain" />
            <div className="min-w-0">
              <p className="att-text-primary truncate text-sm font-bold leading-tight">Pak Expense Tracker</p>
              <p className="att-text-muted truncate text-[11px]">Attendance • {user?.name}</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="att-surface-muted rounded-lg border px-2 py-1 text-xs font-semibold tabular-nums">
              {clock}
            </span>
            {!isInstalled && (
              <button
                type="button"
                onClick={handleInstallApp}
                className="att-icon-btn rounded-lg border p-2"
                aria-label="Install Pak Expense Tracker app"
                title="Install Pak Expense Tracker app"
              >
                <Download size={16} />
              </button>
            )}
            {isUsmanUser && reminderEligible && (
              <button
                type="button"
                onClick={() => setReminderModalOpen(true)}
                className="att-icon-btn relative rounded-lg border p-2"
                aria-label="Attendance notification reminders"
                title="Attendance notification reminders"
              >
                <Bell size={16} />
                {activeReminderCount > 0 && (
                  <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-emerald-500" />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              className="att-icon-btn rounded-lg border p-2"
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
            >
              {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="att-icon-btn rounded-lg border p-2"
              aria-label="Log out"
              title="Log out"
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>

        {showInstallHelp && !isInstalled && (
          <div className="mx-auto max-w-xl px-4 pb-2.5">
            <div className="att-card relative flex items-center gap-3 rounded-xl border p-3 pr-9 text-xs">
              <img src={logo} alt="PixxTech" className="h-9 w-9 shrink-0 rounded-lg border bg-white object-contain p-1 att-border" />
              <div className="min-w-0">
                <p className="att-text-primary font-bold">Install Pak Expense Tracker</p>
                <p className="att-text-muted mt-0.5 leading-snug">
                  {window.navigator.userAgent.includes('iPhone') || window.navigator.userAgent.includes('iPad')
                    ? 'Tap Share in Safari, then choose “Add to Home Screen” to save with the PixxTech logo.'
                    : 'Open browser menu (⋮) and tap “Install app” or “Add to Home screen” to keep name Pak Expense Tracker with PixxTech logo.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowInstallHelp(false)}
                className="att-text-muted absolute right-2 top-2 rounded p-1"
                aria-label="Close install instructions"
              >
                <X size={14} />
              </button>
            </div>
          </div>
        )}

        <div className="mx-auto max-w-xl px-4 pb-3">
          <div className={`att-surface-muted grid ${isSunday ? 'grid-cols-1' : 'grid-cols-2'} gap-1 rounded-xl border p-1`}>
            {OFFICES.filter((o) => !isSunday || o.key === 'BAHRIA').map((o) => (
              <button
                key={o.key}
                type="button"
                onClick={() => setOffice(o.key)}
                className={`rounded-lg py-2.5 text-sm font-semibold transition ${
                  office === o.key ? 'bg-indigo-600 text-white-keep shadow' : 'att-text-muted'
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
              className="att-icon-btn rounded-lg border p-2 disabled:opacity-40"
              aria-label="Previous day"
            >
              <ChevronLeft size={18} />
            </button>
            <div className="att-text-primary flex items-center gap-2 text-sm font-semibold">
              <CalendarDays size={16} className="text-indigo-500" />
              {date ? formatDateLabel(date) : '…'}
              {isToday && <span className="att-badge-present rounded border px-1.5 text-[10px] font-bold">TODAY</span>}
            </div>
            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={!sheet || isToday || loading}
                onClick={() => setDate(shiftDate(date, 1))}
                className="att-icon-btn rounded-lg border p-2 disabled:opacity-40"
                aria-label="Next day"
              >
                <ChevronRight size={18} />
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={load}
                className="att-icon-btn rounded-lg border p-2 disabled:opacity-40"
                aria-label="Refresh"
              >
                <RefreshCw size={16} />
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-xl px-4 pt-3">
        {activeReminderAlert && isUsmanUser && (
          <div className="att-reminder-banner mb-3 flex items-start justify-between gap-3 rounded-2xl border p-3 shadow-sm">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold">{activeReminderAlert.title}</p>
              <p className="mt-0.5 text-xs opacity-90">{activeReminderAlert.body}</p>
              {(activeReminderAlert.office === 'AMIN_PARK' || activeReminderAlert.office === 'BAHRIA') &&
                activeReminderAlert.office !== office && (
                  <button
                    type="button"
                    onClick={() => {
                      setOffice(activeReminderAlert.office);
                      setActiveReminderAlert(null);
                    }}
                    className="mt-2 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white-keep"
                  >
                    Open {OFFICES.find((o) => o.key === activeReminderAlert.office)?.label}
                  </button>
                )}
            </div>
            <button
              type="button"
              onClick={() => setActiveReminderAlert(null)}
              className="rounded-lg p-1 opacity-75 hover:opacity-100"
              aria-label="Dismiss reminder"
            >
              <X size={15} />
            </button>
          </div>
        )}

        {chips.length > 0 && (
          <div className="mb-3 grid grid-cols-3 gap-2">
            {chips.map(([label, value, cls]) => (
              <div key={label} className="att-card rounded-xl border px-2 py-2 text-center">
                <p className={`text-lg font-bold leading-none ${cls}`}>{value}</p>
                <p className="att-text-muted mt-1 text-[10px] uppercase tracking-wide">{label}</p>
              </div>
            ))}
          </div>
        )}
        {summary?.totalLateMinutes > 0 && (
          <p className="att-chip-late mb-3 text-center text-xs font-semibold">
            Total late: {formatLate(summary.totalLateMinutes)} (after 15 min grace)
          </p>
        )}

        {loading && !sheet ? (
          <p className="att-text-muted py-16 text-center text-sm">—</p>
        ) : sheet?.rows.length === 0 ? (
          <p className="att-text-muted py-16 text-center text-sm">No staff listed for {officeLabel}.</p>
        ) : (
          <ul className="space-y-2.5">
            {sheet?.rows.map((row) => (
              <EmployeeCard
                key={row.employeeId}
                row={row}
                date={sheet.dateStr}
                canEdit={Boolean(sheet.canEdit)}
                saving={savingId === row.employeeId}
                onAction={handleAction}
              />
            ))}
          </ul>
        )}
      </main>

      <div className="att-bar fixed inset-x-0 bottom-0 z-20 border-t backdrop-blur">
        <div className="mx-auto grid max-w-xl grid-cols-2 gap-2 px-4 py-3">
          <button
            type="button"
            disabled={!sheet || downloading || sharingWhatsApp}
            onClick={handleDownload}
            className="flex items-center justify-center gap-2 rounded-xl bg-indigo-600 py-3.5 text-sm font-bold text-white-keep disabled:opacity-60"
          >
            <FileDown size={18} /> {downloading ? 'Preparing…' : 'Download PDF'}
          </button>
          <button
            type="button"
            disabled={!sheet || downloading || sharingWhatsApp}
            onClick={handleExportWhatsAppPdf}
            className="flex items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3.5 text-sm font-bold text-white-keep disabled:opacity-60"
          >
            <WhatsAppIcon size={18} /> {sharingWhatsApp ? 'Exporting…' : 'PDF WhatsApp'}
          </button>
        </div>
      </div>

      {reminderModalOpen && isUsmanUser && reminderConfig && (
        <AttendanceReminderModal
          initialConfig={reminderConfig}
          permission={notifPermission}
          saving={savingReminder}
          onRequestPermission={handleRequestNotifPermission}
          onTestNotification={handleTestNotification}
          onSave={handleSaveReminderConfig}
          onClose={() => setReminderModalOpen(false)}
        />
      )}

      {toast && (
        <div
          role="status"
          className={`fixed left-1/2 top-4 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 rounded-xl px-4 py-3 text-sm font-semibold shadow-lg ${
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
