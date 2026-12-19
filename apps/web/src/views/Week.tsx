import { useMemo, useState } from 'react';
import { addWeeks, format, isSameDay, startOfDay } from 'date-fns';
import { dayLoad, eventsOnDay, tasksOnDay, weekDays } from '@heuleum/core';
import { useTranslation } from '@heuleum/i18n';
import { Button, IconButton, ProgressPill, cx } from '@heuleum/ui';
import { ChevronLeft, ChevronRight, Sparkles } from 'lucide-react';
import { useApp } from '../state/store';
import { captureTask } from '../state/actions';
import { DropZone, SortableTasks } from '../components/Dnd';
import { fmt, hhmm, minutesLabel } from '../lib/format';

export function Week() {
  const { t } = useTranslation();
  const [offset, setOffset] = useState(0);
  const tasks = useApp((s) => s.tasks);
  const events = useApp((s) => s.events);
  const settings = useApp((s) => s.settings);
  const set = useApp((s) => s.set);
  const days = useMemo(() => weekDays(addWeeks(new Date(), offset)), [offset]);

  const planWeek = () => set({ mulOpen: true, mulPrompt: t('week.planWithMul') });

  return (
    <div className="mx-auto flex h-full max-w-[1400px] flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3 px-1">
        <div className="flex items-center gap-2">
          <h1 className="text-[28px] font-bold tracking-[-0.02em]">{t('week.title')}</h1>
          <span className="text-[13px] text-fg-3 tabular">
            {fmt(days[0]!, 'd MMM')} – {fmt(days[6]!, 'd MMM')}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <IconButton label={t('week.prev')} onClick={() => setOffset(offset - 1)}>
            <ChevronLeft size={18} />
          </IconButton>
          <Button size="sm" variant="ghost" onClick={() => setOffset(0)}>
            {t('week.thisWeek')}
          </Button>
          <IconButton label={t('week.next')} onClick={() => setOffset(offset + 1)}>
            <ChevronRight size={18} />
          </IconButton>
          <Button
            size="sm"
            variant="soft"
            icon={<Sparkles size={15} />}
            onClick={planWeek}
            className="ml-2"
          >
            {t('week.planWithMul')}
          </Button>
        </div>
      </header>
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-x-auto sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        {days.map((d) => {
          const dayTasks = tasksOnDay(tasks, d).sort(
            (a, b) =>
              (a.scheduledStart ?? a.dueAt ?? '').localeCompare(
                b.scheduledStart ?? b.dueAt ?? '',
              ) || a.order - b.order,
          );
          const dayEvents = eventsOnDay(events, d);
          const load = dayLoad(
            d,
            dayTasks,
            dayEvents
              .filter((e) => !e.allDay)
              .map((e) => ({ start: +new Date(e.start), end: +new Date(e.end) })),
            settings.workdayStart,
            settings.workdayEnd,
            settings.defaultEstimateMinutes,
          );
          const today = isSameDay(d, new Date());
          return (
            <DropZone
              key={d.toISOString()}
              id={`day:${format(d, 'yyyy-MM-dd')}`}
              data={{ kind: 'day', date: startOfDay(d).toISOString() }}
              className="min-h-[200px]"
            >
              {(over) => (
                <section
                  className={cx(
                    'glass flex h-full min-h-0 flex-col p-3 transition-shadow',
                    today && 'ring-2 ring-accent/40',
                    over && 'ring-2 ring-accent',
                  )}
                >
                  <div className="mb-2 flex items-baseline justify-between">
                    <span className={cx('text-[15px] font-semibold', today && 'text-accent')}>
                      {fmt(d, 'EEE')}
                    </span>
                    <span className="text-[13px] text-fg-3 tabular">{fmt(d, 'd')}</span>
                  </div>
                  <div className="mb-3">
                    <ProgressPill
                      value={Math.min(1, load.ratio)}
                      tone={load.ratio > 1 ? 'accent' : 'jade'}
                      label={
                        load.plannedMinutes
                          ? t('week.load', {
                              planned: minutesLabel(load.plannedMinutes),
                              free: minutesLabel(load.capacityMinutes),
                            })
                          : t('week.loadFree', { free: minutesLabel(load.capacityMinutes) })
                      }
                    />
                    <p
                      className={cx(
                        'mt-1 text-[11px] tabular',
                        load.ratio > 1 ? 'text-accent' : 'text-fg-3',
                      )}
                    >
                      {load.ratio > 1
                        ? t('week.over')
                        : load.plannedMinutes
                          ? t('week.load', {
                              planned: minutesLabel(load.plannedMinutes),
                              free: minutesLabel(load.capacityMinutes),
                            })
                          : t('week.loadFree', { free: minutesLabel(load.capacityMinutes) })}
                    </p>
                  </div>
                  {dayEvents.length > 0 && (
                    <div className="mb-2 flex flex-col gap-1">
                      {dayEvents.map((e) => (
                        <div
                          key={e.id}
                          className="truncate rounded-[10px] bg-hover px-2 py-1 text-[12px] text-fg-2"
                        >
                          <span className="tabular text-fg-3">
                            {e.allDay ? t('calendar.allDay') : hhmm(e.start)}
                          </span>{' '}
                          {e.title}
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="heu-scroll -mx-1 min-h-0 flex-1">
                    {dayTasks.length ? (
                      <SortableTasks
                        id={`week-${format(d, 'yyyy-MM-dd')}`}
                        tasks={dayTasks}
                        compact
                      />
                    ) : (
                      <p className="px-2 py-3 text-[12px] text-fg-3">{t('week.emptyDay')}</p>
                    )}
                  </div>
                  <QuickAdd day={d} />
                </section>
              )}
            </DropZone>
          );
        })}
      </div>
    </div>
  );
}

function QuickAdd({ day }: { day: Date }) {
  const { t } = useTranslation();
  const [v, setV] = useState('');
  return (
    <input
      value={v}
      onChange={(e) => setV(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && v.trim() && !e.nativeEvent.isComposing) {
          void captureTask(v, [], { dueAt: startOfDay(day).toISOString() });
          setV('');
        }
      }}
      placeholder={`+ ${t('common.add')}`}
      aria-label={`${t('common.add')} ${fmt(day, 'EEEE')}`}
      className="mt-2 h-8 rounded-pill bg-transparent px-3 text-[13px] outline-none placeholder:text-fg-3 focus:bg-hover"
    />
  );
}
