import React, { useEffect, useState } from 'react';
import { Lock, Mail, ArrowRight, AlertCircle, Eye, EyeOff, Download, X } from 'lucide-react';
import { authAPI } from '../services/api.js';
import { DuroodLoader } from './DuroodLoader.jsx';
import logo from '../assets/image/logo.png';

export const LoginForm = ({ onLoginSuccess }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [portalHover, setPortalHover] = useState(false);
  const [installPrompt, setInstallPrompt] = useState(null);
  const [showInstallHelp, setShowInstallHelp] = useState(false);
  const [isInstalled, setIsInstalled] = useState(
    () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone
  );

  useEffect(() => {
    const handleInstallPrompt = (event) => {
      event.preventDefault();
      setInstallPrompt(event);
    };
    const handleInstalled = () => {
      setIsInstalled(true);
      setInstallPrompt(null);
      setShowInstallHelp(false);
    };

    window.addEventListener('beforeinstallprompt', handleInstallPrompt);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleInstallPrompt);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  const handleInstallApp = async () => {
    if (!installPrompt) {
      setShowInstallHelp((visible) => !visible);
      return;
    }
    await installPrompt.prompt();
    const { outcome } = await installPrompt.userChoice;
    if (outcome === 'accepted') setInstallPrompt(null);
  };

  const handleSubmit = async (e) => {
    if (e) e.preventDefault();
    setError(null);

    if (!email || !password) {
      setError('Please enter both email and password.');
      return;
    }

    try {
      setLoading(true);
      const res = await authAPI.login(email, password);
      localStorage.setItem('token', res.token);
      localStorage.setItem('user', JSON.stringify(res.user));
      onLoginSuccess(res.user);
    } catch (err) {
      setError(
        err.response?.data?.message || err.message || 'Login failed. Please check credentials.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleBackToPortal = () => {
    const PORTAL_URL = 'https://pixxtech.vercel.app';

    // If inside Central Portal iframe, notify parent portal and redirect the main window
    if (window.top && window.top !== window.self) {
      try {
        window.top.postMessage('PIXXTECH_RETURN', '*');
        window.top.location.href = PORTAL_URL;
      } catch (e) {
        window.location.href = PORTAL_URL;
      }
    } else {
      // If opened directly in a browser tab
      window.location.href = PORTAL_URL;
    }
  };

  return (
    <div className="min-h-[85vh] flex items-center justify-center p-4 bg-slate-50">
      <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-8 shadow-xl">
        <div className="mb-4 flex items-center justify-start">
          <button
            type="button"
            onClick={handleBackToPortal}
            onMouseEnter={() => setPortalHover(true)}
            onMouseLeave={() => setPortalHover(false)}
            className="inline-flex items-center gap-1.5 transition active:scale-95 cursor-pointer shadow-2xs"
            style={{
              backgroundColor: portalHover ? 'rgba(56, 189, 248, 0.22)' : 'rgba(56, 189, 248, 0.12)',
              border: '1px solid rgba(56, 189, 248, 0.4)',
              color: '#38BDF8',
              padding: '6px 14px',
              fontSize: '12px',
              fontWeight: 600,
              borderRadius: '8px',
              transition: 'all 0.15s ease',
            }}
            title="Return to Pixx Technologies Central Portal"
          >
            <span>← PixxTech Portal</span>
          </button>
        </div>

        <div className="text-center mb-8 flex flex-col items-center">
          <img
            src={logo}
            alt="Pixx Technologies Logo"
            className="h-24 w-auto object-contain mb-3 drop-shadow-sm"
          />
          <h1 className="text-2xl font-black tracking-tight text-slate-900">
            Pakistan Expense Tracker
          </h1>
          <p className="text-sm font-semibold text-slate-600 mt-1">
            by Pixx Technologies &bull; Property Funds & Expense Tracking System
          </p>
        </div>

        {!isInstalled && (
          <div className="mb-5">
            <button
              type="button"
              onClick={handleInstallApp}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 py-3 text-sm font-bold text-indigo-700 transition hover:bg-indigo-100"
              aria-expanded={showInstallHelp}
            >
              <Download className="h-4 w-4" />
              Install App / Add to Home Screen
            </button>
            {showInstallHelp && (
              <div className="relative mt-2 rounded-xl border border-slate-200 bg-slate-50 p-3 pr-9 text-xs leading-relaxed text-slate-700">
                <button
                  type="button"
                  onClick={() => setShowInstallHelp(false)}
                  className="absolute right-2 top-2 rounded p-1 text-slate-500 hover:bg-slate-200"
                  aria-label="Close install instructions"
                >
                  <X className="h-4 w-4" />
                </button>
                <p className="font-bold text-slate-900">Create an app shortcut</p>
                <p className="mt-1">
                  {window.navigator.userAgent.includes('iPhone') || window.navigator.userAgent.includes('iPad')
                    ? 'In Safari, tap Share, then choose “Add to Home Screen”.'
                    : 'Open your browser menu (⋮ or Share) and choose “Install app” or “Add to Home screen”.'}
                </p>
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="mb-5 p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs font-bold flex items-start gap-2.5">
            <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div className="leading-snug">{error}</div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5 text-sm">
          <div>
            <label className="block text-slate-800 font-bold mb-1.5 uppercase tracking-wider text-xs">
              Email Address
            </label>
            <div className="relative">
              <Mail className="w-5 h-5 text-slate-500 absolute left-3 top-3" />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="e.g. entry@pixxtechnologies.com"
                className="w-full bg-white border border-slate-300 rounded-xl pl-10 pr-3 py-3 text-sm font-semibold text-slate-900 placeholder-slate-400 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100 transition"
                required
              />
            </div>
          </div>

          <div>
            <label className="block text-slate-800 font-bold mb-1.5 uppercase tracking-wider text-xs">
              Password
            </label>
            <div className="relative">
              <Lock className="w-5 h-5 text-slate-500 absolute left-3 top-3" />
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full bg-white border border-slate-300 rounded-xl pl-10 pr-11 py-3 text-sm font-semibold text-slate-900 placeholder-slate-400 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100 transition"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((visible) => !visible)}
                className="absolute right-3 top-3 p-0.5 text-slate-500 hover:text-slate-800 transition"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                title={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3.5 mt-3 bg-blue-600 hover:bg-blue-700 text-white font-black rounded-xl shadow-md transition flex items-center justify-center gap-2 text-base text-white-keep disabled:opacity-50"
          >
            {loading ? (
              <DuroodLoader variant="inline" className="text-white-keep" />
            ) : (
              <>
                <span>Sign In to Dashboard</span>
                <ArrowRight className="w-5 h-5 text-white-keep" />
              </>
            )}
          </button>
        </form>

        <div className="mt-6 pt-4 border-t border-slate-100 text-center text-xs text-slate-400 font-medium">
          Pakistan Expense Tracker &bull; by Pixx Technologies
        </div>
      </div>
    </div>
  );
};

export default LoginForm;
