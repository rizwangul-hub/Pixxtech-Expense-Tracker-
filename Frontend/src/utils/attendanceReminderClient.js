const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;
const FIRED_STORAGE_KEY = 'attendance_reminder_fired_v1';

export const isUsmanAttendanceUser = (user) => {
  if (!user || String(user.role || '').toUpperCase() !== 'ATTENDANCE_TAKER') return false;
  const email = String(user.email || '').trim().toLowerCase();
  const name = String(user.name || '').trim();
  return email === 'usman1@gmail.com' || /\busman\b/i.test(name);
};

export const getPakistanNowParts = (now = new Date()) => {
  const iso = new Date(now.getTime() + PKT_OFFSET_MS).toISOString();
  return { dateStr: iso.slice(0, 10), time: iso.slice(11, 16) };
};

export const getFiredReminderKeys = (todayDateStr) => {
  try {
    const raw = JSON.parse(localStorage.getItem(FIRED_STORAGE_KEY) || '[]');
    if (!Array.isArray(raw)) return new Set();
    const todayPrefix = `${todayDateStr}:`;
    const kept = raw.filter((key) => typeof key === 'string' && key.startsWith(todayPrefix));
    if (kept.length !== raw.length) {
      localStorage.setItem(FIRED_STORAGE_KEY, JSON.stringify(kept));
    }
    return new Set(kept);
  } catch {
    return new Set();
  }
};

export const markReminderKeyFired = (fireKey, todayDateStr) => {
  try {
    const set = getFiredReminderKeys(todayDateStr);
    set.add(fireKey);
    localStorage.setItem(FIRED_STORAGE_KEY, JSON.stringify([...set]));
  } catch {
    // ignore storage errors
  }
};

const toMinutes = (hhmm) => {
  const [h, m] = String(hhmm || '').split(':').map(Number);
  return h * 60 + m;
};

export const findDueClientReminders = ({
  config,
  nowTime,
  dateStr,
  firedKeys,
  currentOffice,
  notMarkedCount,
  windowMinutes = 15,
}) => {
  if (!config?.enabled || !/^\d{2}:\d{2}$/.test(nowTime || '') || !dateStr) return [];
  const nowMin = toMinutes(nowTime);
  const due = [];

  for (const item of config.schedules || []) {
    if (!item?.enabled || !/^\d{2}:\d{2}$/.test(item.time || '')) continue;
    const diff = nowMin - toMinutes(item.time);
    if (diff < 0 || diff > windowMinutes) continue;

    const fireKey = `${dateStr}:${item.id || item.time}:${item.time}`;
    if (firedKeys.has(fireKey)) continue;

    if (
      config.onlyWhenUnmarked &&
      (item.office === 'ALL' || item.office === currentOffice) &&
      typeof notMarkedCount === 'number' &&
      notMarkedCount <= 0
    ) {
      continue;
    }

    due.push({ ...item, fireKey });
  }

  return due;
};

export const playReminderChime = () => {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [880, 1174.66];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = ctx.currentTime + idx * 0.16;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.3);
    });
    setTimeout(() => ctx.close().catch(() => {}), 800);
  } catch {
    // ignore audio restrictions
  }
};

export const sendBrowserAttendanceNotification = async ({ title, body, tag }) => {
  try {
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate([200, 100, 200]);
    }
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') {
      return false;
    }

    const options = {
      body,
      icon: '/pixxtech-icon-192.png',
      badge: '/pixxtech-icon-192.png',
      tag: tag || `attendance-reminder-${Date.now()}`,
      renotify: true,
      requireInteraction: true,
      vibrate: [200, 100, 200],
      data: { url: '/' },
    };

    if ('serviceWorker' in navigator) {
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise((resolve) => setTimeout(() => resolve(null), 1000)),
      ]);
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, options);
        return true;
      }
    }

    // Fallback when SW registration is not active yet
    const notif = new Notification(title, options);
    notif.onclick = () => {
      window.focus();
      notif.close();
    };
    return true;
  } catch {
    return false;
  }
};
