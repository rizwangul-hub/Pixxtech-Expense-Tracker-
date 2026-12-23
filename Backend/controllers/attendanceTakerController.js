import Attendance from '../models/Attendance.js';
import Employee from '../models/Employee.js';
import User from '../models/User.js';
import { apiSuccess, apiError } from '../utils/apiResponse.js';
import { launchPdfBrowser } from '../utils/puppeteerLauncher.js';
import {
  buildMarkUpdate,
  buildSheetRow,
  filterOfficeEmployees,
  formatLongDate,
  formatTime12h,
  getAttendanceTimeLimit,
  getDefaultReminderConfig,
  isAttendanceDateAllowed,
  isAttendanceEligibleForOffice,
  isAttendanceReminderUser,
  getPakistanNow,
  resolveOffice,
  sanitizeReminderConfig,
  summarizeRows,
} from '../services/attendanceTakerService.js';

const loadOfficeSheet = async (office, dateStr) => {
  const employees = await Employee.find({ isActive: true })
    .select('name designation department joiningDate shiftOpeningTime shiftClosingTime')
    .lean();
  const eligibleIds = employees
    .filter((emp) => isAttendanceEligibleForOffice(emp, office.key))
    .map((emp) => emp._id);
  const records = eligibleIds.length
    ? await Attendance.find({
        dateStr,
        employeeId: { $in: eligibleIds },
      }).lean()
    : [];
  const byEmployee = new Map(records.map((rec) => [String(rec.employeeId), rec]));
  const officeEmployees = filterOfficeEmployees(employees, office.key, dateStr, {
    recordedEmployeeIds: byEmployee,
  });
  const rows = officeEmployees.map((emp) => buildSheetRow(emp, byEmployee.get(String(emp._id)), dateStr));
  return { rows, summary: summarizeRows(rows) };
};

const readSheetParams = (req, res) => {
  const office = resolveOffice(req.query.office);
  if (!office) {
    apiError(res, 'Office must be AMIN_PARK or BAHRIA.', 400);
    return null;
  }
  const now = getPakistanNow();
  const dateStr = req.query.date ? String(req.query.date).trim() : now.dateStr;
  if (!isAttendanceDateAllowed(dateStr, now.dateStr)) {
    apiError(res, 'Choose a valid date that is not in the future.', 400);
    return null;
  }
  return { office, dateStr, now };
};

/**
 * @desc    Attendance sheet for one office and date (mobile attendance screen)
 * @route   GET /api/staff/attendance/taker/sheet?office=AMIN_PARK|BAHRIA&date=YYYY-MM-DD
 */
export const getTakerSheet = async (req, res) => {
  try {
    const params = readSheetParams(req, res);
    if (!params) return undefined;
    const { office, dateStr, now } = params;
    const { rows, summary } = await loadOfficeSheet(office, dateStr);

    return apiSuccess(res, {
      office: office.key,
      officeLabel: office.label,
      dateStr,
      today: now.dateStr,
      nowTime: now.time,
      canEdit: true,
      rows,
      summary,
    }, `${office.label} attendance for ${dateStr}.`);
  } catch (error) {
    console.error('[Attendance Taker Sheet Error]:', error);
    return apiError(res, 'Failed to load the attendance sheet.', 500);
  }
};

/**
 * @desc    Save one employee's attendance for the selected date (Pakistan time). Saves immediately.
 * @route   POST /api/staff/attendance/taker/mark
 * @body    { office, employeeId, action: IN|HALF_DAY|ABSENT|LEAVE|CLEAR, arrivalTime? }
 */
export const markTakerAttendance = async (req, res) => {
  try {
    const { office: officeParam, employeeId, action, arrivalTime, departureTime, date: requestedDate } = req.body || {};
    const office = resolveOffice(officeParam);
    if (!office) return apiError(res, 'Office must be AMIN_PARK or BAHRIA.', 400);
    if (!employeeId || !/^[a-f\d]{24}$/i.test(String(employeeId))) {
      return apiError(res, 'A valid employee is required.', 400);
    }

    const emp = await Employee.findById(employeeId)
      .select('name designation department joiningDate shiftOpeningTime shiftClosingTime isActive')
      .lean();
    if (!emp || !emp.isActive || !isAttendanceEligibleForOffice(emp, office.key)) {
      return apiError(res, `This employee is not on the ${office.label} list.`, 404);
    }

    const now = getPakistanNow();
    const dateStr = requestedDate ? String(requestedDate).trim() : now.dateStr;
    if (!isAttendanceDateAllowed(dateStr, now.dateStr)) {
      return apiError(res, 'Choose a valid attendance date that is not in the future.', 400);
    }
    const existing = await Attendance.findOne({ employeeId, dateStr }).lean();
    const result = buildMarkUpdate({
      action: String(action || '').toUpperCase(),
      arrivalTime,
      departureTime,
      emp,
      existing,
      dateStr,
      nowTime: getAttendanceTimeLimit(dateStr, now.dateStr, now.time),
    });
    if (result.error) return apiError(res, result.error, 400);

    if (result.clear) {
      await Attendance.deleteOne({ employeeId, dateStr });
      return apiSuccess(res, { row: buildSheetRow(emp, null, dateStr) }, `Attendance cleared for ${emp.name}.`);
    }

    const saved = await Attendance.findOneAndUpdate(
      { employeeId, dateStr },
      {
        $set: {
          ...result.update,
          employeeId,
          date: new Date(`${dateStr}T00:00:00Z`),
          dateStr,
          markedBy: req.user._id,
          markedByName: req.user.name || '',
          markedAt: new Date(),
        },
      },
      { upsert: true, returnDocument: 'after', runValidators: true }
    ).lean();

    return apiSuccess(res, { row: buildSheetRow(emp, saved, dateStr) }, `Attendance saved for ${emp.name}.`);
  } catch (error) {
    console.error('[Attendance Taker Mark Error]:', error);
    return apiError(res, 'Failed to save attendance.', 500);
  }
};

const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

const STATUS_STYLE = {
  PRESENT: { label: 'On time', bg: '#dcfce7', fg: '#166534' },
  LATE: { label: 'Late', bg: '#fef3c7', fg: '#92400e' },
  HALF_DAY: { label: 'Half day', bg: '#e0e7ff', fg: '#3730a3' },
  ABSENT: { label: 'Absent', bg: '#fee2e2', fg: '#991b1b' },
  LEAVE: { label: 'Leave', bg: '#e0f2fe', fg: '#075985' },
  NOT_MARKED: { label: 'Not marked', bg: '#f1f5f9', fg: '#475569' },
};

export const formatLateLabel = (minutes) => {
  const m = Math.max(0, Number(minutes) || 0);
  if (m === 0) return '—';
  const h = Math.floor(m / 60);
  return h > 0 ? `${h}h ${m % 60}m` : `${m} min`;
};

export const buildAttendancePdfHtml = ({ officeLabel, dateStr, rows, summary, generatedBy, generatedAt }) => {
  const tiles = [
    ['Staff', summary.total, '#0f172a'],
    ['On time', summary.onTime, '#15803d'],
    ['Late', summary.late, '#b45309'],
    ['Half day', summary.halfDay, '#4338ca'],
    ['Absent', summary.absent, '#b91c1c'],
    ['Leave', summary.leave, '#0369a1'],
    ['Not marked', summary.notMarked, '#64748b'],
    ['Late minutes', formatLateLabel(summary.totalLateMinutes), '#b45309'],
  ];

  const bodyRows = rows.length
    ? rows
        .map((row, index) => {
          const style = STATUS_STYLE[row.status] || STATUS_STYLE.NOT_MARKED;
          return `<tr>
            <td class="num">${index + 1}</td>
            <td><div class="name">${escapeHtml(row.name)}</div><div class="desig">${escapeHtml(row.designation)}</div></td>
            <td class="c">${formatTime12h(row.shiftOpeningTime)}</td>
            <td class="c">${formatTime12h(row.shiftClosingTime)}</td>
            <td class="c strong">${row.arrivalTime ? formatTime12h(row.arrivalTime) : '—'}</td>
            <td class="c strong">${row.departureTime ? formatTime12h(row.departureTime) : '—'}</td>
            <td class="c ${row.lateMinutes > 0 ? 'late' : ''}">${formatLateLabel(row.lateMinutes)}</td>
            <td class="c"><span class="pill" style="background:${style.bg};color:${style.fg}">${style.label}</span></td>
            <td class="remarks">${escapeHtml(row.remarks)}</td>
          </tr>`;
        })
        .join('')
    : '<tr><td colspan="9" class="empty">No staff are listed for this office.</td></tr>';

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8" />
<style>
  @page { size: A4 landscape; margin: 10mm; }
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', Roboto, Arial, sans-serif; color: #0f172a; margin: 0; font-size: 11px; }
  .band { background: linear-gradient(120deg, #0f172a 0%, #312e81 60%, #4f46e5 100%); color: #fff; padding: 18px 22px; border-radius: 10px; }
  .band .brand { font-size: 10px; letter-spacing: 2px; text-transform: uppercase; opacity: .75; }
  .band h1 { margin: 4px 0 2px; font-size: 22px; }
  .band .date { font-size: 13px; opacity: .9; }
  .tiles { display: grid; grid-template-columns: repeat(8, 1fr); gap: 6px; margin: 14px 0; }
  .tile { border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px 6px; text-align: center; }
  .tile .v { font-size: 16px; font-weight: 700; }
  .tile .k { font-size: 8.5px; text-transform: uppercase; letter-spacing: .6px; color: #64748b; margin-top: 2px; }
  table { width: 100%; border-collapse: separate; border-spacing: 0; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; }
  th { background: #f8fafc; color: #475569; font-size: 9px; text-transform: uppercase; letter-spacing: .6px; text-align: left; padding: 8px; border-bottom: 1px solid #e2e8f0; }
  td { padding: 8px; border-bottom: 1px solid #f1f5f9; vertical-align: middle; }
  tr:last-child td { border-bottom: 0; }
  tr:nth-child(even) td { background: #fcfcfd; }
  .c { text-align: center; } th.c { text-align: center; }
  .num { width: 26px; color: #94a3b8; text-align: center; }
  .name { font-weight: 600; font-size: 11.5px; }
  .desig { color: #64748b; font-size: 9.5px; margin-top: 1px; }
  .strong { font-weight: 700; }
  .late { color: #b45309; font-weight: 700; }
  .pill { display: inline-block; padding: 3px 9px; border-radius: 999px; font-size: 9.5px; font-weight: 700; }
  .remarks { color: #475569; font-size: 10px; max-width: 140px; }
  .empty { text-align: center; color: #94a3b8; padding: 24px; }
  .note { margin-top: 10px; color: #64748b; font-size: 9.5px; }
  .foot { margin-top: 26px; display: flex; justify-content: space-between; align-items: flex-end; color: #64748b; font-size: 9.5px; }
  .sign { width: 200px; border-top: 1px solid #94a3b8; padding-top: 4px; text-align: center; }
</style></head>
<body>
  <div class="band">
    <div class="brand">Pixx Technologies · Staff Attendance</div>
    <h1>${escapeHtml(officeLabel)}</h1>
    <div class="date">${escapeHtml(formatLongDate(dateStr))}</div>
  </div>
  <div class="tiles">
    ${tiles.map(([k, v, color]) => `<div class="tile"><div class="v" style="color:${color}">${escapeHtml(v)}</div><div class="k">${k}</div></div>`).join('')}
  </div>
  <table>
    <thead><tr>
      <th class="c">#</th><th>Employee</th><th class="c">Shift in</th><th class="c">Shift out</th>
      <th class="c">Time in</th><th class="c">Time out</th><th class="c">Late by</th><th class="c">Status</th><th>Remarks</th>
    </tr></thead>
    <tbody>${bodyRows}</tbody>
  </table>
  <div class="note">Late time is counted after a 15-minute grace period from each employee's shift start.</div>
  <div class="foot">
    <div>Generated by ${escapeHtml(generatedBy || '—')} on ${escapeHtml(generatedAt)} (Pakistan time)</div>
    <div class="sign">Checked by</div>
  </div>
</body></html>`;
};

/**
 * @desc    Download an office's daily attendance as PDF
 * @route   GET /api/staff/attendance/taker/pdf?office=AMIN_PARK|BAHRIA&date=YYYY-MM-DD
 */
export const downloadTakerPdf = async (req, res) => {
  let browser;
  try {
    const params = readSheetParams(req, res);
    if (!params) return undefined;
    const { office, dateStr, now } = params;
    const { rows, summary } = await loadOfficeSheet(office, dateStr);

    const html = buildAttendancePdfHtml({
      officeLabel: office.label,
      dateStr,
      rows,
      summary,
      generatedBy: req.user?.name,
      generatedAt: `${now.dateStr} ${formatTime12h(now.time)}`,
    });

    browser = await launchPdfBrowser();
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'domcontentloaded' });
    const pdf = await page.pdf({
      format: 'A4',
      landscape: true,
      printBackground: true,
      margin: { top: '10mm', right: '10mm', bottom: '10mm', left: '10mm' },
    });

    const fileName = `${office.label.replace(/\s+/g, '_')}_Attendance_${dateStr}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename=${fileName}`);
    return res.status(200).send(Buffer.from(pdf));
  } catch (error) {
    console.error('[Attendance Taker PDF Error]:', error);
    if (!res.headersSent) return apiError(res, `PDF generation failed: ${error.message}`, 500);
    return undefined;
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
};

const formatUserReminderConfig = (stored) => {
  if (!stored || !stored.updatedAt) {
    return getDefaultReminderConfig();
  }
  return {
    enabled: stored.enabled !== false,
    soundEnabled: stored.soundEnabled !== false,
    onlyWhenUnmarked: Boolean(stored.onlyWhenUnmarked),
    schedules: Array.isArray(stored.schedules)
      ? stored.schedules.map((item) => ({
          id: item.id,
          time: item.time,
          office: item.office || 'ALL',
          label: item.label || '',
          enabled: item.enabled !== false,
        }))
      : [],
    updatedAt: stored.updatedAt,
  };
};

/**
 * @desc    Get attendance notification reminder schedule (enabled strictly for Usman)
 * @route   GET /api/staff/attendance/taker/reminder
 */
export const getTakerReminder = async (req, res) => {
  try {
    const eligible = isAttendanceReminderUser(req.user);
    if (!eligible) {
      return apiSuccess(
        res,
        { eligible: false, config: null },
        'Attendance reminders are configured only for Usman.'
      );
    }

    const userDoc = await User.findById(req.user._id).select('attendanceReminder').lean();
    return apiSuccess(
      res,
      {
        eligible: true,
        config: formatUserReminderConfig(userDoc?.attendanceReminder),
      },
      'Attendance reminder settings loaded.'
    );
  } catch (error) {
    console.error('[Attendance Taker Reminder Get Error]:', error);
    return apiError(res, 'Failed to load attendance reminder settings.', 500);
  }
};

/**
 * @desc    Save attendance notification reminder schedule (strictly for Usman)
 * @route   PUT /api/staff/attendance/taker/reminder
 */
export const updateTakerReminder = async (req, res) => {
  try {
    if (!isAttendanceReminderUser(req.user)) {
      return apiError(res, 'Attendance notification reminders are only enabled for Usman.', 403);
    }

    const result = sanitizeReminderConfig(req.body || {});
    if (result.error) return apiError(res, result.error, 400);

    const payload = {
      ...result.config,
      updatedAt: new Date(),
    };

    const updated = await User.findByIdAndUpdate(
      req.user._id,
      { $set: { attendanceReminder: payload } },
      { returnDocument: 'after' }
    )
      .select('attendanceReminder')
      .lean();

    return apiSuccess(
      res,
      {
        eligible: true,
        config: formatUserReminderConfig(updated?.attendanceReminder || payload),
      },
      'Attendance notification reminders saved.'
    );
  } catch (error) {
    console.error('[Attendance Taker Reminder Update Error]:', error);
    return apiError(res, 'Failed to save attendance reminder settings.', 500);
  }
};
