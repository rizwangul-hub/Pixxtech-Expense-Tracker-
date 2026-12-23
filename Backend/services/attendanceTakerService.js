/**
 * Office attendance taking (mobile screen for the ATTENDANCE_TAKER role).
 * Pure helpers: office membership, ordering, Pakistan time, row and summary building.
 */
import {
  calculateLateMinutes,
  getDefaultShiftOpeningTime,
  isBahriaTownEmployee,
} from '../controllers/attendanceController.js';
import { isSundayDutyEmployee } from '../utils/attendanceRules.js';

const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;

export const OFFICES = Object.freeze({
  AMIN_PARK: { key: 'AMIN_PARK', label: 'Amin Park Office', department: 'IT Office' },
  BAHRIA: { key: 'BAHRIA', label: 'Bahria Town Office', department: 'Bahria Town Office' },
});

export const MARK_ACTIONS = Object.freeze(['IN', 'OUT', 'HALF_DAY', 'ABSENT', 'LEAVE', 'CLEAR']);

const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export const isValidTime = (value) => typeof value === 'string' && TIME_REGEX.test(value);
export const isValidDateStr = (value) => {
  if (typeof value !== 'string' || !DATE_REGEX.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};
export const isAttendanceDateAllowed = (dateStr, today) =>
  isValidDateStr(dateStr) && isValidDateStr(today) && dateStr <= today;
export const getAttendanceTimeLimit = (dateStr, today, nowTime) =>
  dateStr === today ? nowTime : '23:59';

export const resolveOffice = (value) => {
  const key = String(value || '').trim().toUpperCase();
  return OFFICES[key] || null;
};

/** Current Pakistan wall-clock date (YYYY-MM-DD) and time (HH:mm). */
export const getPakistanNow = (now = new Date()) => {
  const iso = new Date(now.getTime() + PKT_OFFSET_MS).toISOString();
  return { dateStr: iso.slice(0, 10), time: iso.slice(11, 16) };
};

/**
 * Which office an employee takes attendance at. Matches the HR Staff Attendance tabs:
 * IT Office staff sit at Amin Park; Bahria Town includes admin riders and the driver.
 */
export const getEmployeeOffice = (emp) => {
  if (!emp) return null;
  const dept = (emp.department || '').trim();
  const desig = (emp.designation || '').trim();
  const name = (emp.name || '').trim().toLowerCase();

  if (dept === 'IT Office') return 'AMIN_PARK';
  if (
    isBahriaTownEmployee(emp) ||
    name.includes('zaffar hussain') ||
    (dept === '4A Home' && desig === 'Driver')
  ) {
    return 'BAHRIA';
  }
  return null;
};

// Same order the HR attendance screen uses.
const ATTENDANCE_ORDER = {
  BAHRIA: [
    'Fahad Rasheed',
    'Sarfraz Khan',
    'Khurshid Anwar',
    'Rizwan Ullah',
    'Adeel Ahmad',
    'Usman Salahudin',
  ],
  AMIN_PARK: [
    'Miss Nausheen',
    'Samina Iqbal',
    'Zulaikha Afzaal',
    'Sawera',
    'Saeed Sb',
    'Faiz Mujahid',
    'Malik Naveed',
    'Gulzaib Hamid',
  ],
};

const NAME_ALIASES = {
  fahadrashid: 'fahadrasheed',
  fahadsb: 'fahadrasheed',
  missnousheen: 'nausheen',
  misnousheen: 'nausheen',
  missnoushin: 'nausheen',
  misnoushin: 'nausheen',
  nousheen: 'nausheen',
  noushin: 'nausheen',
  missnausheen: 'nausheen',
  misnausheen: 'nausheen',
  nosheen: 'nausheen',
  faaiz: 'faizmujahid',
  faiz: 'faizmujahid',
  naveedmalik: 'maliknaveed',
  abdulrafeykhan: 'abdulrafey',
  saeedsahib: 'saeedsb',
  zaffarhussain: 'zaferhussain',
  zafferhussain: 'zaferhussain',
  zafferhussina: 'zaferhussain',
  saeed: 'saeedsb',
  saweera: 'sawera',
  samina: 'saminaiqbal',
};

const EXCLUDED_ATTENDANCE_NAMES = {
  BAHRIA: new Set(['majidjaved', 'zaferhussain']),
  AMIN_PARK: new Set(['zulaikhaafzaal', 'zulaikha', 'abdulrafey', 'abdulrafeykhan']),
};

const AMIN_PARK_SHIFT_TIMES = new Map([
  ['nausheen', { start: '15:00', end: '20:00' }],
  ['saminaiqbal', { start: '14:00', end: '19:00' }],
  ['sawera', { start: '15:00', end: '20:00' }],
  ['saeedsb', { start: '13:00', end: '22:00' }],
  ['faizmujahid', { start: '13:00', end: '22:00' }],
  ['maliknaveed', { start: '13:00', end: '22:00' }],
  ['gulzaibhamid', { start: '13:00', end: '18:00' }],
]);

const normalizeName = (name = '') =>
  name
    .toLowerCase()
    .replace(/\b(miss|mr|mrs|ms|sb)\b/g, '')
    .replace(/[^a-z0-9]/g, '');

const canonicalName = (name) => {
  const normalized = normalizeName(name);
  return NAME_ALIASES[normalized] || normalized;
};

export const employeeOrderIndex = (name, officeKey) => {
  const order = (ATTENDANCE_ORDER[officeKey] || []).map(normalizeName);
  const normalized = normalizeName(name);
  const exact = order.indexOf(normalized);
  if (exact >= 0) return exact;
  const alias = order.indexOf(NAME_ALIASES[normalized] || normalized);
  return alias >= 0 ? alias : Number.MAX_SAFE_INTEGER;
};

/** Shift start for a row, matching the HR Staff Attendance daily view. */
export const resolveShiftOpeningTime = (emp, att, dateStr) => {
  const defaultShift = getDefaultShiftOpeningTime(emp, dateStr);
  const office = getEmployeeOffice(emp);
  if (office === 'BAHRIA') {
    const weekday = new Date(`${dateStr}T00:00:00Z`).getUTCDay();
    if (weekday === 0 && isSundayDutyEmployee(emp)) return '16:00';
    const isFriday = weekday === 5;
    return isFriday ? '14:30' : '13:30';
  }
  if (office === 'AMIN_PARK') {
    const schedule = AMIN_PARK_SHIFT_TIMES.get(canonicalName(emp.name));
    if (schedule) return schedule.start;
  }
  return att?.shiftOpeningTime || defaultShift;
};

export const resolveShiftClosingTime = (emp) => {
  const office = getEmployeeOffice(emp);
  if (office === 'BAHRIA') return '23:00';
  if (office === 'AMIN_PARK') {
    return AMIN_PARK_SHIFT_TIMES.get(canonicalName(emp.name))?.end || '';
  }
  return emp?.shiftClosingTime || '';
};

const toDateStr = (value) => (value ? new Date(value).toISOString().slice(0, 10) : '');

/** Employees who belong on an office's sheet for the date (active and already joined). */
export const isAttendanceEligibleForOffice = (emp, officeKey) => {
  if (getEmployeeOffice(emp) !== officeKey) return false;
  return !EXCLUDED_ATTENDANCE_NAMES[officeKey]?.has(canonicalName(emp.name));
};

export const filterOfficeEmployees = (employees, officeKey, dateStr, { recordedEmployeeIds } = {}) =>
  employees
    .filter(
      (emp) =>
        isAttendanceEligibleForOffice(emp, officeKey) &&
        (officeKey !== 'AMIN_PARK' ||
          new Date(`${dateStr}T00:00:00Z`).getUTCDay() !== 0) &&
        (officeKey !== 'BAHRIA' ||
          new Date(`${dateStr}T00:00:00Z`).getUTCDay() !== 0 ||
          isSundayDutyEmployee(emp))
    )
    .filter(
      (emp) =>
        !emp.joiningDate ||
        toDateStr(emp.joiningDate) <= dateStr ||
        Boolean(recordedEmployeeIds?.has(String(emp._id)))
    )
    .sort((a, b) => {
      const diff = employeeOrderIndex(a.name, officeKey) - employeeOrderIndex(b.name, officeKey);
      return diff !== 0 ? diff : (a.name || '').localeCompare(b.name || '');
    });

/**
 * One sheet row. status is NOT_MARKED when no attendance has been saved for the day.
 */
export const buildSheetRow = (emp, att, dateStr) => {
  const shiftOpeningTime = resolveShiftOpeningTime(emp, att, dateStr);
  const shiftClosingTime = resolveShiftClosingTime(emp);
  const arrivalTime = att?.arrivalTime || '';
  const departureTime = att?.departureTime || '';
  let status = att?.status || 'NOT_MARKED';
  let lateMinutes = 0;

  if (status === 'PRESENT' || status === 'LATE' || status === 'HALF_DAY') {
    lateMinutes = arrivalTime
      ? calculateLateMinutes(arrivalTime, shiftOpeningTime)
      : Math.max(0, Number(att?.lateMinutes) || 0);
    if (status !== 'HALF_DAY') status = lateMinutes > 0 ? 'LATE' : 'PRESENT';
  }

  return {
    employeeId: String(emp._id),
    name: emp.name,
    designation: emp.designation || '',
    shiftOpeningTime,
    shiftClosingTime,
    arrivalTime,
    departureTime,
    status,
    lateMinutes,
    remarks: att?.remarks || '',
    markedByName: att?.markedByName || '',
    markedAt: att?.markedAt || null,
  };
};

export const summarizeRows = (rows) => {
  const summary = {
    total: rows.length,
    onTime: 0,
    late: 0,
    halfDay: 0,
    absent: 0,
    leave: 0,
    notMarked: 0,
    totalLateMinutes: 0,
  };
  for (const row of rows) {
    if (row.status === 'PRESENT') summary.onTime += 1;
    else if (row.status === 'LATE') summary.late += 1;
    else if (row.status === 'HALF_DAY') summary.halfDay += 1;
    else if (row.status === 'ABSENT') summary.absent += 1;
    else if (row.status === 'LEAVE') summary.leave += 1;
    else if (row.status === 'NOT_MARKED') summary.notMarked += 1;
    summary.totalLateMinutes += row.lateMinutes || 0;
  }
  return summary;
};

/**
 * Work out the attendance document to save for a mark action.
 * Returns { clear: true } for CLEAR, otherwise { update } or { error }.
 */
export const buildMarkUpdate = ({ action, arrivalTime, departureTime, emp, existing, dateStr, nowTime }) => {
  if (!MARK_ACTIONS.includes(action)) {
    return { error: 'Unknown attendance action.' };
  }
  if (action === 'CLEAR') return { clear: true };

  const shiftOpeningTime = resolveShiftOpeningTime(emp, existing, dateStr);
  if (action === 'OUT') {
    if (!existing?.arrivalTime || !['PRESENT', 'LATE', 'HALF_DAY'].includes(existing.status)) {
      return { error: 'Record time in before recording time out.' };
    }
    const time = departureTime || nowTime;
    if (!isValidTime(time)) return { error: 'Time out must be in HH:mm format.' };
    return { update: { departureTime: time } };
  }

  let time = '';
  if (action === 'IN' || action === 'HALF_DAY') {
    if (arrivalTime !== undefined && arrivalTime !== null && arrivalTime !== '') {
      if (!isValidTime(arrivalTime)) return { error: 'Time must be in HH:mm format.' };
      if (arrivalTime > nowTime) return { error: 'Time in cannot be later than the current time.' };
      time = arrivalTime;
    } else {
      time = (action === 'HALF_DAY' && existing?.arrivalTime) || nowTime;
    }
  }

  const lateMinutes = time ? calculateLateMinutes(time, shiftOpeningTime) : 0;
  let status = action;
  if (action === 'IN') status = lateMinutes > 0 ? 'LATE' : 'PRESENT';

  return {
    update: {
      shiftOpeningTime,
      arrivalTime: time,
      departureTime: action === 'ABSENT' || action === 'LEAVE' ? '' : (existing?.departureTime || ''),
      status,
      lateMinutes,
    },
  };
};

export const formatTime12h = (value) => {
  if (!isValidTime(value)) return '—';
  const [h, m] = value.split(':').map(Number);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${String(m).padStart(2, '0')} ${suffix}`;
};

export const formatLongDate = (dateStr) =>
  new Date(`${dateStr}T00:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

const REMINDER_OFFICES = new Set(['ALL', 'AMIN_PARK', 'BAHRIA']);

export const DEFAULT_ATTENDANCE_REMINDERS = Object.freeze([
  { id: 'amin-open', time: '13:00', office: 'AMIN_PARK', label: 'Amin Park morning/afternoon check-in', enabled: true },
  { id: 'bahria-open', time: '13:30', office: 'BAHRIA', label: 'Bahria Town attendance check-in', enabled: true },
  { id: 'amin-afternoon', time: '15:00', office: 'AMIN_PARK', label: 'Amin Park 3 PM shift check-in', enabled: true },
]);

export const getDefaultReminderConfig = () => ({
  enabled: true,
  soundEnabled: true,
  onlyWhenUnmarked: false,
  schedules: DEFAULT_ATTENDANCE_REMINDERS.map((item) => ({ ...item })),
});

/**
 * Attendance reminders are strictly scoped to Usman's ATTENDANCE_TAKER account.
 */
export const isAttendanceReminderUser = (user) => {
  if (!user || user.isActive === false || user.isDeleted === true) return false;
  if (String(user.role || '').toUpperCase() !== 'ATTENDANCE_TAKER') return false;
  const email = String(user.email || '').trim().toLowerCase();
  const name = String(user.name || '').trim();
  return email === 'usman1@gmail.com' || /\busman\b/i.test(name);
};

export const sanitizeReminderConfig = (input = {}) => {
  const rawSchedules = Array.isArray(input?.schedules) ? input.schedules : [];
  if (rawSchedules.length > 12) {
    return { error: 'You can set up to 12 attendance reminder times.' };
  }

  const schedules = [];
  for (let i = 0; i < rawSchedules.length; i += 1) {
    const item = rawSchedules[i] || {};
    const time = String(item.time || '').trim();
    if (!isValidTime(time)) {
      return { error: `Reminder #${i + 1} must have a valid HH:mm time.` };
    }
    const office = String(item.office || 'ALL').trim().toUpperCase();
    if (!REMINDER_OFFICES.has(office)) {
      return { error: `Reminder #${i + 1} office must be ALL, AMIN_PARK, or BAHRIA.` };
    }
    const id = String(item.id || `rem-${i + 1}-${time.replace(':', '')}`).trim().slice(0, 48);
    const label = String(item.label || '').trim().slice(0, 80);
    schedules.push({
      id: id || `rem-${i + 1}`,
      time,
      office,
      label,
      enabled: item.enabled !== false,
    });
  }

  schedules.sort((a, b) => a.time.localeCompare(b.time));

  return {
    config: {
      enabled: input?.enabled !== false,
      soundEnabled: input?.soundEnabled !== false,
      onlyWhenUnmarked: Boolean(input?.onlyWhenUnmarked),
      schedules,
    },
  };
};

const toMinutes = (hhmm) => {
  const [h, m] = String(hhmm || '').split(':').map(Number);
  return h * 60 + m;
};

/**
 * Pure helper to determine which scheduled reminders should trigger right now (Pakistan time).
 */
export const getDueAttendanceReminders = ({
  config,
  nowTime,
  dateStr,
  firedKeys = new Set(),
  unmarkedByOffice = null,
  windowMinutes = 15,
}) => {
  if (!config?.enabled || !isValidTime(nowTime) || !isValidDateStr(dateStr)) return [];
  const nowMin = toMinutes(nowTime);
  const due = [];

  for (const item of config.schedules || []) {
    if (!item?.enabled || !isValidTime(item.time)) continue;
    const schedMin = toMinutes(item.time);
    const diff = nowMin - schedMin;
    if (diff < 0 || diff > windowMinutes) continue;

    const fireKey = `${dateStr}:${item.id || item.time}:${item.time}`;
    if (firedKeys.has(fireKey)) continue;

    if (config.onlyWhenUnmarked && unmarkedByOffice) {
      if (item.office === 'ALL') {
        const totalUnmarked = (unmarkedByOffice.AMIN_PARK || 0) + (unmarkedByOffice.BAHRIA || 0);
        if (totalUnmarked <= 0) continue;
      } else if ((unmarkedByOffice[item.office] || 0) <= 0) {
        continue;
      }
    }

    due.push({ ...item, fireKey });
  }

  return due;
};
