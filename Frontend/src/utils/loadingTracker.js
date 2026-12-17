import { useSyncExternalStore } from 'react';

export const DUROOD_SHARIF_TEXT = 'ﷺ صلى الله عليه وآله وسلم';

const activeTokens = new Set();
const listeners = new Set();

const emitChange = () => {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Ignore subscriber errors during state notification
    }
  });
};

export const beginLoadingOperation = () => {
  const token = Symbol('loading-op');
  activeTokens.add(token);
  emitChange();
  return token;
};

export const endLoadingOperation = (token) => {
  if (!token) return;
  if (activeTokens.delete(token)) {
    emitChange();
  }
};

export const resetLoadingOperations = () => {
  if (activeTokens.size > 0) {
    activeTokens.clear();
    emitChange();
  }
};

export const getActiveLoadingCount = () => activeTokens.size;

export const subscribeLoading = (listener) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const trackAsyncOperation = async (operation) => {
  const token = beginLoadingOperation();
  try {
    return typeof operation === 'function' ? await operation() : await operation;
  } finally {
    endLoadingOperation(token);
  }
};

export const useGlobalLoading = () => {
  const activeCount = useSyncExternalStore(
    subscribeLoading,
    getActiveLoadingCount,
    () => 0
  );
  return activeCount > 0;
};
