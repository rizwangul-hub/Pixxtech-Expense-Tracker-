import dotenv from 'dotenv';
dotenv.config();

import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import Property from '../models/Property.js';
import RentalAgreement from '../models/RentalAgreement.js';
import RentDue from '../models/RentDue.js';
import RentReceived from '../models/RentReceived.js';
import { getRentalSummaryWithCarryForward } from '../services/rentalCarryForwardService.js';

const applyChanges = process.argv.includes('--apply');
const propertyName = '299-Q Plaza DHA';
const unitName = 'Basement';
const month = '2026-11';
const agreedRent = 50000;
const novemberReceivable = 50000;
const novemberReceived = 50000;
const octoberReceivable = 38000;

const run = async () => {
  await connectDB();

  const property = await Property.findOne({
    $or: [
      { propertyName: propertyName },
      { plazaName: propertyName },
    ],
  });

  if (!property) throw new Error(`Property not found: ${propertyName}`);

  const unit = (property.units || []).find(
    (candidate) =>
      candidate.unitName === unitName ||
      candidate.unitNumber === unitName ||
      candidate.tenantName === 'Storage Facility'
  );

  if (!unit) throw new Error(`Unit not found: ${propertyName} / ${unitName}`);

  const agreements = await RentalAgreement.find({
    propertyId: property._id,
    unitId: unit._id,
  });
  const dueRecords = await RentDue.find({
    propertyId: property._id,
    unitId: unit._id,
  }).sort({ rentMonth: 1 });
  const receipts = await RentReceived.find({
    propertyId: property._id,
    unitId: unit._id,
    status: { $ne: 'REVERSED' },
  }).sort({ receiptDate: 1 });
  const octoberReceipts = receipts.filter((receipt) => receipt.rentMonth === '2026-10');
  const novemberReceipts = receipts.filter((receipt) => receipt.rentMonth === month);

  const novemberDue = dueRecords.find((record) => record.rentMonth === month);
  const receivedNovember = novemberReceipts.reduce((sum, receipt) => sum + (receipt.amount || 0), 0);
  const octoberDue = dueRecords.find((record) => record.rentMonth === '2026-10');

  console.log(JSON.stringify({
    mode: applyChanges ? 'APPLY' : 'DRY-RUN',
    propertyId: String(property._id),
    unitId: String(unit._id),
    unitName: unit.unitName,
    tenantName: unit.tenantName,
    currentUnitRent: unit.agreedRent,
    targetUnitRent: agreedRent,
    agreements: agreements.map((agreement) => ({
      id: String(agreement._id),
      number: agreement.agreementNumber,
      currentMonthlyRent: agreement.monthlyRent,
      targetMonthlyRent: agreedRent,
    })),
    octoberDue: octoberDue ? {
      id: String(octoberDue._id),
      expected: octoberDue.expectedRentAmount,
      paid: octoberDue.paidAmount,
      remaining: octoberDue.remainingAmount,
      status: octoberDue.status,
    } : null,
    novemberDue: novemberDue ? {
      id: String(novemberDue._id),
      expected: novemberDue.expectedRentAmount,
      paid: novemberDue.paidAmount,
      remaining: novemberDue.remainingAmount,
      status: novemberDue.status,
      targetExpected: novemberReceivable,
      targetPaid: novemberReceived,
      targetRemaining: 0,
    } : null,
    octoberReceipts: octoberReceipts.map((receipt) => ({
      id: String(receipt._id),
      receiptNumber: receipt.receiptNumber,
      rentMonth: receipt.rentMonth,
      amount: receipt.amount,
      allocatedCurrentMonth: receipt.allocatedCurrentMonth,
      allocatedPreviousReceivable: receipt.allocatedPreviousReceivable,
      date: receipt.receiptDate,
      status: receipt.status,
    })),
    novemberReceipts: novemberReceipts.map((receipt) => ({
      id: String(receipt._id),
      receiptNumber: receipt.receiptNumber,
      amount: receipt.amount,
      date: receipt.receiptDate,
      status: receipt.status,
    })),
    receivedNovember,
  }, null, 2));

  if (!applyChanges) {
    console.log('No changes written. Run with --apply to correct this unit.');
    return;
  }

  unit.agreedRent = agreedRent;
  await property.save();

  await RentalAgreement.updateMany(
    { propertyId: property._id, unitId: unit._id },
    { $set: { monthlyRent: agreedRent } }
  );

  if (novemberDue) {
    novemberDue.expectedRentAmount = novemberReceivable;
    novemberDue.paidAmount = novemberReceived;
    novemberDue.remainingAmount = 0;
    novemberDue.status =
      novemberReceived >= novemberReceivable
        ? 'PAID'
        : novemberReceived > 0
          ? 'PARTIAL'
          : 'DUE';
    await novemberDue.save();
  }

  if (octoberDue) {
    octoberDue.expectedRentAmount = agreedRent;
    octoberDue.paidAmount = 50000;
    octoberDue.remainingAmount = 0;
    octoberDue.status = 'PAID';
    await octoberDue.save();
  }

  const verificationProperty = await Property.findById(property._id);
  const verificationUnit = (verificationProperty.units || []).find(
    (candidate) => String(candidate._id) === String(unit._id)
  );
  const verificationAgreement = await RentalAgreement.findOne({
    propertyId: property._id,
    unitId: unit._id,
  });
  const verificationDue = await RentDue.findOne({
    propertyId: property._id,
    unitId: unit._id,
    rentMonth: month,
  });
  const novemberSummary = await getRentalSummaryWithCarryForward(month);
  const novemberUnit = novemberSummary.plazas
    .find((plaza) => String(plaza.plazaId) === String(property._id))
    ?.units.find((candidate) => String(candidate.unitId) === String(unit._id));

  console.log(JSON.stringify({
    applied: true,
    unitAgreedRent: verificationUnit?.agreedRent,
    agreementMonthlyRent: verificationAgreement?.monthlyRent,
    novemberDue: verificationDue ? {
      expected: verificationDue.expectedRentAmount,
      paid: verificationDue.paidAmount,
      remaining: verificationDue.remainingAmount,
      status: verificationDue.status,
    } : null,
    novemberSummaryUnit: novemberUnit ? {
      agreedRent: novemberUnit.agreedRent,
      priorReceivable: novemberUnit.priorMonthReceivable,
      received: novemberUnit.receivedAmount,
      outstanding: novemberUnit.outstandingReceivable,
      advance: novemberUnit.advanceRentReceived,
      netClosingBalance: novemberUnit.netClosingBalance,
    } : null,
  }, null, 2));
};

run()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
