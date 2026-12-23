import React, { useState } from 'react';
import { Bell, BellRing, Plus, Trash2, Volume2, VolumeX, X, Check } from 'lucide-react';

const OFFICE_OPTIONS = [
  { value: 'ALL', label: 'Both Offices' },
  { value: 'AMIN_PARK', label: 'Amin Park' },
  { value: 'BAHRIA', label: 'Bahria Town' },
];

export const AttendanceReminderModal = ({
  initialConfig,
  permission,
  saving,
  onRequestPermission,
  onTestNotification,
  onSave,
  onClose,
}) => {
  const [enabled, setEnabled] = useState(initialConfig?.enabled !== false);
  const [soundEnabled, setSoundEnabled] = useState(initialConfig?.soundEnabled !== false);
  const [onlyWhenUnmarked, setOnlyWhenUnmarked] = useState(Boolean(initialConfig?.onlyWhenUnmarked));
  const [schedules, setSchedules] = useState(() =>
    Array.isArray(initialConfig?.schedules) ? initialConfig.schedules.map((s) => ({ ...s })) : []
  );
  const [newTime, setNewTime] = useState('13:30');
  const [newOffice, setNewOffice] = useState('ALL');
  const [newLabel, setNewLabel] = useState('');
  const [formError, setFormError] = useState('');

  const handleAddSchedule = () => {
    setFormError('');
    if (!/^\d{2}:\d{2}$/.test(newTime)) {
      setFormError('Choose a valid time.');
      return;
    }
    if (schedules.length >= 12) {
      setFormError('Maximum 12 reminders allowed.');
      return;
    }
    const id = `rem-${Date.now()}-${newTime.replace(':', '')}`;
    setSchedules((prev) =>
      [...prev, { id, time: newTime, office: newOffice, label: newLabel.trim(), enabled: true }].sort((a, b) =>
        a.time.localeCompare(b.time)
      )
    );
    setNewLabel('');
  };

  const handleUpdateSchedule = (id, patch) => {
    setSchedules((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const handleRemoveSchedule = (id) => {
    setSchedules((prev) => prev.filter((item) => item.id !== id));
  };

  const handleSave = async () => {
    setFormError('');
    if (schedules.some((item) => !/^\d{2}:\d{2}$/.test(item.time || ''))) {
      setFormError('Every reminder must have a valid time.');
      return;
    }
    await onSave({ enabled, soundEnabled, onlyWhenUnmarked, schedules });
  };

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 p-3 sm:items-center" role="dialog" aria-modal="true" aria-label="Attendance Notification Reminders">
      <div className="att-modal max-h-[88vh] w-full max-w-md overflow-y-auto rounded-2xl border p-4 shadow-2xl">
        <div className="flex items-start justify-between gap-2 border-b pb-3 att-border">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white-keep">
              <BellRing size={18} />
            </div>
            <div>
              <h2 className="text-base font-bold att-text-primary">Attendance Reminders</h2>
              <p className="text-xs att-text-muted">Pakistan time alerts sent only to Usman</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="att-icon-btn rounded-lg border p-1.5"
            aria-label="Close reminder settings"
          >
            <X size={16} />
          </button>
        </div>

        <div className="mt-3 space-y-3">
          <div className="att-surface-muted flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold att-text-primary">
                Phone / Browser Alerts:{' '}
                <span className={permission === 'granted' ? 'att-chip-present' : 'att-chip-late'}>
                  {permission === 'granted'
                    ? 'Allowed'
                    : permission === 'denied'
                    ? 'Blocked in browser'
                    : permission === 'unsupported'
                    ? 'In-app alerts only'
                    : 'Not enabled'}
                </span>
              </p>
              <p className="mt-0.5 text-[11px] att-text-muted">
                {permission === 'denied'
                  ? 'Allow notifications for Pak Expense Tracker in your browser site settings.'
                  : 'Enable alerts so your phone notifies you at scheduled times.'}
              </p>
            </div>
            <div className="flex gap-1.5">
              {permission !== 'granted' && permission !== 'unsupported' && permission !== 'denied' && (
                <button
                  type="button"
                  onClick={onRequestPermission}
                  className="rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-bold text-white-keep"
                >
                  Allow
                </button>
              )}
              <button
                type="button"
                onClick={onTestNotification}
                className="att-icon-btn rounded-lg border px-2.5 py-1.5 text-xs font-semibold"
              >
                Test
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2">
            <label className="att-card flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2.5">
              <span className="flex items-center gap-2 text-xs font-semibold att-text-primary">
                <Bell size={15} className="text-indigo-500" />
                Enable daily attendance reminders
              </span>
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="h-4 w-4 accent-indigo-600"
              />
            </label>

            <label className="att-card flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2.5">
              <span className="flex items-center gap-2 text-xs font-semibold att-text-primary">
                {soundEnabled ? <Volume2 size={15} className="text-emerald-500" /> : <VolumeX size={15} className="att-text-muted" />}
                Play alert chime & vibrate
              </span>
              <input
                type="checkbox"
                checked={soundEnabled}
                onChange={(e) => setSoundEnabled(e.target.checked)}
                className="h-4 w-4 accent-indigo-600"
              />
            </label>

            <label className="att-card flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2.5">
              <span className="text-xs font-semibold att-text-primary">
                Only alert if staff are not marked yet
              </span>
              <input
                type="checkbox"
                checked={onlyWhenUnmarked}
                onChange={(e) => setOnlyWhenUnmarked(e.target.checked)}
                className="h-4 w-4 accent-indigo-600"
              />
            </label>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide att-text-muted">
              Scheduled Reminder Times ({schedules.length})
            </p>
            <div className="space-y-2">
              {schedules.length === 0 && (
                <p className="att-surface-muted rounded-xl border p-3 text-center text-xs att-text-muted">
                  No reminder times set yet. Add one below.
                </p>
              )}
              {schedules.map((item) => (
                <div key={item.id} className="att-card space-y-2 rounded-xl border p-2.5">
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={item.enabled !== false}
                      onChange={(e) => handleUpdateSchedule(item.id, { enabled: e.target.checked })}
                      className="h-4 w-4 shrink-0 accent-indigo-600"
                      aria-label={`Toggle reminder ${item.time}`}
                    />
                    <input
                      type="time"
                      value={item.time}
                      onChange={(e) => handleUpdateSchedule(item.id, { time: e.target.value })}
                      className="w-28 rounded-lg border px-2 py-1.5 text-xs font-bold"
                      aria-label="Reminder time"
                    />
                    <select
                      value={item.office || 'ALL'}
                      onChange={(e) => handleUpdateSchedule(item.id, { office: e.target.value })}
                      className="min-w-0 flex-1 rounded-lg border px-2 py-1.5 text-xs font-semibold"
                      aria-label="Reminder office"
                    >
                      {OFFICE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => handleRemoveSchedule(item.id)}
                      className="rounded-lg p-1.5 text-rose-500"
                      aria-label={`Remove reminder ${item.time}`}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                  <input
                    type="text"
                    value={item.label || ''}
                    maxLength={80}
                    placeholder="Reminder note (optional)"
                    onChange={(e) => handleUpdateSchedule(item.id, { label: e.target.value })}
                    className="w-full rounded-lg border px-2.5 py-1.5 text-xs"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="att-surface-muted space-y-2 rounded-xl border p-3">
            <p className="text-xs font-bold att-text-primary">Add New Reminder</p>
            <div className="flex gap-2">
              <input
                type="time"
                value={newTime}
                onChange={(e) => setNewTime(e.target.value)}
                className="w-28 rounded-lg border px-2 py-2 text-xs font-bold"
                aria-label="New reminder time"
              />
              <select
                value={newOffice}
                onChange={(e) => setNewOffice(e.target.value)}
                className="min-w-0 flex-1 rounded-lg border px-2 py-2 text-xs font-semibold"
                aria-label="New reminder office"
              >
                {OFFICE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={newLabel}
                maxLength={80}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="e.g. Mark Amin Park shift attendance"
                className="min-w-0 flex-1 rounded-lg border px-2.5 py-2 text-xs"
              />
              <button
                type="button"
                onClick={handleAddSchedule}
                className="flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-bold text-white-keep"
              >
                <Plus size={14} /> Add
              </button>
            </div>
          </div>

          {formError && <p className="text-xs font-semibold text-rose-500">{formError}</p>}

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="att-icon-btn flex-1 rounded-xl border py-2.5 text-sm font-semibold"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 py-2.5 text-sm font-bold text-white-keep disabled:opacity-60"
            >
              <Check size={16} /> {saving ? 'Saving…' : 'Save Reminders'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AttendanceReminderModal;
