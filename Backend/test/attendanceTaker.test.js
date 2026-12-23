import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMarkUpdate,
  buildSheetRow,
  filterOfficeEmployees,
  getAttendanceTimeLimit,
  getDefaultReminderConfig,
  getDueAttendanceReminders,
  getEmployeeOffice,
  getPakistanNow,
  isAttendanceDateAllowed,
  isAttendanceReminderUser,
  resolveOffice,
  sanitizeReminderConfig,
  summarizeRows,
} from '../services/attendanceTakerService.js';
import { getDefaultShiftOpeningTime } from '../controllers/attendanceController.js';
import { buildAttendancePdfHtml, formatLateLabel } from '../controllers/attendanceTakerController.js';
import { isAttendanceTakerPath } from '../middleware/auth.js';

const it = (name, extra = {}) => ({ _id: `id-${name}`, name, designation: 'Developer', department: 'IT Office', ...extra });
const bahria = (name, extra = {}) => ({ _id: `id-${name}`, name, designation: 'Accountant', department: 'Bahria Town Office', ...extra });

test('attendance taker can only reach attendance and session endpoints', () => {
  assert.equal(isAttendanceTakerPath('/api/staff/attendance/taker/sheet?office=BAHRIA'), true);
  assert.equal(isAttendanceTakerPath('/api/staff/attendance/taker/mark'), true);
  assert.equal(isAttendanceTakerPath('/api/auth/me'), true);
  assert.equal(isAttendanceTakerPath('/api/auth/logout'), true);
  assert.equal(isAttendanceTakerPath('/api/staff/attendance/daily'), false);
  assert.equal(isAttendanceTakerPath('/api/staff/payroll/monthly'), false);
  assert.equal(isAttendanceTakerPath('/api/staff'), false);
  assert.equal(isAttendanceTakerPath('/api/transactions'), false);
  assert.equal(isAttendanceTakerPath('/api/auth/me/../../transactions'), false);
  assert.equal(isAttendanceTakerPath('/api/staff/attendance/taker/../../payroll/monthly'), false);
  assert.equal(isAttendanceTakerPath('/api/staff/attendance/taker/%2e%2e/daily'), false);
});

test('employees are split into Amin Park (IT Office) and Bahria Town offices', () => {
  assert.equal(getEmployeeOffice(it('Samina Iqbal')), 'AMIN_PARK');
  assert.equal(getEmployeeOffice(bahria('Sarfraz Khan')), 'BAHRIA');
  assert.equal(getEmployeeOffice({ name: 'Rider', designation: 'Admin Rider', department: 'Admin Rider' }), 'BAHRIA');
  assert.equal(getEmployeeOffice({ name: 'Zaffar Hussain', designation: 'Driver', department: '4A Home' }), 'BAHRIA');
  assert.equal(getEmployeeOffice({ name: 'Guard', designation: 'Security Guard', department: '4A Home' }), null);
  assert.equal(resolveOffice('amin_park').department, 'IT Office');
  assert.equal(resolveOffice('nowhere'), null);
});

test('office list hides staff who had not joined yet and keeps the HR order', () => {
  const list = filterOfficeEmployees(
    [
      it('Gulzaib Hamid'),
      it('Samina Iqbal'),
      it('Zulaikha Afzaal'),
      it('Abdul Rafey'),
      it('New Joiner', { joiningDate: new Date('2026-12-20T00:00:00Z') }),
      bahria('Sarfraz Khan'),
    ],
    'AMIN_PARK',
    '2026-12-12'
  );
  assert.deepEqual(list.map((e) => e.name), ['Samina Iqbal', 'Gulzaib Hamid']);
});

test('Bahria attendance list excludes Majid Javed and Zaffer Hussain name variants', () => {
  const list = filterOfficeEmployees(
    [
      bahria('Fahad Rasheed'),
      bahria('Majid Javed'),
      bahria('Zafer Hussain'),
      bahria('Zaffar Hussain'),
      bahria('Zaffer Hussina'),
    ],
    'BAHRIA',
    '2026-12-12'
  );
  assert.deepEqual(list.map((employee) => employee.name), ['Fahad Rasheed']);
});

test('Amin Park attendance schedule matches the supplied shift sheet and excludes former staff', () => {
  const names = [
    'Miss Nausheen',
    'Samina Iqbal',
    'Sawera',
    'Saeed Sb',
    'Faaiz',
    'Naveed Malik',
    'Gulzaib Hamid',
    'Zulaikha Afzaal',
    'Abdul Rafey',
  ];
  const employees = names.map((name) => it(name));
  const list = filterOfficeEmployees(employees, 'AMIN_PARK', '2026-12-14');
  assert.deepEqual(list.map((employee) => employee.name), names.slice(0, 7));

  const expectedTimes = [
    ['Miss Nausheen', '15:00', '20:00'],
    ['Samina Iqbal', '14:00', '19:00'],
    ['Sawera', '15:00', '20:00'],
    ['Saeed Sb', '13:00', '22:00'],
    ['Faaiz', '13:00', '22:00'],
    ['Naveed Malik', '13:00', '22:00'],
    ['Gulzaib Hamid', '13:00', '18:00'],
  ];
  for (const [name, shiftOpeningTime, shiftClosingTime] of expectedTimes) {
    const row = buildSheetRow(it(name, { shiftOpeningTime: '12:30' }), null, '2026-12-14');
    assert.equal(row.shiftOpeningTime, shiftOpeningTime, `${name} shift in`);
    assert.equal(row.shiftClosingTime, shiftClosingTime, `${name} shift out`);
  }
});

test('Pakistan time is UTC+5', () => {
  assert.deepEqual(getPakistanNow(new Date('2026-12-12T20:10:00Z')), { dateStr: '2026-12-13', time: '01:10' });
});

test('attendance taker may edit any valid past date but cannot select future or impossible dates', () => {
  const today = '2026-12-21';
  assert.equal(isAttendanceDateAllowed('2026-12-19', today), true);
  assert.equal(isAttendanceDateAllowed(today, today), true);
  assert.equal(isAttendanceDateAllowed('2026-12-22', today), false);
  assert.equal(isAttendanceDateAllowed('2026-02-31', today), false);
  const pastTimeLimit = getAttendanceTimeLimit('2026-12-19', today, '14:00');
  assert.equal(pastTimeLimit, '23:59');
  assert.equal(getAttendanceTimeLimit(today, today, '14:00'), '14:00');

  const pastArrival = buildMarkUpdate({
    action: 'IN',
    arrivalTime: '15:45',
    emp: it('Samina Iqbal'),
    existing: null,
    dateStr: '2026-12-19',
    nowTime: pastTimeLimit,
  });
  assert.equal(pastArrival.update.status, 'LATE');
  assert.equal(pastArrival.update.arrivalTime, '15:45');
});

test('time in after the 15-minute grace period counts late minutes', () => {
  const emp = it('Samina Iqbal', { shiftOpeningTime: '14:00' });
  const onTime = buildMarkUpdate({ action: 'IN', emp, existing: null, dateStr: '2026-12-12', nowTime: '14:15' });
  assert.equal(onTime.update.status, 'PRESENT');
  assert.equal(onTime.update.arrivalTime, '14:15');
  assert.equal(onTime.update.lateMinutes, 0);

  const late = buildMarkUpdate({ action: 'IN', emp, existing: null, dateStr: '2026-12-12', nowTime: '14:42' });
  assert.equal(late.update.status, 'LATE');
  assert.equal(late.update.lateMinutes, 27);
});

test('Bahria Town shift uses the Friday 14:30 rule', () => {
  const emp = bahria('Sarfraz Khan', { shiftOpeningTime: '12:30' });
  // 2026-12-11 is a Friday
  const friday = buildMarkUpdate({ action: 'IN', emp, existing: null, dateStr: '2026-12-11', nowTime: '14:50' });
  assert.equal(friday.update.shiftOpeningTime, '14:30');
  assert.equal(friday.update.lateMinutes, 5);
  const saturday = buildMarkUpdate({ action: 'IN', emp, existing: null, dateStr: '2026-12-12', nowTime: '14:50' });
  assert.equal(saturday.update.shiftOpeningTime, '13:30');
  assert.equal(saturday.update.lateMinutes, 65);
  assert.equal(buildSheetRow(emp, null, '2026-12-11').shiftClosingTime, '23:00');
});

test('Sunday Bahria attendance is limited to Adeel and Usman on their 16:00-23:00 shift', () => {
  const employees = [
    bahria('Fahad Rasheed'),
    bahria('Adeel Ahmad'),
    bahria('Usman Salah Udin'),
    bahria('Sarfraz Khan'),
  ];
  const sunday = filterOfficeEmployees(employees, 'BAHRIA', '2026-12-20');
  assert.deepEqual(sunday.map((employee) => employee.name), ['Adeel Ahmad', 'Usman Salah Udin']);
  assert.deepEqual(
    sunday.map((employee) => {
      const row = buildSheetRow(employee, { shiftOpeningTime: '13:30' }, '2026-12-20');
      return [row.shiftOpeningTime, row.shiftClosingTime];
    }),
    [
      ['16:00', '23:00'],
      ['16:00', '23:00'],
    ]
  );
  assert.equal(getDefaultShiftOpeningTime(employees[1], '2026-12-20'), '16:00');

  const saturday = filterOfficeEmployees(employees, 'BAHRIA', '2026-12-19');
  assert.equal(saturday.length, 4);

  assert.deepEqual(
    filterOfficeEmployees([it('Samina Iqbal'), it('Sawera')], 'AMIN_PARK', '2026-12-20'),
    []
  );
});

test('Samina Iqbal shift stays at 14:00 despite stale employee or attendance times', () => {
  const emp = it('Samina Iqbal', { shiftOpeningTime: '12:30' });
  const row = buildSheetRow(
    emp,
    { shiftOpeningTime: '12:30', arrivalTime: '14:10', status: 'PRESENT' },
    '2026-12-12'
  );
  assert.equal(row.shiftOpeningTime, '14:00');
  assert.equal(row.lateMinutes, 0);
});

test('mark validation rejects bad or future arrival times and unknown actions', () => {
  const emp = it('Sawera', { shiftOpeningTime: '15:00' });
  const base = { emp, existing: null, dateStr: '2026-12-12', nowTime: '15:10' };
  assert.match(buildMarkUpdate({ ...base, action: 'IN', arrivalTime: '25:00' }).error, /HH:mm/);
  assert.match(buildMarkUpdate({ ...base, action: 'IN', arrivalTime: '16:00' }).error, /later than/);
  assert.match(buildMarkUpdate({ ...base, action: 'NOPE' }).error, /Unknown/);
  assert.deepEqual(buildMarkUpdate({ ...base, action: 'CLEAR' }), { clear: true });
  const absent = buildMarkUpdate({ ...base, action: 'ABSENT' });
  assert.equal(absent.update.arrivalTime, '');
  assert.equal(absent.update.lateMinutes, 0);
});

test('time out allows a later departure, validates its format, and requires an arrival', () => {
  const emp = it('Samina Iqbal');
  const base = {
    emp,
    dateStr: '2026-12-14',
    nowTime: '15:00',
    existing: { arrivalTime: '14:20', status: 'LATE', lateMinutes: 5 },
  };
  const out = buildMarkUpdate({ ...base, action: 'OUT', departureTime: '23:00' });
  assert.deepEqual(out.update, { departureTime: '23:00' });
  assert.match(buildMarkUpdate({ ...base, action: 'OUT', departureTime: '25:00' }).error, /HH:mm/);
  assert.match(buildMarkUpdate({ ...base, existing: null, action: 'OUT' }).error, /time in/);
});

test('sheet rows and summary count each status', () => {
  const dateStr = '2026-12-12';
  const rows = [
    buildSheetRow(it('A', { shiftOpeningTime: '13:00' }), { arrivalTime: '13:05', status: 'PRESENT' }, dateStr),
    buildSheetRow(it('B', { shiftOpeningTime: '13:00' }), { arrivalTime: '13:40', status: 'PRESENT' }, dateStr),
    buildSheetRow(it('C', { shiftOpeningTime: '13:00' }), { status: 'ABSENT' }, dateStr),
    buildSheetRow(it('D', { shiftOpeningTime: '13:00' }), null, dateStr),
  ];
  assert.deepEqual(rows.map((r) => r.status), ['PRESENT', 'LATE', 'ABSENT', 'NOT_MARKED']);
  const summary = summarizeRows(rows);
  assert.equal(summary.onTime, 1);
  assert.equal(summary.late, 1);
  assert.equal(summary.absent, 1);
  assert.equal(summary.notMarked, 1);
  assert.equal(summary.totalLateMinutes, 25);
});

test('attendance PDF html escapes names and shows late time', () => {
  const html = buildAttendancePdfHtml({
    officeLabel: 'Amin Park Office',
    dateStr: '2026-12-12',
    rows: [{ name: '<b>X</b>', designation: 'Dev', shiftOpeningTime: '13:00', shiftClosingTime: '22:00', arrivalTime: '14:20', departureTime: '22:05', status: 'LATE', lateMinutes: 65, remarks: '' }],
    summary: { total: 1, onTime: 0, late: 1, halfDay: 0, absent: 0, leave: 0, notMarked: 0, totalLateMinutes: 65 },
    generatedBy: 'Usman',
    generatedAt: '2026-12-12 3:00 PM',
  });
  assert.ok(html.includes('&lt;b&gt;X&lt;/b&gt;'));
  assert.ok(html.includes('2:20 PM'));
  assert.ok(html.includes('10:05 PM'));
  assert.ok(html.includes('Shift out'));
  assert.ok(html.includes('Time out'));
  assert.ok(html.includes('1h 5m'));
  assert.ok(html.includes('Saturday, 12 December 2026'));
  assert.equal(formatLateLabel(0), '—');
});

test('short name Samina maps to Samina Iqbal shift and Amin Park order, and existing attendance shows before joiningDate', () => {
  const samina = it('Samina', { joiningDate: new Date('2026-12-15T18:02:14Z'), shiftOpeningTime: '12:30' });
  const sawera = it('Sawera', { joiningDate: new Date('2026-12-15T17:46:00Z'), shiftOpeningTime: '12:30' });
  const missNausheen = it('Miss Nausheen');

  const row = buildSheetRow(samina, { arrivalTime: '14:04', status: 'LATE', shiftOpeningTime: '12:30' }, '2026-12-12');
  assert.equal(row.shiftOpeningTime, '14:00');
  assert.equal(row.shiftClosingTime, '19:00');
  assert.equal(row.status, 'PRESENT');
  assert.equal(row.lateMinutes, 0);

  const withoutRecords = filterOfficeEmployees([missNausheen, sawera, samina], 'AMIN_PARK', '2026-12-11');
  assert.deepEqual(withoutRecords.map((e) => e.name), ['Miss Nausheen']);

  const withRecords = filterOfficeEmployees([missNausheen, sawera, samina], 'AMIN_PARK', '2026-12-11', {
    recordedEmployeeIds: new Set([samina._id, sawera._id]),
  });
  assert.deepEqual(withRecords.map((e) => e.name), ['Miss Nausheen', 'Samina', 'Sawera']);
});

test('attendance notification reminders are strictly restricted to Usman', () => {
  assert.equal(
    isAttendanceReminderUser({ name: 'Usman Salahudin', email: 'usman1@gmail.com', role: 'ATTENDANCE_TAKER', isActive: true }),
    true
  );
  assert.equal(
    isAttendanceReminderUser({ name: 'Usman', email: 'other@example.com', role: 'ATTENDANCE_TAKER', isActive: true }),
    true
  );
  assert.equal(
    isAttendanceReminderUser({ name: 'Adeel Ahmed', email: 'adeel@gmail.com', role: 'ATTENDANCE_TAKER', isActive: true }),
    false
  );
  assert.equal(
    isAttendanceReminderUser({ name: 'Usman Salahudin', email: 'usman@gmail.com', role: 'DATA_ENTRY', isActive: true }),
    false
  );
  assert.equal(
    isAttendanceReminderUser({ name: 'Fahad Rasheed', email: 'fahad@pixxtechnologies.com', role: 'ADMIN', isActive: true }),
    false
  );
  assert.equal(
    isAttendanceReminderUser({ name: 'Usman Salahudin', email: 'usman1@gmail.com', role: 'ATTENDANCE_TAKER', isActive: false }),
    false
  );
});

test('attendance reminder sanitizer and due-time scheduler validate and trigger accurately', () => {
  const defaults = getDefaultReminderConfig();
  assert.equal(defaults.enabled, true);
  assert.ok(defaults.schedules.length >= 2);

  assert.match(sanitizeReminderConfig({ schedules: [{ time: '99:00', office: 'ALL' }] }).error, /HH:mm/);
  assert.match(sanitizeReminderConfig({ schedules: [{ time: '13:00', office: 'INVALID' }] }).error, /office/);

  const saved = sanitizeReminderConfig({
    enabled: true,
    soundEnabled: true,
    onlyWhenUnmarked: true,
    schedules: [
      { id: 'r2', time: '15:00', office: 'AMIN_PARK', label: 'Afternoon shift', enabled: true },
      { id: 'r1', time: '13:30', office: 'BAHRIA', label: 'Bahria open', enabled: true },
      { id: 'r3', time: '13:35', office: 'ALL', label: 'Muted one', enabled: false },
    ],
  });
  assert.equal(saved.error, undefined);
  assert.deepEqual(saved.config.schedules.map((s) => s.id), ['r1', 'r3', 'r2']);

  const dueAt1335 = getDueAttendanceReminders({
    config: saved.config,
    nowTime: '13:35',
    dateStr: '2026-12-22',
    firedKeys: new Set(),
    unmarkedByOffice: { BAHRIA: 2, AMIN_PARK: 4 },
  });
  assert.deepEqual(dueAt1335.map((d) => d.id), ['r1']);

  // Does not refire once firedKeys contains the fireKey
  const afterFired = getDueAttendanceReminders({
    config: saved.config,
    nowTime: '13:36',
    dateStr: '2026-12-22',
    firedKeys: new Set([dueAt1335[0].fireKey]),
    unmarkedByOffice: { BAHRIA: 2, AMIN_PARK: 4 },
  });
  assert.equal(afterFired.length, 0);

  // Skips when onlyWhenUnmarked=true and office has 0 unmarked staff
  const allMarked = getDueAttendanceReminders({
    config: saved.config,
    nowTime: '13:35',
    dateStr: '2026-12-22',
    firedKeys: new Set(),
    unmarkedByOffice: { BAHRIA: 0, AMIN_PARK: 4 },
  });
  assert.equal(allMarked.length, 0);
});
