/**
 * Small secondary windows (desktop). Each is the same bundle opened with ?view=…
 *  - island: always-on-top pill — current block / next task / focus timer; expands on hover.
 *  - capture: global-hotkey quick capture.
 *  - tray: menu-bar popover with today's list.
 *  - timer: floating focus timer.
 *  - widget-*: desktop widgets (today, next, habits).
 */
import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { groupToday, type Task } from '@heuleum/core';
import { useTranslation } from '@heuleum/i18n';
import { Dot, IconButton, LogoMark, ProgressRing, cx } from '@heuleum/ui';
import { Check, Pause, Play, Plus, Sparkles, Square, Timer } from 'lucide-react';
import { useApp } from '../state/store';
import { toggleComplete } from '../state/actions';
import { focusRemaining, pauseFocus, resumeFocus, startFocus, stopFocus } from '../lib/focus';
import { bus, platform, type WindowView } from '../platform';
import { CaptureBar } from '../components/CaptureBar';
import { TaskRow } from '../components/TaskRow';
import { HabitsWidget } from './Dashboard';
import { useNow } from './Focus';
import { clock, hhmm } from '../lib/format';

function useNowTask(): { current: Task | null; next: Task | null } {
  const tasks = useApp((s) => s.tasks);
  useNow(30_000);
  return useMemo(() => {
    const now = Date.now();
    const g = groupToday(tasks);
    const current =
      g.scheduled.find(
        (t) =>
          t.scheduledStart &&
          t.scheduledEnd &&
          new Date(t.scheduledStart).getTime() <= now &&
          new Date(t.scheduledEnd).getTime() > now,
      ) ?? null;
    const next =
      [...g.overdue, ...g.scheduled, ...g.anytime].find(
        (t) =>
          t.id !== current?.id && (!t.scheduledStart || new Date(t.scheduledStart).getTime() > now),
      ) ?? null;
    return { current, next };
  }, [tasks]);
}

/** Opens the main window on a tab, or asks it to do something. */
function toMain(action: string, payload?: unknown) {
  void bus.emit('main', { action, payload });
  void platform.showWindow('main');
}

export function IslandView() {
  const { t } = useTranslation();
  const focus = useApp((s) => s.focus);
  const { current, next } = useNowTask();
  const [open, setOpen] = useState(false);
  useNow(1000);
  useEffect(() => {
    void platform.resizeWindow(open ? 360 : 260, open ? 150 : 44);
  }, [open]);

  const task = current ?? next;
  const label = focus
    ? (useApp.getState().tasks.find((x) => x.id === focus.taskId)?.title ?? t('focus.noTask'))
    : (task?.title ?? t('island.nothing'));
  const right = focus
    ? clock(focusRemaining(focus))
    : current?.scheduledEnd
      ? hhmm(current.scheduledEnd)
      : next?.scheduledStart
        ? hhmm(next.scheduledStart)
        : '';

  return (
    <div
      className="flex h-screen w-screen items-start justify-center bg-transparent"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      data-tauri-drag-region
    >
      <motion.div
        layout
        className="glass-strong flex flex-col overflow-hidden rounded-[22px] px-4 py-2.5"
        style={{ width: open ? 352 : 252 }}
        transition={{ type: 'spring', stiffness: 400, damping: 34 }}
      >
        <div className="flex items-center gap-2.5" data-tauri-drag-region>
          <Dot
            size={8}
            pulse={Boolean(focus || current)}
            color={focus ? 'var(--heu-accent)' : 'var(--heu-jade)'}
          />
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{label}</span>
          <span className="tabular text-[12px] text-fg-3">{right}</span>
        </div>
        <AnimatePresence>
          {open && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="mt-3 flex items-center justify-between"
            >
              {task && !focus && (
                <IconButton
                  label={t('common.done')}
                  size="sm"
                  onClick={() => void toggleComplete(task.id)}
                >
                  <Check size={15} />
                </IconButton>
              )}
              {focus ? (
                <>
                  <IconButton
                    label={focus.endsAt ? t('common.pause') : t('common.resume')}
                    size="sm"
                    onClick={focus.endsAt ? pauseFocus : resumeFocus}
                  >
                    {focus.endsAt ? <Pause size={15} /> : <Play size={15} />}
                  </IconButton>
                  <IconButton label={t('focus.end')} size="sm" onClick={() => void stopFocus()}>
                    <Square size={14} />
                  </IconButton>
                </>
              ) : (
                <IconButton
                  label={t('island.focus')}
                  size="sm"
                  onClick={() => void startFocus({ taskId: task?.id ?? null, fullscreen: false })}
                >
                  <Timer size={15} />
                </IconButton>
              )}
              <IconButton
                label={t('island.capture')}
                size="sm"
                onClick={() => void platform.showWindow('capture')}
              >
                <Plus size={16} />
              </IconButton>
              <IconButton label={t('island.mul')} size="sm" onClick={() => toMain('mul')}>
                <Sparkles size={15} />
              </IconButton>
              <IconButton
                label={t('island.today')}
                size="sm"
                onClick={() => toMain('tab', 'today')}
              >
                <LogoMark size={16} />
              </IconButton>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </div>
  );
}

export function CaptureWindow() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && void platform.hideCurrentWindow();
    window.addEventListener('keydown', onKey);
    const onBlur = () => void platform.hideCurrentWindow();
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('blur', onBlur);
    };
  }, []);
  return (
    <div className="flex h-screen w-screen items-start justify-center bg-transparent p-2">
      <div className="w-full">
        <CaptureBar
          variant="overlay"
          autoFocus
          persistDraft
          onSaved={() => void platform.hideCurrentWindow()}
          onClose={() => void platform.hideCurrentWindow()}
        />
      </div>
    </div>
  );
}

export function TrayView() {
  const { t } = useTranslation();
  const tasks = useApp((s) => s.tasks);
  const g = groupToday(tasks);
  const list = [...g.overdue, ...g.scheduled, ...g.anytime];
  return (
    <div className="glass-strong flex h-screen w-screen flex-col gap-3 overflow-hidden rounded-[22px] p-3">
      <div className="flex items-center gap-2 px-1">
        <LogoMark size={18} />
        <span className="flex-1 text-[14px] font-semibold">{t('island.today')}</span>
        <span className="tabular text-[12px] text-fg-3">
          {g.done.length}/{g.done.length + list.length}
        </span>
      </div>
      <CaptureBar variant="compact" />
      <div className="flex-1 overflow-auto">
        {list.map((task) => (
          <TaskRow key={task.id} task={task} still />
        ))}
      </div>
      <button
        className="h-9 rounded-pill bg-hover text-[13px] font-medium"
        onClick={() => toMain('tab', 'today')}
      >
        Heuleum
      </button>
    </div>
  );
}

export function TimerWindow() {
  const { t } = useTranslation();
  const focus = useApp((s) => s.focus);
  useNow(500);
  if (!focus)
    return (
      <div
        className="glass-strong flex h-screen w-screen items-center justify-center rounded-[28px] text-[13px] text-fg-3"
        data-tauri-drag-region
      >
        {t('island.nothing')}
      </div>
    );
  const left = focusRemaining(focus);
  const total = (focus.phase === 'work' ? focus.plannedMinutes : focus.breakMinutes) * 60_000;
  return (
    <div
      className="glass-strong flex h-screen w-screen items-center gap-3 rounded-[28px] px-4"
      data-tauri-drag-region
    >
      <ProgressRing
        value={1 - left / total}
        size={56}
        stroke={5}
        color={focus.phase === 'work' ? 'var(--heu-accent)' : 'var(--heu-jade)'}
      >
        <span className="text-[12px] font-semibold tabular">{clock(left)}</span>
      </ProgressRing>
      <IconButton
        label={focus.endsAt ? t('common.pause') : t('common.resume')}
        onClick={focus.endsAt ? pauseFocus : resumeFocus}
      >
        {focus.endsAt ? <Pause size={16} /> : <Play size={16} />}
      </IconButton>
      <IconButton label={t('focus.end')} onClick={() => void stopFocus()}>
        <Square size={14} />
      </IconButton>
    </div>
  );
}

export function WidgetWindow({ kind }: { kind: 'widget-today' | 'widget-next' | 'widget-habits' }) {
  const { t } = useTranslation();
  const tasks = useApp((s) => s.tasks);
  const { current, next } = useNowTask();
  const g = groupToday(tasks);
  return (
    <div
      className={cx(
        'glass flex h-screen w-screen flex-col gap-2 overflow-hidden rounded-[24px] p-4',
      )}
      data-tauri-drag-region
    >
      {kind === 'widget-today' && (
        <>
          <p className="text-[12px] font-semibold uppercase tracking-wider text-fg-3">
            {t('island.today')}
          </p>
          <div className="flex-1 overflow-auto">
            {[...g.overdue, ...g.scheduled, ...g.anytime].map((task) => (
              <TaskRow key={task.id} task={task} still />
            ))}
          </div>
        </>
      )}
      {kind === 'widget-next' && (
        <>
          <p className="text-[12px] font-semibold uppercase tracking-wider text-fg-3">
            {current ? t('island.now') : t('dashboard.widgets.next')}
          </p>
          <p className="text-[18px] font-semibold tracking-tight">
            {(current ?? next)?.title ?? t('dashboard.nothingNext')}
          </p>
        </>
      )}
      {kind === 'widget-habits' && <HabitsWidget />}
    </div>
  );
}

export function SecondaryWindow({ view }: { view: WindowView }) {
  switch (view) {
    case 'island':
      return <IslandView />;
    case 'capture':
      return <CaptureWindow />;
    case 'tray':
      return <TrayView />;
    case 'timer':
      return <TimerWindow />;
    case 'widget-today':
    case 'widget-next':
    case 'widget-habits':
      return <WidgetWindow kind={view} />;
    default:
      return null;
  }
}
