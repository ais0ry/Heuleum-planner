import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { groupToday } from '@heuleum/core';
import { useTranslation } from '@heuleum/i18n';
import {
  AMBIENT_IDS,
  Button,
  FlowBackground,
  IconButton,
  MulAvatar,
  ProgressRing,
  Segmented,
  Switch,
  cx,
  type AmbientId,
} from '@heuleum/ui';
import {
  CloudRain,
  Minimize2,
  Pause,
  Play,
  Square,
  Waves,
  Wind,
  Droplets,
  AudioLines,
} from 'lucide-react';
import { isSameDay } from 'date-fns';
import { useApp } from '../state/store';
import {
  ambient,
  focusRemaining,
  pauseFocus,
  resumeFocus,
  startFocus,
  stopFocus,
} from '../lib/focus';
import { platform } from '../platform';
import { clock } from '../lib/format';

const SOUND_ICONS: Record<AmbientId, typeof CloudRain> = {
  rain: CloudRain,
  river: Waves,
  ocean: Droplets,
  window: Wind,
  brown: AudioLines,
};
const PRESETS = [
  { id: '25', work: 25, rest: 5 },
  { id: '50', work: 50, rest: 10 },
];

export function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const i = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(i);
  }, [ms]);
  return now;
}

export function Focus() {
  const { t } = useTranslation();
  const focus = useApp((s) => s.focus);
  const tasks = useApp((s) => s.tasks);
  const sessions = useApp((s) => s.focusSessions);
  const settings = useApp((s) => s.settings);
  const [preset, setPreset] = useState('25');
  const [custom, setCustom] = useState(40);
  const [taskId, setTaskId] = useState<string>('');
  const [block, setBlock] = useState(false);
  const candidates = useMemo(() => {
    const g = groupToday(tasks);
    return [...g.overdue, ...g.scheduled, ...g.anytime];
  }, [tasks]);
  const todaySessions = sessions.filter((s) => s.end && isSameDay(new Date(s.start), new Date()));
  const minutesToday = todaySessions.reduce(
    (sum, s) =>
      sum + Math.round((new Date(s.end!).getTime() - new Date(s.start).getTime()) / 60000),
    0,
  );

  if (focus) return <FocusRunning />;

  const p = PRESETS.find((x) => x.id === preset);
  return (
    <div className="mx-auto flex max-w-[640px] flex-col gap-4">
      <h1 className="px-1 text-[28px] font-bold tracking-[-0.02em]">{t('focus.title')}</h1>
      <section className="glass flex flex-col gap-5 p-6">
        <label className="flex flex-col gap-1.5">
          <span className="text-[12px] font-semibold uppercase tracking-wider text-fg-3">
            {t('focus.pickTask')}
          </span>
          <select
            value={taskId}
            onChange={(e) => setTaskId(e.target.value)}
            className="h-11 rounded-pill bg-hover px-4 text-[15px] outline-none"
          >
            <option value="">{t('focus.noTask')}</option>
            {candidates.map((x) => (
              <option key={x.id} value={x.id}>
                {x.title}
              </option>
            ))}
          </select>
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <Segmented
            label="preset"
            value={preset}
            onChange={setPreset}
            options={[
              { value: '25', label: '25 / 5' },
              { value: '50', label: '50 / 10' },
              { value: 'custom', label: t('focus.custom') },
            ]}
          />
          {preset === 'custom' && (
            <label className="flex items-center gap-2 text-[13px] text-fg-2">
              <input
                type="number"
                min={5}
                max={180}
                value={custom}
                onChange={(e) => setCustom(Number(e.target.value) || 25)}
                className="h-9 w-20 rounded-pill bg-hover px-3 text-center tabular outline-none"
              />
              {t('focus.minutes')}
            </label>
          )}
        </div>
        <SoundMixer />
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-[15px] font-medium">{t('focus.blockSites')}</p>
            <p className="text-[12px] text-fg-3">
              {platform.canBlock ? t('focus.blockPermission') : t('focus.blockWebNote')}
            </p>
          </div>
          <Switch
            checked={block && platform.canBlock}
            onChange={setBlock}
            label={t('focus.blockSites')}
          />
        </div>
        <Button
          variant="primary"
          size="lg"
          icon={<Play size={18} />}
          onClick={() =>
            void startFocus({
              taskId: taskId || null,
              minutes: p?.work ?? custom,
              breakMinutes: p?.rest ?? Math.max(5, Math.round(custom / 5)),
              blockSites: block,
            })
          }
        >
          {t('focus.start')}
        </Button>
      </section>
      <p className="px-2 text-[13px] text-fg-3">
        {t('focus.history')}: <span className="tabular">{todaySessions.length}</span> ·{' '}
        <span className="tabular">{minutesToday} min</span>
      </p>
      <span className="hidden">{settings.blockedSites.length}</span>
    </div>
  );
}

export function SoundMixer() {
  const { t } = useTranslation();
  const [vols, setVols] = useState<Record<AmbientId, number>>(
    () =>
      Object.fromEntries(
        AMBIENT_IDS.map((id) => [id, ambient.active().includes(id) ? 0.5 : 0]),
      ) as Record<AmbientId, number>,
  );
  return (
    <div>
      <span className="text-[12px] font-semibold uppercase tracking-wider text-fg-3">
        {t('focus.sounds')}
      </span>
      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {AMBIENT_IDS.map((id) => {
          const Icon = SOUND_ICONS[id];
          const on = vols[id] > 0;
          return (
            <div
              key={id}
              className={cx(
                'flex items-center gap-3 rounded-pill px-3 py-2 transition-colors',
                on ? 'bg-jade-soft' : 'bg-hover',
              )}
            >
              <button
                aria-pressed={on}
                aria-label={t(`focus.sound.${id}`)}
                onClick={() => {
                  const v = on ? 0 : 0.5;
                  ambient.set(id, v);
                  setVols({ ...vols, [id]: v });
                }}
                className="flex items-center gap-2 text-[13px] font-medium"
              >
                <Icon size={16} className={on ? 'text-jade-strong' : 'text-fg-3'} />
                <span className="w-28 truncate text-left">{t(`focus.sound.${id}`)}</span>
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={vols[id]}
                aria-label={`${t(`focus.sound.${id}`)} volume`}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  ambient.set(id, v);
                  setVols({ ...vols, [id]: v });
                }}
                className="heu-range min-w-0 flex-1"
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Full-screen glass timer. */
export function FocusRunning() {
  const { t } = useTranslation();
  const focus = useApp((s) => s.focus)!;
  const set = useApp((s) => s.set);
  const task = useApp((s) => s.tasks.find((x) => x.id === focus?.taskId));
  const nextStep = useApp((s) =>
    focus?.taskId
      ? s.tasks
          .filter((x) => x.parentTaskId === focus.taskId && x.status !== 'done' && !x.deletedAt)
          .sort((a, b) => a.order - b.order)[0]
      : undefined,
  );
  useNow(500);
  if (!focus) return null;
  const left = focusRemaining(focus);
  const total = (focus.phase === 'work' ? focus.plannedMinutes : focus.breakMinutes) * 60_000;
  const paused = focus.endsAt === null;

  return (
    <AnimatePresence>
      <motion.div
        key="focus"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className={cx(
          focus.fullscreen ? 'fixed inset-0 z-[45]' : 'relative h-full rounded-[28px]',
          'flex flex-col items-center justify-center overflow-hidden',
        )}
      >
        {focus.fullscreen && <FlowBackground />}
        <div className="glass-strong relative z-10 flex w-[min(560px,92vw)] flex-col items-center gap-6 rounded-[40px] px-8 py-10 text-center">
          <span
            className={cx(
              'rounded-pill px-3 py-1 text-[12px] font-semibold uppercase tracking-wider',
              focus.phase === 'work'
                ? 'bg-accent-soft text-accent'
                : 'bg-jade-soft text-jade-strong',
            )}
          >
            {focus.phase === 'work' ? t('focus.title') : t('focus.break')}
          </span>
          <ProgressRing
            value={1 - left / total}
            size={240}
            stroke={10}
            color={focus.phase === 'work' ? 'var(--heu-accent)' : 'var(--heu-jade)'}
          >
            <span
              className="block text-[56px] font-bold tracking-tight tabular"
              style={{ fontSize: 56 }}
            >
              {clock(left)}
            </span>
          </ProgressRing>
          <div>
            <p className="text-[22px] font-semibold tracking-tight">
              {task?.title ?? t('focus.noTask')}
            </p>
            {nextStep && (
              <p className="mt-1 text-[14px] text-fg-2">
                {t('focus.nextStep')}: {nextStep.title}
              </p>
            )}
          </div>
          <div className="flex items-center gap-3">
            <Button
              variant={paused ? 'primary' : 'soft'}
              size="lg"
              icon={paused ? <Play size={18} /> : <Pause size={18} />}
              onClick={paused ? resumeFocus : pauseFocus}
            >
              {paused ? t('common.resume') : t('common.pause')}
            </Button>
            <Button
              variant="ghost"
              size="lg"
              icon={<Square size={16} />}
              onClick={() => void stopFocus()}
            >
              {t('focus.end')}
            </Button>
          </div>
          <div className="w-full text-left">
            <SoundMixer />
          </div>
          {focus.fullscreen && (
            <IconButton
              label={t('common.close')}
              className="absolute right-4 top-4"
              onClick={() => set({ focus: { ...focus, fullscreen: false } })}
            >
              <Minimize2 size={18} />
            </IconButton>
          )}
          <span className="absolute left-5 top-5">
            <MulAvatar size={22} calm={focus.phase === 'break'} />
          </span>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
