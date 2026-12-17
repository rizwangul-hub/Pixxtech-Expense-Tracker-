import React from 'react';
import { DUROOD_SHARIF_TEXT } from '../utils/loadingTracker.js';

export function DuroodLoader({
  variant = 'section',
  className = '',
  textClassName = '',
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

  if (variant === 'fullscreen') {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        className={`fixed inset-0 z-50 w-screen h-screen bg-slate-50 flex items-center justify-center p-4 durood-fade-in select-none ${className}`}
      >
        <div className="bg-white border border-slate-200 shadow-lg rounded-2xl px-8 py-6 sm:px-12 sm:py-8 text-center max-w-md w-full">
          <p
            dir="rtl"
            lang="ar"
            className={`durood-text durood-pulse text-2xl sm:text-3xl font-bold text-slate-900 leading-relaxed ${textClassName}`}
          >
            {DUROOD_SHARIF_TEXT}
          </p>
        </div>
      </div>
    );
  }

  if (variant === 'overlay') {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        className={`fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/15 backdrop-blur-[1.5px] px-4 pointer-events-none durood-fade-in ${className}`}
      >
        <div className="bg-white/95 border border-emerald-200 shadow-2xl rounded-2xl px-7 py-5 sm:px-10 sm:py-6 text-center max-w-sm sm:max-w-md border-b-4 border-b-emerald-600">
          <p
            dir="rtl"
            lang="ar"
            className={`durood-text durood-pulse text-xl sm:text-2xl font-bold text-slate-900 leading-relaxed select-none ${textClassName}`}
          >
            {DUROOD_SHARIF_TEXT}
          </p>
        </div>
      </div>
    );
  }

  // Default: 'section'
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
        className={`durood-text durood-pulse text-lg sm:text-xl font-bold text-slate-900 leading-relaxed ${textClassName}`}
      >
        {DUROOD_SHARIF_TEXT}
      </p>
    </div>
  );
}

export default DuroodLoader;
