import express from 'express';
import { authenticate, authorize } from '../middleware/auth.js';
import {
  getDailyAttendance,
  markAttendance,
  bulkMarkAttendance,
  getMonthlyAttendanceSummary,
} from '../controllers/attendanceController.js';

import {
  getTakerSheet,
  markTakerAttendance,
  downloadTakerPdf,
  getTakerReminder,
  updateTakerReminder,
} from '../controllers/attendanceTakerController.js';

const router = express.Router();

router.use(authenticate);

// Mobile attendance screen (ATTENDANCE_TAKER role, and staff managers)
const takerRoles = authorize('ATTENDANCE_TAKER', 'ADMIN', 'VERIFIER', 'DATA_ENTRY');
router.get('/taker/sheet', takerRoles, getTakerSheet);
router.post('/taker/mark', takerRoles, markTakerAttendance);
router.get('/taker/pdf', takerRoles, downloadTakerPdf);
router.get('/taker/reminder', takerRoles, getTakerReminder);
router.put('/taker/reminder', takerRoles, updateTakerReminder);

// Existing HR attendance editor: not available to attendance takers
router.use(authorize('ADMIN', 'VERIFIER', 'DATA_ENTRY'));

router.get('/daily', getDailyAttendance);
router.post('/mark', markAttendance);
router.post('/bulk-mark', bulkMarkAttendance);
router.get('/monthly-summary', getMonthlyAttendanceSummary);

export default router;
