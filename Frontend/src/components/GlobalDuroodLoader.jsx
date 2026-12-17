import React from 'react';
import { useGlobalLoading } from '../utils/loadingTracker.js';
import { DuroodLoader } from './DuroodLoader.jsx';

export function GlobalDuroodLoader({ suppress = false }) {
  const isLoading = useGlobalLoading();

  if (!isLoading || suppress) {
    return null;
  }

  return <DuroodLoader variant="overlay" />;
}

export default GlobalDuroodLoader;
