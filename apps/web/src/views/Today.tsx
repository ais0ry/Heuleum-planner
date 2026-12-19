import { useMemo } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { groupToday, type Task } from '@heuleum/core';
import { useTranslation } from '@heuleum/i18n';
import { Button, EmptyState, cx } from '@heuleum/ui';
import { Sparkles, ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { useApp } from '../state/store';
import { moveToToday, moveToTomorrow, planDay, rolloverOverdue } from '../state/actions';
import { CaptureBar } from '../components/CaptureBar';
import { DayTimeline } from '../components/DayTimeline';
import { TaskList } from '../components/VirtualTasks';
import { TaskRow } from '../components/TaskRow';
import { HabitsWidget } from './Dashboard';
import { fmt } from '../lib/format';

export function Today() {
  const { t, i18n } = useTranslation();
  const tasks = useApp((s) => s.tasks);
  const timeBlocking = useApp((s) => s.settings.timeBlocking);
  const g = useMemo(() => groupToday(tasks), [tasks]);
  const empty = g.overdue.length + g.scheduled.length + g.anytime.length === 0;

  return (
    <div
      className={cx(
        'mx-auto grid h-full gap-4',
        timeBlocking
          ? 'max-w-[1240px] grid-cols-1 lg:grid-cols-[minmax(0,1fr)_380px]'
          : 'max-w-[760px] grid-cols-1',
      )}
    >
      <div className="flex min-h-0 flex-col gap-4">
        <header className="flex flex-wrap items-end justify-between gap-3 px-1">
          <div>
            <h1 className="text-[28px] font-bold tracking-[-0.02em]">{t('today.title')}</h1>
            <p className="text-[13px] text-fg-3">
              {fmt(new Date(), i18n.language === 'ko' ? 'M월 d일 EEEE' : 'EEEE, d MMMM')}
            </p>
          </div>
          <Button
            variant="soft"
            size="sm"
            icon={<Sparkles size={15} />}
            onClick={() => void planDay()}
          >
            {t('today.planWithMul')}
          </Button>
        </header>
        <CaptureBar variant="inline" />
        <div className="glass heu-scroll min-h-0 flex-1 p-3">
          {empty ? (
            <EmptyState
              kind={g.done.length ? 'done' : 'calm'}
              title={g.done.length ? t('today.allDoneTitle') : t('today.emptyTitle')}
              hint={g.done.length ? t('today.allDoneHint') : t('today.emptyHint')}
            />
          ) : (
            <>
              {g.overdue.length > 0 && (
                <Group
                  title={t('today.overdue')}
                  tone="accent"
                  tasks={g.overdue}
                  id="overdue"
                  actions={
                    <div className="flex gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void moveToToday(g.overdue.map((x) => x.id))}
                      >
                        {t('task.moveToday')}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void moveToTomorrow(g.overdue.map((x) => x.id))}
                      >
                        {t('task.moveTomorrow')}
                      </Button>
                      <Button
                        size="sm"
                        variant="soft"
                        icon={<Sparkles size={13} />}
                        onClick={() => void rolloverOverdue().then(() => planDay())}
                      >
                        {t('task.letMul')}
                      </Button>
                    </div>
                  }
                />
              )}
              {g.scheduled.length > 0 && (
                <Group title={t('today.scheduled')} tasks={g.scheduled} id="scheduled" />
              )}
              {g.anytime.length > 0 && (
                <Group title={t('today.anytime')} tasks={g.anytime} id="anytime" />
              )}
            </>
          )}
          {g.done.length > 0 && <DoneGroup tasks={g.done} />}
        </div>
      </div>
      {timeBlocking && (
        <aside className="flex min-h-0 flex-col gap-4">
          <div className="glass flex min-h-[420px] flex-1 flex-col p-4">
            <h2 className="mb-2 text-[13px] font-semibold uppercase tracking-wider text-fg-3">
              {t('today.timeline')}
            </h2>
            <p className="mb-2 text-[12px] text-fg-3">{t('calendar.dragHint')}</p>
            <div className="min-h-0 flex-1">
              <DayTimeline interactive scrollToNow />
            </div>
          </div>
          <div className="glass p-4">
            <HabitsWidget />
          </div>
        </aside>
      )}
    </div>
  );
}

function Group({
  title,
  tasks,
  id,
  tone,
  actions,
}: {
  title: string;
  tasks: Task[];
  id: string;
  tone?: 'accent';
  actions?: React.ReactNode;
}) {
  return (
    <section className="mb-4">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2 px-3">
        <h2
          className={cx(
            'text-[13px] font-semibold uppercase tracking-wider',
            tone === 'accent' ? 'text-accent' : 'text-fg-3',
          )}
        >
          {title} <span className="ml-1 font-normal tabular">{tasks.length}</span>
        </h2>
        {actions}
      </div>
      <TaskList id={id} tasks={tasks} />
    </section>
  );
}

function DoneGroup({ tasks }: { tasks: Task[] }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <section className="mt-2">
      <button
        onClick={() => setOpen(!open)}
        className="flex items-center gap-1 px-3 py-1 text-[13px] font-semibold uppercase tracking-wider text-fg-3 hover:text-fg-2"
        aria-expanded={open}
      >
        <ChevronDown size={14} className={cx('transition-transform', !open && '-rotate-90')} />
        {t('today.doneToday')}{' '}
        <span className="ml-1 font-normal text-jade tabular">{tasks.length}</span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden"
          >
            {tasks.map((x) => (
              <TaskRow key={x.id} task={x} compact />
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
