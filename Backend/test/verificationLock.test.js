import test from 'node:test';
import assert from 'node:assert/strict';
import { isVerificationLockStale, VERIFICATION_LOCK_STALE_MS } from '../controllers/verificationController.js';

test('a verification lock expires after five minutes', () => {
  const now = new Date('2026-12-12T10:00:00Z');
  assert.equal(VERIFICATION_LOCK_STALE_MS, 5 * 60 * 1000);
  assert.equal(isVerificationLockStale(new Date('2026-12-12T09:58:00Z'), now), false);
  assert.equal(isVerificationLockStale(new Date('2026-12-12T09:54:59Z'), now), true);
});

test('a verification lock with no valid start time is treated as stale', () => {
  assert.equal(isVerificationLockStale(null), true);
  assert.equal(isVerificationLockStale('not a date'), true);
});
