const SUNDAY_DUTY_EMPLOYEE_NAMES = new Set([
  'adeelahmad',
  'usmansalahudin',
  'usmansalahuddin',
]);

const normalizeEmployeeName = (name = '') => name.toLowerCase().replace(/[^a-z0-9]/g, '');

export const isSundayDate = (dateStr) => {
  if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const date = new Date(`${dateStr}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === dateStr && date.getUTCDay() === 0;
};

export const isSundayDutyEmployee = (employee) =>
  SUNDAY_DUTY_EMPLOYEE_NAMES.has(normalizeEmployeeName(employee?.name || employee?.employeeName || ''));

export const isCountableAttendanceAbsence = (employee, attendance) =>
  attendance?.status === 'ABSENT' &&
  (!isSundayDate(attendance.dateStr) || isSundayDutyEmployee(employee));
