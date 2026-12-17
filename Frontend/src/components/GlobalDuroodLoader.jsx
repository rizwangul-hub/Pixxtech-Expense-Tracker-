import React, { useEffect, useState } from 'react';
import { resetLoadingOperations, useGlobalLoading } from '../utils/loadingTracker.js';
import { DuroodLoader } from './DuroodLoader.jsx';

const SHOW_DELAY_MS = 120;
const HIDE_GRACE_MS = 180;

export function GlobalDuroodLoader({ suppress = false }) {
  const isActive = useGlobalLoading();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (suppress) {
      const resetTimer = setTimeout(() => {
        setVisible(false);
      }, 0);
      return () => clearTimeout(resetTimer);
    }

    if (isActive) {
      if (visible) return undefined;
      const showTimer = setTimeout(() => {
        setVisible(true);
      }, SHOW_DELAY_MS);
      return () => clearTimeout(showTimer);
    }

    if (!visible) return undefined;
    const hideTimer = setTimeout(() => {
      setVisible(false);
    }, HIDE_GRACE_MS);
    return () => clearTimeout(hideTimer);
  }, [isActive, suppress, visible]);

  useEffect(() => {
    const handlePageShow = (event) => {
      if (event.persisted) {
        resetLoadingOperations();
      }
    };
    window.addEventListener('pageshow', handlePageShow);
    return () => window.removeEventListener('pageshow', handlePageShow);
  }, []);

  return <DuroodLoader variant="overlay" visible={visible && !suppress} />;
}

export default GlobalDuroodLoader;
