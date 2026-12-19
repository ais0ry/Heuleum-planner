import { useMemo, useState } from 'react';
import {
  addDays,
  addMonths,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from 'date-fns';
import { eventsOnDay, tasksOnDay } from '@heuleum/core';
import { useTranslation } from '@heuleum/i18n';
import { Button, GlassDialog, IconButton, cx, toast } from '@heuleum/ui';
import { CalendarPlus, ChevronLeft, ChevronRight, RefreshCw, Unplug } from 'lucide-react';
import { useApp } from '../state/store';
import { DayTimeline } from '../components/DayTimeline';
import { DraggableTask } from '../components/Dnd';
import {
  connectApple,
  connectGoogle,
  disconnectCalendar,
  googleConfigured,
  syncCalendars,
} from '../lib/calendar';
import { isTauri } from '../platform';
import { fmt } from '../lib/format';

export function Calendar() {
  const { t } = useTranslation();
  const [day, setDay] = useState(startOfDay(new Date()));
  const [month, setMonth] = useState(startOfMonth(new Date()));
  const [appleOpen, setAppleOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const tasks = useApp((s) => s.tasks);
  const events = useApp((s) => s.events);
  const accounts = useApp((s) => s.calendarAccounts);
  const timeBlocking = useApp((s) => s.settings.timeBlocking);

  const grid = useMemo(() => {
    const start = startOfWeek(month, { weekStartsOn: 1 });
    const end = endOfWeek(endOfMonth(month), { weekStartsOn: 1 });
    const days: Date[] = [];
    for (let d = start; d <= end; d = addDays(d, 1)) days.push(d);
    return days;
  }, [month]);

  const unscheduled = tasksOnDay(tasks, day).filter(
    (x) => !x.scheduledStart && x.status !== 'done',
  );

  const sync = async () => {
    setSyncing(true);
    try {
      await syncCalendars();
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="mx-auto grid h-full max-w-[1240px] grid-cols-1 gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
      <aside className="flex flex-col gap-4">
        <div className="glass p-4">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-[17px] font-semibold tracking-tight">
              {fmt(month, 'LLLL yyyy')}
            </span>
            <div className="flex">
              <IconButton
                size="sm"
                label={t('week.prev')}
                onClick={() => setMonth(addMonths(month, -1))}
              >
                <ChevronLeft size={16} />
              </IconButton>
              <IconButton
                size="sm"
                label={t('week.next')}
                onClick={() => setMonth(addMonths(month, 1))}
              >
                <ChevronRight size={16} />
              </IconButton>
            </div>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center">
            {grid.slice(0, 7).map((d) => (
              <span key={d.toISOString()} className="text-[11px] font-semibold text-fg-3">
                {fmt(d, 'EEEEE')}
              </span>
            ))}
            {grid.map((d) => {
              const has = eventsOnDay(events, d).length + tasksOnDay(tasks, d).length > 0;
              return (
                <button
                  key={d.toISOString()}
                  onClick={() => setDay(d)}
                  className={cx(
                    'relative flex h-9 items-center justify-center rounded-pill text-[13px] tabular transition-colors',
                    !isSameMonth(d, month) && 'text-fg-3',
                    isSameDay(d, day)
                      ? 'bg-accent font-semibold text-white'
                      : isSameDay(d, new Date())
                        ? 'text-accent font-semibold'
                        : 'hover:bg-hover',
                  )}
                  aria-label={fmt(d, 'PPPP')}
                  aria-pressed={isSameDay(d, day)}
                >
                  {format(d, 'd')}
                  {has && !isSameDay(d, day) && (
                    <span className="absolute bottom-1 h-1 w-1 rounded-pill bg-accent" />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="glass p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-[13px] font-semibold uppercase tracking-wider text-fg-3">
              {t('calendar.connect')}
            </h2>
            {accounts.length > 0 && (
              <IconButton size="sm" label={t('calendar.syncNow')} onClick={() => void sync()}>
                <RefreshCw size={14} className={syncing ? 'animate-spin' : ''} />
              </IconButton>
            )}
          </div>
          <div className="flex flex-col gap-2">
            {accounts.map((a) => (
              <div
                key={a.id}
                className="flex items-center gap-2 rounded-pill bg-hover px-3 py-1.5 text-[13px]"
              >
                <span className="h-2 w-2 rounded-pill bg-jade" />
                <span className="flex-1 truncate">
                  {a.provider === 'google' ? t('calendar.google') : t('calendar.apple')} · {a.label}
                </span>
                <IconButton
                  size="sm"
                  label={t('common.delete')}
                  onClick={() => void disconnectCalendar(a)}
                >
                  <Unplug size={13} />
                </IconButton>
              </div>
            ))}
            {!accounts.some((a) => a.provider === 'google') && (
              <Button
                size="sm"
                variant="outline"
                icon={<CalendarPlus size={15} />}
                disabled={!googleConfigured}
                title={googleConfigured ? undefined : 'VITE_GOOGLE_CLIENT_ID'}
                onClick={() =>
                  void connectGoogle()
                    .then((a) => a && sync())
                    .catch((e) => toast({ tone: 'error', message: String(e.message ?? e) }))
                }
              >
                {t('calendar.google')}
              </Button>
            )}
            {!accounts.some((a) => a.provider === 'apple') && (
              <Button
                size="sm"
                variant="outline"
                icon={<CalendarPlus size={15} />}
                onClick={() => setAppleOpen(true)}
              >
                {t('calendar.apple')}
              </Button>
            )}
            <p className="text-[11px] text-fg-3">{t('calendar.tokensLocal')}</p>
          </div>
        </div>

        {timeBlocking && unscheduled.length > 0 && (
          <div className="glass p-3">
            <p className="mb-1 px-2 text-[12px] text-fg-3">{t('calendar.dragHint')}</p>
            {unscheduled.map((x) => (
              <DraggableTask key={x.id} task={x} compact />
            ))}
          </div>
        )}
      </aside>

      <section className="glass flex min-h-[520px] flex-col p-4">
        <div className="mb-3 flex items-baseline justify-between">
          <h1 className="text-[22px] font-bold tracking-tight">{fmt(day, 'EEEE, d MMMM')}</h1>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setDay(startOfDay(new Date()));
              setMonth(startOfMonth(new Date()));
            }}
          >
            {t('common.today')}
          </Button>
        </div>
        {!timeBlocking && (
          <p className="mb-2 rounded-[14px] bg-hover px-3 py-2 text-[12px] text-fg-2">
            {t('calendar.timeBlockingOff')}
          </p>
        )}
        <div className="min-h-0 flex-1">
          <DayTimeline
            key={day.toISOString()}
            date={day}
            interactive={timeBlocking}
            scrollToNow
            startHour={0}
          />
        </div>
      </section>

      <AppleDialog open={appleOpen} onOpenChange={setAppleOpen} onConnected={() => void sync()} />
    </div>
  );
}

function AppleDialog({
  open,
  onOpenChange,
  onConnected,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onConnected: () => void;
}) {
  const { t } = useTranslation();
  const [id, setId] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <GlassDialog open={open} onOpenChange={onOpenChange} title={t('calendar.appleGuideTitle')}>
      {!isTauri ? (
        <p className="mt-3 text-[14px] text-fg-2">{t('calendar.desktopOnly')}</p>
      ) : (
        <form
          className="mt-4 flex flex-col gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setErr(null);
            try {
              await connectApple(id.trim(), pw.trim());
              onOpenChange(false);
              onConnected();
            } catch (x) {
              setErr(String((x as Error).message ?? x));
            } finally {
              setBusy(false);
            }
          }}
        >
          <ol className="list-decimal space-y-1 pl-5 text-[14px] text-fg-2">
            <li>{t('calendar.appleGuide1')}</li>
            <li>{t('calendar.appleGuide2')}</li>
            <li>{t('calendar.appleGuide3')}</li>
          </ol>
          <input
            value={id}
            onChange={(e) => setId(e.target.value)}
            type="email"
            required
            placeholder={t('calendar.appleId')}
            className="h-10 rounded-pill bg-hover px-4 outline-none"
          />
          <input
            value={pw}
            onChange={(e) => setPw(e.target.value)}
            type="password"
            required
            placeholder="xxxx-xxxx-xxxx-xxxx"
            aria-label={t('calendar.appPassword')}
            className="h-10 rounded-pill bg-hover px-4 outline-none"
          />
          <p className="text-[12px] text-fg-3">{t('calendar.tokensLocal')}</p>
          {err && <p className="text-[13px] text-accent">{err}</p>}
          <div className="flex justify-end">
            <Button type="submit" variant="primary" disabled={busy}>
              {t('calendar.connect')}
            </Button>
          </div>
        </form>
      )}
    </GlassDialog>
  );
}
