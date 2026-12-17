import React, { useEffect, useState } from 'react';
import { resetLoadingOperations, useGlobalLoading } from '../utils/loadingTracker.js';
import { DuroodLoader } from './DuroodLoader.jsx';

const FLICKER_DELAY_MS = 120;

export function GlobalDuroodLoader({ suppress = false }) {
  const isActive = useGlobalLoading();
  const [debouncedVisible, setDebouncedVisible] = useState(false);

  useEffect(() => {
    if (isActive && !suppress) {
      const showTimer = setTimeout(() => {
        setDebouncedVisible(true);
      }, FLICKER_DELAY_MS);
      return () => clearTimeout(showTimer);
    }

    const hideTimer = setTimeout(() => {
      setDebouncedVisible(false);
    }, 0);
    return () => clearTimeout(hideTimer);
  }, [isActive, suppress]);

  useEffect(() => {
    const handlePageShow = (event) => {
      if (event.persisted) {
        resetLoadingOperations();
      }
    };
    window.addEventListener('pageshow', handlePageShow);
    return () => window.removeEventListener('pageshow', handlePageShow);
  }, []);

  const isVisible = Boolean(isActive && !suppress && debouncedVisible);

  return <DuroodLoader variant="overlay" visible={isVisible} />;
}

export default GlobalDuroodLoader;
