import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isCountableAttendanceAbsence,
  isSundayDate,
  isSundayDutyEmployee,
} from '../utils/attendanceRules.js';
import { calculateMonthlyPayrollRecord } from '../services/staffPayrollService.js';

test('only Adeel and Usman have countable absences on Sundays', () => {
  const sundayAbsence = { status: 'ABSENT', dateStr: '2026-12-20' };

  assert.equal(isSundayDate(sundayAbsence.dateStr), true);
  assert.equal(isSundayDutyEmployee({ name: 'Adeel Ahmad' }), true);
  assert.equal(isSundayDutyEmployee({ name: 'Usman Salah Udin' }), true);
  assert.equal(isCountableAttendanceAbsence({ name: 'Adeel Ahmad' }, sundayAbsence), true);
  assert.equal(isCountableAttendanceAbsence({ name: 'Usman Salahudin' }, sundayAbsence), true);
  assert.equal(isCountableAttendanceAbsence({ name: 'Sarfraz Khan' }, sundayAbsence), false);
  assert.equal(isCountableAttendanceAbsence({ name: 'Samina Iqbal' }, sundayAbsence), false);
});

test('non-Sunday absences remain countable in payroll LOP calculations', () => {
  const payroll = calculateMonthlyPayrollRecord(
    { name: 'Sarfraz Khan', basicSalary: 30000 },
    [
      { status: 'ABSENT', dateStr: '2026-12-20' },
      { status: 'ABSENT', dateStr: '2026-12-19' },
    ],
    '2026-12'
  );

  assert.equal(payroll.lopDays, 1);
  assert.equal(payroll.totalSalaryDays, 29);

  const sundayDutyPayroll = calculateMonthlyPayrollRecord(
    { name: 'Usman Salah Udin', basicSalary: 30000 },
    [{ status: 'ABSENT', dateStr: '2026-12-20' }],
    '2026-12'
  );
  assert.equal(sundayDutyPayroll.lopDays, 1);
});
