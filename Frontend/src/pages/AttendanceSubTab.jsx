import React, { useState, useEffect } from 'react';
import {
  Clock,
  Calendar,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Save,
  CheckCheck,
  Building2,
  FileSpreadsheet,
  Printer,
  Download,
} from 'lucide-react';
import { attendanceAPI } from '../services/api.js';

const ATTENDANCE_ORDER = {
  'Bahria Town Office': [
    'Fahad Rasheed',
    'Sarfraz Khan',
    'Khurshid Anwar',
    'Rizwan Ullah',
    'Adeel Ahmad',
    'Usman Salahudin',
  ],
  'IT Office': [
    'Miss Nausheen',
    'Samina Iqbal',
    'Sawera',
    'Saeed Sb',
    'Faiz Mujahid',
    'Malik Naveed',
    'Gulzaib Hamid',
  ],
};

const normalizeEmployeeName = (name = '') =>
  name
    .toLowerCase()
    .replace(/\b(miss|mr|mrs|ms|sb)\b/g, '')
    .replace(/[^a-z0-9]/g, '');

const EXCLUDED_BAHRIA_ATTENDANCE_NAMES = new Set([
  'majidjaved',
  'zaferhussain',
  'zaffarhussain',
  'zafferhussain',
  'zafferhussina',
]);
const EXCLUDED_AMIN_PARK_ATTENDANCE_NAMES = new Set([
  'zulaikhaafzaal',
  'zulaikha',
  'abdulrafey',
  'abdulrafeykhan',
]);
const SUNDAY_BAHRIA_ATTENDANCE_NAMES = new Set([
  'adeelahmad',
  'usmansalahudin',
  'usmansalahuddin',
]);

const isExcludedFromBahriaAttendance = (name) =>
  EXCLUDED_BAHRIA_ATTENDANCE_NAMES.has(normalizeEmployeeName(name));

const employeeOrderIndex = (name, location) => {
  const normalizedName = normalizeEmployeeName(name);
  const order = ATTENDANCE_ORDER[location] || [];
  const exactIndex = order.findIndex((person) => normalizeEmployeeName(person) === normalizedName);

  if (exactIndex >= 0) return exactIndex;

  // Keep common legacy spellings/nicknames aligned with the requested order.
  const aliases = {
    fahadrasheed: 'fahadrasheed',
    fahadrashid: 'fahadrasheed',
    fahadsb: 'fahadrasheed',
    missnousheen: 'nausheen',
    misnousheen: 'nausheen',
    missnoushin: 'nausheen',
    misnoushin: 'nausheen',
    nausheen: 'nausheen',
    nousheen: 'nausheen',
    noushin: 'nausheen',
    missnausheen: 'nausheen',
    misnausheen: 'nausheen',
    faaiz: 'faizmujahid',
    faiz: 'faizmujahid',
    faizmujahid: 'faizmujahid',
    naveedmalik: 'maliknaveed',
    maliknaveed: 'maliknaveed',
    abdulrafeykhan: 'abdulrafey',
    abdulrafey: 'abdulrafey',
    zaffarhussain: 'zaferhussain',
    saeed: 'saeedsb',
    samina: 'saminaiqbal',
    saminaiqbal: 'saminaiqbal',
    sawera: 'sawera',
    saweera: 'sawera',
  };
  const canonicalName = aliases[normalizedName] || normalizedName;
  const aliasIndex = order.findIndex((person) => normalizeEmployeeName(person) === canonicalName);
  return aliasIndex >= 0 ? aliasIndex : Number.MAX_SAFE_INTEGER;
};

/**
 * Helper to determine default shift opening time for an employee row on a given date.
 * Rules:
 * - Before 26 October 2026: Bahria Town Office default shift was 12:30.
 * - From 26 October 2026 onwards:
 *   - Friday: Shift starts at 14:30 (2:30 PM).
 *   - Other days (Mon-Thu, Sat-Sun): Shift starts at 13:30 (1:30 PM, 1 hour later).
 * - Early morning staff (Zaffar Hussain Driver 07:00, Sabir Nawaz 09:00) retain their custom shifts.
 * - IT Office staff retain their custom shifts.
 */
export const getDefaultShiftOpeningTime = (row, dateStr) => {
  const weekday = dateStr ? new Date(`${dateStr}T00:00:00Z`).getUTCDay() : -1;
  const isFriday = weekday === 5;
  const isFromOct26 = dateStr ? dateStr >= '2026-10-26' : false;

  const dept = row?.department || '';
  const desig = row?.designation || '';
  const name = (row?.name || '').toLowerCase();

  // Custom driver / guard morning shifts
  if (name.includes('zaffar hussain') || desig.toLowerCase().includes('driver')) {
    return row?.shiftOpeningTime || '07:00';
  }
  if (name.includes('sabir nawaz')) {
    return row?.shiftOpeningTime || '09:00';
  }

  const isBahriaTown =
    dept !== 'IT Office' &&
    (dept === 'Bahria Town Office' ||
      dept === 'Admin Rider' ||
      desig === 'Admin Rider' ||
      name.includes('majid javed'));

  if (isBahriaTown) {
    const normalizedName = normalizeEmployeeName(name);
    if (weekday === 0 && SUNDAY_BAHRIA_ATTENDANCE_NAMES.has(normalizedName)) return '16:00';
    if (isFromOct26) {
      if (row?.shiftOpeningTime && row.shiftOpeningTime !== '12:30') {
        return row.shiftOpeningTime;
      }
      return isFriday ? '14:30' : '13:30';
    }
    return row?.shiftOpeningTime || '12:30';
  }

  if (dept === 'IT Office') {
    const itName = name.toLowerCase();
    if (itName.includes('saeed') || itName.includes('faiz') || itName.includes('naveed')) {
      return row?.shiftOpeningTime && row.shiftOpeningTime !== '12:00' ? row.shiftOpeningTime : '13:00';
    }
    if (itName.includes('sawera')) {
      return row?.shiftOpeningTime && row.shiftOpeningTime !== '12:30' ? row.shiftOpeningTime : '15:00';
    }
    if (itName.includes('nousheen') || itName.includes('nausheen') || itName.includes('noushin')) {
      return row?.shiftOpeningTime && row.shiftOpeningTime !== '15:00' ? row.shiftOpeningTime : '15:30';
    }
    if (itName.includes('rafey') || itName.includes('abdul rafey')) {
      return row?.shiftOpeningTime && row.shiftOpeningTime !== '16:00' ? row.shiftOpeningTime : '17:00';
    }
    if (itName.includes('samina')) {
      return '14:00';
    }
    if (itName.includes('gulzaib')) {
      return row?.shiftOpeningTime || '13:00';
    }
    if (itName.includes('zulaikha')) {
      return row?.shiftOpeningTime || '15:00';
    }
    if (itName.includes('armaghan')) {
      return row?.shiftOpeningTime || '12:30';
    }
    return row?.shiftOpeningTime || '12:00';
  }

  return row?.shiftOpeningTime || (isFromOct26 ? (isFriday ? '14:30' : '13:30') : '12:30');
};

export const AttendanceSubTab = () => {
  const [selectedDate, setSelectedDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [activeLocationTab, setActiveLocationTab] = useState('IT Office'); // 'IT Office' | 'Bahria Town Office'
  const isSundaySelected = new Date(`${selectedDate}T00:00:00Z`).getUTCDay() === 0;
  const [attendanceRows, setAttendanceRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState({ type: '', text: '' });

  // Monthly Summary State
  const [selectedMonth, setSelectedMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [monthlySummary, setMonthlySummary] = useState([]);
  const [summaryLoading, setSummaryLoading] = useState(false);

  const fetchDailyAttendance = async () => {
    try {
      setLoading(true);
      const res = await attendanceAPI.getDailyAttendance({ date: selectedDate });
      if (res?.success && res.data) {
        setAttendanceRows(res.data.attendance || []);
      }
    } catch (err) {
      console.error('Failed to load daily attendance:', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchMonthlySummary = async () => {
    try {
      setSummaryLoading(true);
      const res = await attendanceAPI.getMonthlyAttendanceSummary({ month: selectedMonth });
      if (res?.success && res.data) {
        setMonthlySummary(res.data.summary || []);
      }
    } catch (err) {
      console.error('Failed to load monthly attendance summary:', err);
    } finally {
      setSummaryLoading(false);
    }
  };

  useEffect(() => {
    fetchDailyAttendance();
  }, [selectedDate]);

  useEffect(() => {
    if (isSundaySelected && activeLocationTab !== 'Bahria Town Office') {
      setActiveLocationTab('Bahria Town Office');
    }
  }, [isSundaySelected, activeLocationTab]);

  useEffect(() => {
    fetchMonthlySummary();
  }, [selectedMonth]);

  // Helper filter functions to ensure each employee belongs strictly to ONE location tab without overlap
  const isITOfficeRow = (r) =>
    !isSundaySelected &&
    (r.department || '') === 'IT Office' &&
    !EXCLUDED_AMIN_PARK_ATTENDANCE_NAMES.has(normalizeEmployeeName(r.name));
  const isBahriaTownRow = (r) => {
    const dept = r.department || '';
    const desig = r.designation || '';
    const name = r.name || '';
    return (
      !isExcludedFromBahriaAttendance(name) &&
      dept !== 'IT Office' &&
      (dept === 'Bahria Town Office' ||
        dept === 'Admin Rider' ||
        desig === 'Admin Rider' ||
        name.toLowerCase().includes('zaffar hussain') ||
        (dept === '4A Home' && desig === 'Driver'))
    );
  };

  // Filter attendance rows by selected active location tab
  // Excludes Security Guard, 4A Home, and non-attendance locations
  const filteredRows = attendanceRows
    .filter((r) => {
      if (activeLocationTab === 'IT Office') {
        return isITOfficeRow(r);
      }
      if (activeLocationTab === 'Bahria Town Office') {
        const isSunday = new Date(`${selectedDate}T00:00:00Z`).getUTCDay() === 0;
        return (
          isBahriaTownRow(r) &&
          (!isSunday || SUNDAY_BAHRIA_ATTENDANCE_NAMES.has(normalizeEmployeeName(r.name)))
        );
      }
      return false;
    })
    .sort(
      (a, b) =>
        employeeOrderIndex(a.name, activeLocationTab) -
        employeeOrderIndex(b.name, activeLocationTab)
    );

  const sortedMonthlySummary = monthlySummary
    .filter((row) =>
      !isExcludedFromBahriaAttendance(row.name) &&
      !EXCLUDED_AMIN_PARK_ATTENDANCE_NAMES.has(normalizeEmployeeName(row.name))
    )
    .sort((a, b) => {
      const locationOrder = { 'Bahria Town Office': 0, 'IT Office': 1 };
      const aLocation = locationOrder[a.department] ?? 2;
      const bLocation = locationOrder[b.department] ?? 2;

      if (aLocation !== bLocation) return aLocation - bLocation;
      return employeeOrderIndex(a.name, a.department) - employeeOrderIndex(b.name, b.department);
    });

  const handleRowChange = (empId, field, val) => {
    setAttendanceRows((prev) =>
      prev.map((r) => {
        if (r.employeeId === empId) {
          const updated = { ...r, [field]: val };

          // Re-calculate late minutes if arrivalTime or shiftOpeningTime changes
          if (field === 'arrivalTime' || field === 'shiftOpeningTime') {
            const arr = field === 'arrivalTime' ? val : r.arrivalTime;
            const open = field === 'shiftOpeningTime' ? val : r.shiftOpeningTime;

            if (arr && open) {
              const [openH, openM] = open.split(':').map(Number);
              const [arrH, arrM] = arr.split(':').map(Number);
              const openMins = openH * 60 + openM;
              const arrMins = arrH * 60 + arrM;

              // Grace period: 15 mins
              // If employee comes within 15 mins (e.g. shift 12:30, arrival <= 12:45), not late (0 mins).
              // If employee comes after 15 mins (e.g. 12:50), count minutes after grace period: 12:50 - 12:45 = 5 mins.
              const graceLimit = openMins + 15;
              if (arrMins > graceLimit) {
                updated.lateMinutes = arrMins - graceLimit;
                updated.status = 'LATE';
              } else {
                updated.lateMinutes = 0;
                if (updated.status === 'LATE') updated.status = 'PRESENT';
              }
            } else if (!arr) {
              updated.lateMinutes = 0;
              if (updated.status === 'LATE') updated.status = 'PRESENT';
            }
          }

          // If status changes to ABSENT, LEAVE, PRESENT, or NOT_JOINED, reset lateMinutes
          if (field === 'status') {
            if (val === 'ABSENT' || val === 'LEAVE' || val === 'PRESENT' || val === 'NOT_JOINED') {
              updated.lateMinutes = 0;
            }
            if (val === 'NOT_JOINED') {
              updated.arrivalTime = '';
            }
          }
          return updated;
        }
        return r;
      })
    );
  };

  const handleMarkAllPresent = () => {
    setAttendanceRows((prev) =>
      prev.map((r) => {
        // Only update rows belonging to active tab
        const isMatch = activeLocationTab === 'IT Office' ? isITOfficeRow(r) : isBahriaTownRow(r);

        if (isMatch) {
          // If employee hasn't joined yet on this date (status is NOT_JOINED or joined after selectedDate), do not mark present!
          const isNotYetJoined =
            r.status === 'NOT_JOINED' ||
            (r.joiningDate && selectedDate < new Date(r.joiningDate).toISOString().split('T')[0]);

          if (isNotYetJoined) {
            return {
              ...r,
              status: 'NOT_JOINED',
              arrivalTime: '',
              lateMinutes: 0,
            };
          }

          const defaultShift = r.shiftOpeningTime || getDefaultShiftOpeningTime(r, selectedDate);

          return {
            ...r,
            shiftOpeningTime: defaultShift,
            status: 'PRESENT',
            arrivalTime: r.arrivalTime || defaultShift,
            lateMinutes: 0,
          };
        }
        return r;
      })
    );
  };

  const handleSaveDaily = async () => {
    try {
      setSaving(true);
      setMsg({ type: '', text: '' });

      const records = attendanceRows.map((r) => ({
        employeeId: r.employeeId,
        shiftOpeningTime: r.shiftOpeningTime || getDefaultShiftOpeningTime(r, selectedDate),
        arrivalTime: r.arrivalTime || '',
        status: r.status,
        lateMinutes: r.lateMinutes !== undefined ? r.lateMinutes : 0,
        remarks: r.remarks || '',
      }));

      await attendanceAPI.bulkMarkAttendance({
        dateStr: selectedDate,
        records,
      });

      setMsg({ type: 'success', text: `Daily attendance for ${selectedDate} saved successfully.` });
      fetchDailyAttendance();
      fetchMonthlySummary();
      setTimeout(() => setMsg({ type: '', text: '' }), 4000);
    } catch (err) {
      setMsg({ type: 'error', text: err.response?.data?.message || 'Failed to save attendance.' });
    } finally {
      setSaving(false);
    }
  };

  const handlePrintMonthlySummary = () => {
    const printWindow = window.open('', '_blank', 'width=950,height=750');
    if (!printWindow) {
      alert('Please allow pop-ups to print monthly summary.');
      return;
    }

    const rowsHtml = sortedMonthlySummary
      .map(
        (sum, idx) => `
      <tr>
        <td style="text-align: center;">${idx + 1}</td>
        <td style="font-weight: bold;">${sum.name}</td>
        <td>${sum.designation}</td>
        <td style="font-weight: bold; color: #7c3aed;">${sum.department}</td>
        <td style="text-align: center; font-family: monospace;">${sum.totalDays}</td>
        <td style="text-align: center; font-family: monospace; font-weight: bold; color: #059669;">${sum.presentDays}</td>
        <td style="text-align: center; font-family: monospace; font-weight: bold; color: #d97706;">${sum.lateDays > 0 ? `${sum.lateDays} days` : '0'}</td>
        <td style="text-align: center; font-family: monospace; font-weight: bold; color: #dc2626;">
          ${(sum.totalLateMinutes || 0) > 0 ? `${sum.totalLateMinutes} mins` : '—'}
        </td>
        <td style="text-align: center; font-family: monospace; font-weight: bold; color: #0284c7;">${sum.leaveDays}</td>
        <td style="text-align: center; font-family: monospace; font-weight: bold; color: #e11d48;">
          ${sum.lopDays > 0 ? `${sum.lopDays} days` : '0'}
        </td>
      </tr>
    `
      )
      .join('');

    const htmlContent = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Monthly Attendance Summary - ${selectedMonth}</title>
      <style>
        body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; padding: 20px; color: #000; }
        .header { text-align: center; margin-bottom: 20px; border-bottom: 2px solid #000; padding-bottom: 10px; }
        .company { font-size: 22px; font-weight: 900; letter-spacing: 1px; text-transform: uppercase; }
        .subtitle { font-size: 14px; font-weight: 700; margin-top: 4px; text-transform: uppercase; }
        .meta { display: flex; justify-content: space-between; margin-bottom: 15px; font-size: 12px; font-weight: bold; }
        table { width: 100%; border-collapse: collapse; font-size: 12px; }
        th, td { border: 1px solid #000; padding: 6px 8px; text-align: left; }
        th { background: #f1f5f9; text-transform: uppercase; font-size: 10px; }
        .footer { margin-top: 50px; display: flex; justify-content: space-between; font-size: 12px; font-weight: bold; }
        .sig { border-top: 1px solid #000; width: 200px; text-align: center; padding-top: 4px; }
      </style>
    </head>
    <body>
      <div class="header">
        <div class="company">PIXX TECHNOLOGIES PAKISTAN</div>
        <div class="subtitle">MONTHLY AGGREGATE ATTENDANCE SUMMARY — ${selectedMonth}</div>
      </div>
      <div class="meta">
        <span>MONTH: ${selectedMonth}</span>
        <span>TOTAL STAFF: ${sortedMonthlySummary.length}</span>
        <span>PRINTED: ${new Date().toLocaleDateString('en-GB')}</span>
      </div>
      <table>
        <thead>
          <tr>
            <th style="width: 4%;">Sr.</th>
            <th>Employee Name</th>
            <th>Designation</th>
            <th>Location</th>
            <th style="text-align: center;">Month Days</th>
            <th style="text-align: center;">Present Days</th>
            <th style="text-align: center;">Late Arrivals</th>
            <th style="text-align: center;">Total Late Mins</th>
            <th style="text-align: center;">Allowed Leaves</th>
            <th style="text-align: center;">LOP (Absent)</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>
      <div class="footer">
        <div class="sig">Prepared By (HR)</div>
        <div class="sig">Verified By (Manager)</div>
      </div>
      <script>
        window.onload = function() { window.print(); }
      </script>
    </body>
    </html>
    `;

    printWindow.document.write(htmlContent);
    printWindow.document.close();
  };

  const handlePrintDailySheet = () => {
    const printWindow = window.open('', '_blank', 'width=900,height=700');
    if (!printWindow) {
      alert('Please allow pop-ups to print attendance sheet.');
      return;
    }

    const rowsHtml = filteredRows
      .map(
        (r, idx) => `
      <tr>
        <td style="text-align: center;">${idx + 1}</td>
        <td style="font-weight: bold;">${r.name}</td>
        <td>${r.designation}</td>
        <td style="text-align: center; font-family: monospace;">${r.shiftOpeningTime || getDefaultShiftOpeningTime(r, selectedDate)}</td>
        <td style="text-align: center; font-family: monospace;">${r.arrivalTime || '—'}</td>
        <td style="text-align: center; font-weight: bold; color: ${r.lateMinutes > 0 ? '#dc2626' : '#16a34a'};">
          ${r.lateMinutes > 0 ? `+${r.lateMinutes} mins` : '—'}
        </td>
        <td style="text-align: center; font-weight: bold; color: ${
          r.status === 'NOT_JOINED' ? '#8b5cf6' : r.status === 'ABSENT' ? '#dc2626' : r.status === 'LATE' ? '#d97706' : '#16a34a'
        };">
          ${r.status === 'NOT_JOINED' ? 'NOT JOINED' : r.status}
        </td>
        <td>${r.remarks || ''}</td>
      </tr>
    `
      )
      .join('');

    const htmlContent = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Daily Attendance Sheet - ${activeLocationTab} (${selectedDate})</title>
      <style>
        body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; padding: 20px; color: #000; }
        .header { text-align: center; margin-bottom: 20px; border-bottom: 2px solid #000; padding-bottom: 10px; }
        .company { font-size: 22px; font-weight: 900; letter-spacing: 1px; text-transform: uppercase; }
        .subtitle { font-size: 14px; font-weight: 700; margin-top: 4px; text-transform: uppercase; }
        .meta { display: flex; justify-content: space-between; margin-bottom: 15px; font-size: 12px; font-weight: bold; }
        table { width: 100%; border-collapse: collapse; font-size: 12px; }
        th, td { border: 1px solid #000; padding: 6px 8px; text-align: left; }
        th { background: #f1f5f9; text-transform: uppercase; font-size: 11px; }
        .footer { margin-top: 50px; display: flex; justify-content: space-between; font-size: 12px; font-weight: bold; }
        .sig { border-top: 1px solid #000; width: 200px; text-align: center; padding-top: 4px; }
      </style>
    </head>
    <body>
      <div class="header">
        <div class="company">PIXX TECHNOLOGIES PAKISTAN</div>
        <div class="subtitle">DAILY STAFF ATTENDANCE SHEET — ${activeLocationTab.toUpperCase()}</div>
      </div>
      <div class="meta">
        <span>WORKPLACE: ${activeLocationTab}</span>
        <span>DATE: ${selectedDate}</span>
        <span>TOTAL STAFF: ${filteredRows.length}</span>
      </div>
      <table>
        <thead>
          <tr>
            <th style="width: 5%;">Sr.</th>
            <th>Employee Name</th>
            <th>Designation</th>
            <th style="text-align: center;">Shift Start</th>
            <th style="text-align: center;">Arrival Time</th>
            <th style="text-align: center;">Late Mins</th>
            <th style="text-align: center;">Status</th>
            <th>Remarks / Signature</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>
      <div class="footer">
        <div class="sig">Recorded By (HR)</div>
        <div class="sig">Verified By (Manager)</div>
      </div>
      <script>
        window.onload = function() { window.print(); }
      </script>
    </body>
    </html>
    `;

    printWindow.document.write(htmlContent);
    printWindow.document.close();
  };

  return (
    <div className="space-y-6">
      {/* Daily Attendance Card */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
        {/* Header Bar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <div className="text-xs font-bold text-blue-400 uppercase tracking-wider flex items-center gap-1.5">
              <Clock size={14} /> Daily Staff Attendance
            </div>
            <h2 className="text-xl font-black text-white tracking-tight mt-0.5">
              Daily Employee Arrival & Shift Matrix
            </h2>
          </div>

          {/* Date Picker & Controls */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="flex items-center gap-2 bg-slate-950 px-3 py-1.5 rounded-xl border border-slate-800">
              <Calendar size={14} className="text-blue-400" />
              <span className="text-slate-400 font-semibold">Date:</span>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="bg-transparent text-white font-bold font-mono focus:outline-none"
              />
            </div>

            <button
              onClick={handleMarkAllPresent}
              className="bg-slate-800 hover:bg-slate-700 text-slate-200 px-3 py-1.5 rounded-xl font-bold transition flex items-center gap-1"
            >
              <CheckCheck size={14} className="text-emerald-400" /> Mark All Present
            </button>

            <button
              onClick={handlePrintDailySheet}
              className="bg-indigo-950 hover:bg-indigo-900 text-indigo-300 border border-indigo-800/60 px-3 py-1.5 rounded-xl font-bold transition flex items-center gap-1.5"
              title="Print / Export Daily Attendance Sheet PDF"
            >
              <Printer size={14} /> Print Sheet (PDF)
            </button>

            <button
              onClick={handleSaveDaily}
              disabled={saving}
              className="bg-blue-600 hover:bg-blue-500 text-white font-bold px-4 py-1.5 rounded-xl transition flex items-center gap-1.5 shadow-sm disabled:opacity-50"
            >
              <Save size={14} /> Save Attendance
            </button>
          </div>
        </div>

        {/* Location Workplace Tabs (IT Office vs Bahria Town Office) */}
        <div className="flex items-center justify-between gap-2 pt-1 border-b border-slate-800/80 pb-3 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              hidden={isSundaySelected}
              onClick={() => setActiveLocationTab('IT Office')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition ${
                activeLocationTab === 'IT Office'
                  ? 'bg-blue-600 text-white shadow-md'
                  : 'bg-slate-950 text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
            >
              <Building2 size={15} /> IT Office Attendance ({attendanceRows.filter(isITOfficeRow).length})
            </button>

            <button
              onClick={() => setActiveLocationTab('Bahria Town Office')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition ${
                activeLocationTab === 'Bahria Town Office'
                  ? 'bg-purple-600 text-white shadow-md'
                  : 'bg-slate-950 text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
            >
              <Building2 size={15} /> Bahria Town Office & Admin Rider ({attendanceRows.filter(isBahriaTownRow).length})
            </button>
          </div>

          {activeLocationTab === 'Bahria Town Office' && (
            <div className="flex items-center gap-2 text-xs font-mono font-bold bg-slate-900 border border-slate-800 px-3 py-1.5 rounded-xl">
              <Clock size={14} className="text-amber-400" />
              <span className="text-slate-400">Shift Start:</span>
              <span className="text-amber-300 font-black">
                {selectedDate >= '2026-10-26'
                  ? new Date(`${selectedDate}T00:00:00Z`).getUTCDay() === 0
                    ? '4:00 PM (Sunday)'
                    : new Date(`${selectedDate}T00:00:00Z`).getUTCDay() === 5
                      ? '2:30 PM (Friday)'
                      : '1:30 PM'
                  : '12:30 PM (Prior to 26 Oct)'}
              </span>
              <span className="text-[10px] text-slate-500 font-sans font-semibold border-l border-slate-800 pl-2">
                15m Grace
              </span>
            </div>
          )}
        </div>

        {msg.text && (
          <div
            className={`p-3 rounded-xl border text-xs font-bold ${
              msg.type === 'success'
                ? 'bg-emerald-950/80 border-emerald-800/60 text-emerald-300'
                : 'bg-rose-950/80 border-rose-800/60 text-rose-300'
            }`}
          >
            {msg.text}
          </div>
        )}

        {/* Attendance Matrix Table */}
        <div className="overflow-x-auto border border-slate-800 rounded-xl bg-slate-950">
          <table className="w-full text-left text-xs text-slate-300">
            <thead className="bg-slate-900 text-slate-400 uppercase font-extrabold text-[10px] tracking-wider border-b border-slate-800">
              <tr>
                <th className="py-3 px-4">Employee Name</th>
                <th className="py-3 px-4">Designation</th>
                <th className="py-3 px-4 text-center">Shift Start (Editable)</th>
                <th className="py-3 px-4 text-center">Time Reached (Arrival)</th>
                <th className="py-3 px-4 text-center">Late Mins</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Remarks / Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {loading && filteredRows.length === 0 ? (
                <tr>
                  <td colSpan="7" className="py-8 text-center text-slate-400 font-semibold">—</td>
                </tr>
              ) : filteredRows.length === 0 ? (
                <tr>
                  <td colSpan="7" className="py-8 text-center text-slate-500 font-semibold">
                    No staff assigned to {activeLocationTab}.
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => {
                  return (
                    <tr key={row.employeeId} className={`transition ${row.status === 'NOT_JOINED' ? 'bg-purple-950/20 hover:bg-purple-950/30' : 'hover:bg-slate-900/60'}`}>
                      <td className="py-3 px-4 font-bold text-white text-sm">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span>{row.name}</span>
                          {row.status === 'NOT_JOINED' && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-950 text-purple-300 border border-purple-800/80 font-bold uppercase tracking-wider">
                              Not Joined
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-300">{row.designation}</div>
                        <div className="text-[10px] text-purple-400 font-bold">{row.department}</div>
                      </td>
                      <td className="py-3 px-4 text-center">
                        <input
                          type="time"
                          value={row.shiftOpeningTime || getDefaultShiftOpeningTime(row, selectedDate)}
                          onChange={(e) => handleRowChange(row.employeeId, 'shiftOpeningTime', e.target.value)}
                          className="bg-slate-900 border border-slate-800 rounded-lg px-2 py-1 text-amber-300 font-mono font-bold text-center focus:outline-none focus:border-amber-500"
                        />
                      </td>
                      <td className="py-3 px-4 text-center">
                        <input
                          type="time"
                          value={row.arrivalTime}
                          disabled={row.status === 'NOT_JOINED'}
                          onChange={(e) => handleRowChange(row.employeeId, 'arrivalTime', e.target.value)}
                          className="bg-slate-900 border border-slate-800 rounded-lg px-2 py-1 text-white font-mono font-bold text-center focus:outline-none focus:border-blue-500 disabled:opacity-30 disabled:cursor-not-allowed"
                        />
                      </td>
                      <td className="py-3 px-4 text-center">
                        {row.lateMinutes > 0 ? (
                          <span className="px-2 py-0.5 rounded bg-rose-950 text-rose-300 font-mono font-extrabold text-[11px] border border-rose-800/60">
                            +{row.lateMinutes} mins
                          </span>
                        ) : (
                          <span className="text-slate-600 font-mono">—</span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <select
                          value={row.status}
                          onChange={(e) => handleRowChange(row.employeeId, 'status', e.target.value)}
                          className={`border rounded-lg px-2.5 py-1 text-xs font-extrabold focus:outline-none ${
                            row.status === 'PRESENT'
                              ? 'bg-emerald-950 text-emerald-300 border-emerald-800'
                              : row.status === 'LATE'
                              ? 'bg-amber-950 text-amber-300 border-amber-800'
                              : row.status === 'ABSENT'
                              ? 'bg-rose-950 text-rose-300 border-rose-800'
                              : row.status === 'LEAVE'
                              ? 'bg-blue-950 text-blue-300 border-blue-800'
                              : row.status === 'NOT_JOINED'
                              ? 'bg-purple-950 text-purple-300 border-purple-800'
                              : 'bg-slate-900 text-slate-300 border-slate-700'
                          }`}
                        >
                          <option value="PRESENT">PRESENT</option>
                          <option value="LATE">LATE</option>
                          <option value="HALF_DAY">HALF DAY</option>
                          <option value="LEAVE">ALLOWED LEAVE</option>
                          <option value="ABSENT">ABSENT / LOP</option>
                          <option value="NOT_JOINED">NOT JOINED</option>
                        </select>
                      </td>
                      <td className="py-3 px-4">
                        <input
                          type="text"
                          placeholder="Remarks..."
                          value={row.remarks}
                          onChange={(e) => handleRowChange(row.employeeId, 'remarks', e.target.value)}
                          className="w-full bg-slate-900 border border-slate-800 rounded-lg px-2 py-1 text-slate-300 text-xs focus:outline-none focus:border-blue-500"
                        />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Monthly Aggregate Attendance Metrics Section */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div>
            <h3 className="text-base font-black text-white flex items-center gap-2">
              <FileSpreadsheet size={16} className="text-emerald-400" />
              Monthly Aggregate Attendance Summary
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Tracks total days, present days, late arrivals, total late minutes, allowed leaves & LOP days per month.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs text-slate-400 font-semibold">Select Month:</span>
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-white font-mono font-bold focus:outline-none"
            />
            <button
              type="button"
              onClick={handlePrintMonthlySummary}
              className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 transition shadow-sm"
              title="Print Monthly Attendance Summary"
            >
              <Printer size={14} />
              Print Summary
            </button>
          </div>
        </div>

        <div className="overflow-x-auto border border-slate-800 rounded-xl bg-slate-950">
          <table className="w-full text-left text-xs text-slate-300">
            <thead className="bg-slate-900 text-slate-400 uppercase font-extrabold text-[10px] tracking-wider border-b border-slate-800">
              <tr>
                <th className="py-3 px-4">Employee</th>
                <th className="py-3 px-4">Location</th>
                <th className="py-3 px-4 text-center">Month Days</th>
                <th className="py-3 px-4 text-center">Present Days</th>
                <th className="py-3 px-4 text-center">Late Arrivals</th>
                <th className="py-3 px-4 text-center">Total Late Mins</th>
                <th className="py-3 px-4 text-center">Allowed Leaves</th>
                <th className="py-3 px-4 text-center">LOP (Absent Days)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 font-medium">
              {summaryLoading && monthlySummary.length === 0 ? (
                <tr>
                  <td colSpan="8" className="py-8 text-center text-slate-400 font-semibold">—</td>
                </tr>
              ) : monthlySummary.length === 0 ? (
                <tr>
                  <td colSpan="8" className="py-8 text-center text-slate-500 font-semibold">
                    No attendance records for {selectedMonth}.
                  </td>
                </tr>
              ) : (
                sortedMonthlySummary.map((sum) => (
                  <tr key={sum.employeeId} className="hover:bg-slate-900/60 transition">
                    <td className="py-3 px-4">
                      <div className="font-bold text-white text-sm">{sum.name}</div>
                      <div className="text-[10px] text-slate-400">{sum.designation}</div>
                    </td>
                    <td className="py-3 px-4 font-bold text-purple-400">{sum.department}</td>
                    <td className="py-3 px-4 text-center font-mono font-bold text-slate-300">{sum.totalDays}</td>
                    <td className="py-3 px-4 text-center font-mono font-extrabold text-emerald-400">{sum.presentDays}</td>
                    <td className="py-3 px-4 text-center font-mono font-extrabold text-amber-400">
                      {sum.lateDays > 0 ? `${sum.lateDays} days` : '0'}
                    </td>
                    <td className="py-3 px-4 text-center">
                      {(sum.totalLateMinutes || 0) > 0 ? (
                        <div className="inline-flex flex-col items-center">
                          <span className="px-2 py-0.5 rounded bg-rose-950/80 text-rose-300 border border-rose-800/60 font-mono font-extrabold text-xs">
                            {sum.totalLateMinutes} mins
                          </span>
                          {sum.totalLateMinutes >= 60 && (
                            <span className="text-[10px] text-amber-400 font-mono font-bold mt-0.5">
                              ({Math.floor(sum.totalLateMinutes / 60)}h {sum.totalLateMinutes % 60}m)
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-600 font-mono">—</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-center font-mono font-extrabold text-sky-400">{sum.leaveDays}</td>
                    <td className="py-3 px-4 text-center font-mono font-extrabold text-rose-400">
                      {sum.lopDays > 0 ? `${sum.lopDays} days` : '0'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default AttendanceSubTab;
