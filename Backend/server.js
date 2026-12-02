import { applyCpanelStdinGuard } from './utils/cpanelRuntimeFix.js';
import dotenv from 'dotenv';
import express from 'express';
import cors from 'cors';
import connectDB from './config/db.js';
import { isCorsOriginAllowed } from './config/communicationCors.js';

import authRoutes from './routes/authRoutes.js';
import transactionRoutes from './routes/transactionRoutes.js';
import rentRoutes from './routes/rentRoutes.js';
import accountRoutes from './routes/accountRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import reportRoutes from './routes/reportRoutes.js';
import monthlyReportRoutes from './routes/monthlyReportRoutes.js';
import userRoutes from './routes/userRoutes.js';
import propertyRoutes from './routes/propertyRoutes.js';
import unitRoutes from './routes/unitRoutes.js';
import tenantRoutes from './routes/tenantRoutes.js';
import agreementRoutes from './routes/agreementRoutes.js';
import rentDueRoutes from './routes/rentDueRoutes.js';
import transferRoutes from './routes/transferRoutes.js';
import rentReceivedRoutes from './routes/rentReceivedRoutes.js';
import voucherRoutes from './routes/voucherRoutes.js';
import otherIncomeRoutes from './routes/otherIncomeRoutes.js';
import verificationRoutes from './routes/verificationRoutes.js';
import ledgerRoutes from './routes/ledgerRoutes.js';
import uploadRoutes from './routes/uploadRoutes.js';
import staffRoutes from './routes/staffRoutes.js';
import attendanceRoutes from './routes/attendanceRoutes.js';
import payrollRoutes from './routes/payrollRoutes.js';
import communicationRoutes from './routes/communicationRoutes.js';
import auditLogRoutes from './routes/auditLogRoutes.js';
import aiRoutes from './routes/aiRoutes.js';
import systemRoutes from './routes/systemRoutes.js';
import bankStatementRoutes from './routes/bankStatementRoutes.js';

// Load environment variables
dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

// Security: Hide Express header
app.disable('x-powered-by');

app.use(
  cors({
    origin: (origin, callback) => callback(null, isCorsOriginAllowed(origin)),
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'X-CSRF-Token'],
    optionsSuccessStatus: 204,
  })
);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// 2. Serverless DB Connection Middleware
app.use(async (req, res, next) => {
  // Skip DB connection check for health check or favicon
  if (req.path === '/' || req.path === '/api/health' || req.path === '/favicon.ico') {
    return next();
  }
  try {
    await connectDB();
    next();
  } catch (error) {
    console.error('[Serverless DB Middleware Error]:', error.message);
    return res.status(500).json({
      success: false,
      message: 'Database connection failed. Please ensure MONGO_URI is configured correctly in Vercel settings and network access allows connections.',
      error: error.message,
    });
  }
});

// Health Check Endpoint
app.get('/', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Pixx Technologies Expense Tracker API is running.',
  });
});

app.get('/api/health', (req, res) => {
  res.status(200).json({
    status: 'online',
    timestamp: new Date().toISOString(),
    service: 'Pixx Technologies Property Funds & Expense API',
    runtimePatch: 'cpanel-pdf-v2',
  });
});

app.get('/favicon.ico', (req, res) => {
  res.status(204).end();
});

// Mount Routes
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/audit-logs', auditLogRoutes);
app.use('/api/properties', propertyRoutes);
app.use('/api/units', unitRoutes);
app.use('/api/tenants', tenantRoutes);
app.use('/api/agreements', agreementRoutes);
app.use('/api/rent-due', rentDueRoutes);
app.use('/api/rent-received', rentReceivedRoutes);
app.use('/api/transactions', transactionRoutes);
app.use('/api/vouchers', voucherRoutes);
app.use('/api/other-income', otherIncomeRoutes);
app.use('/api/rent', rentRoutes);
app.use('/api/accounts', accountRoutes);
app.use('/api/transfers', transferRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/monthly-reports', monthlyReportRoutes);
app.use('/api/verification', verificationRoutes);
app.use('/api/ledgers', ledgerRoutes);
app.use('/api/uploads', uploadRoutes);
app.use('/api/staff', staffRoutes);
app.use('/api/staff/attendance', attendanceRoutes);
app.use('/api/staff/payroll', payrollRoutes);
app.use('/api/communications', communicationRoutes);
app.use('/api/ai', aiRoutes);
// Defensive alias for clients or proxies with duplicate /api prefixes
app.use('/api/api/ai', aiRoutes);
app.use('/api/system', systemRoutes);
app.use('/api/bank-statements', bankStatementRoutes);
app.use('/api/monthly-reports/bank-statements', bankStatementRoutes);

// 404 Not Found Handler
app.use((req, res, next) => {
  res.status(404).json({
    success: false,
    message: `Resource not found: ${req.method} ${req.originalUrl}`,
  });
});

// Global Error Handler
app.use((err, req, res, next) => {
  console.error('[Server Error]:', err.stack || err.message);
  res.status(err.status || 500).json({
    success: false,
    message: err.status && err.status < 500 ? err.message : 'Internal Server Error',
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack }),
  });
});

// Start Server locally if not running as a Vercel Serverless Function
if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    applyCpanelStdinGuard();
    console.log(`\n======================================================`);
    console.log(`  PIXX TECHNOLOGIES EXPENSE TRACKER API READY`);
    console.log(`  Server running on http://localhost:${PORT}`);
    console.log(`======================================================\n`);
  });
}

export default app;
