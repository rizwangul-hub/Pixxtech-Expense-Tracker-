import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  DUROOD_SHARIF_TEXT,
  beginLoadingOperation,
  endLoadingOperation,
  resetLoadingOperations,
  getActiveLoadingCount,
  subscribeLoading,
  trackAsyncOperation,
} from '../src/utils/loadingTracker.js';

describe('loadingTracker', () => {
  beforeEach(() => {
    resetLoadingOperations();
  });

  it('exposes the exact Arabic Durood Sharif text', () => {
    assert.equal(DUROOD_SHARIF_TEXT, 'ﷺ صلى الله عليه وآله وسلم');
  });

  it('starts idle with zero active loading operations', () => {
    assert.equal(getActiveLoadingCount(), 0);
  });

  it('tracks overlapping operations and stays active until every request completes', () => {
    const tokenA = beginLoadingOperation();
    const tokenB = beginLoadingOperation();
    const tokenC = beginLoadingOperation();

    assert.equal(getActiveLoadingCount(), 3);

    endLoadingOperation(tokenA);
    assert.equal(getActiveLoadingCount(), 2);

    endLoadingOperation(tokenB);
    assert.equal(getActiveLoadingCount(), 1);

    endLoadingOperation(tokenC);
    assert.equal(getActiveLoadingCount(), 0);
  });

  it('handles duplicate or invalid endLoadingOperation calls idempotently', () => {
    const tokenA = beginLoadingOperation();
    const tokenB = beginLoadingOperation();
    assert.equal(getActiveLoadingCount(), 2);

    endLoadingOperation(null);
    endLoadingOperation(undefined);
    endLoadingOperation(tokenA);
    endLoadingOperation(tokenA);
    assert.equal(getActiveLoadingCount(), 1);

    endLoadingOperation(tokenB);
    assert.equal(getActiveLoadingCount(), 0);
  });

  it('hides loading state after trackAsyncOperation resolves or rejects', async () => {
    const result = await trackAsyncOperation(async () => {
      assert.equal(getActiveLoadingCount(), 1);
      return 'ok';
    });
    assert.equal(result, 'ok');
    assert.equal(getActiveLoadingCount(), 0);

    await assert.rejects(
      () =>
        trackAsyncOperation(async () => {
          assert.equal(getActiveLoadingCount(), 1);
          throw new Error('Network failure');
        }),
      /Network failure/,
    );
    assert.equal(getActiveLoadingCount(), 0);
  });

  it('keeps active state across overlapping trackAsyncOperation calls even if one errors early', async () => {
    const slow = trackAsyncOperation(
      () => new Promise((resolve) => setTimeout(() => resolve('slow-done'), 30)),
    );
    const fastFail = trackAsyncOperation(async () => {
      throw new Error('fast-error');
    });

    await assert.rejects(() => fastFail, /fast-error/);
    assert.equal(getActiveLoadingCount(), 1);

    assert.equal(await slow, 'slow-done');
    assert.equal(getActiveLoadingCount(), 0);
  });

  it('notifies subscribers on state transitions and supports unsubscribe', () => {
    let calls = 0;
    const unsubscribe = subscribeLoading(() => {
      calls += 1;
    });

    const token = beginLoadingOperation();
    endLoadingOperation(token);
    endLoadingOperation(token); // no-op should not emit again
    assert.equal(calls, 2);

    unsubscribe();
    const token2 = beginLoadingOperation();
    endLoadingOperation(token2);
    assert.equal(calls, 2);
  });
});
