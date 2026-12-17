import React, { useEffect } from 'react';
import {
  DUROOD_SHARIF_TEXT,
  beginLoadingOperation,
  endLoadingOperation,
} from '../utils/loadingTracker.js';

export function SuspenseLoadingBridge() {
  useEffect(() => {
    const token = beginLoadingOperation();
    return () => endLoadingOperation(token);
  }, []);

  return null;
}

export function DuroodLoader({
  variant = 'overlay',
  className = '',
  textClassName = '',
  visible = true,
}) {
  if (variant === 'inline') {
    return (
      <span
        role="status"
        aria-live="polite"
        aria-busy="true"
        dir="rtl"
        lang="ar"
        className={`durood-text durood-fade-in durood-pulse inline-flex items-center justify-center font-bold leading-none select-none ${className}`}
      >
        {DUROOD_SHARIF_TEXT}
      </span>
    );
  }

  if (variant === 'section') {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        className={`flex items-center justify-center py-6 px-4 text-center durood-fade-in select-none ${className}`}
      >
        <p
          dir="rtl"
          lang="ar"
          className={`durood-text durood-pulse text-lg sm:text-xl font-bold leading-relaxed ${textClassName}`}
        >
          {DUROOD_SHARIF_TEXT}
        </p>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy={visible}
      aria-hidden={!visible}
      className={`durood-global-overlay ${visible ? 'is-visible' : ''} ${className}`}
    >
      <p
        dir="rtl"
        lang="ar"
        className={`durood-text durood-global-text durood-pulse ${textClassName}`}
      >
        {DUROOD_SHARIF_TEXT}
      </p>
    </div>
  );
}

export default DuroodLoader;
