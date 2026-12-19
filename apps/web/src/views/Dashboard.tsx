import { useMemo } from 'react';
import { motion } from 'motion/react';
import { useQuery } from '@tanstack/react-query';
import { SortableContext, rectSortingStrategy, useSortable, arrayMove } from '@dnd-kit/sortable';
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import {
  dayLoad,
  eventsOnDay,
  groupToday,
  projectProgress,
  tasksOnDay,
  weekDays,
  type DashboardWidgetConfig,
  type DashboardWidgetId,
} from '@heuleum/core';
import { greetingKey, useTranslation } from '@heuleum/i18n';
import {
  Button,
  EmptyState,
  IconButton,
  MulAvatar,
  ProgressRing,
  TaskCheck,
  cx,
  useMotionPrefs,
} from '@heuleum/ui';
import {
  Eye,
  EyeOff,
  GripVertical,
  Maximize2,
  Sparkles,
  Timer,
  Sunrise,
  Sunset,
} from 'lucide-react';
import { format, isSameDay } from 'date-fns';
import { useApp } from '../state/store';
import { getServices } from '../state/services';
import { planDay, toggleComplete, toggleHabit, updateSettings } from '../state/actions';
import { startFocus } from '../lib/focus';
import { CaptureBar } from '../components/CaptureBar';
import { DayTimeline } from '../components/DayTimeline';
import { DraggableTask } from '../components/Dnd';
import { fmt, taskWhen } from '../lib/format';

const SPAN: Record<DashboardWidgetConfig['size'], string> = {
  sm: 'col-span-12 md:col-span-6 xl:col-span-4',
  md: 'col-span-12 xl:col-span-6',
  lg: 'col-span-12',
};

export function Dashboard() {
  const { t } = useTranslation();
  const layout = useApp((s) => s.settings.dashboardLayout);
  const customizing = useApp((s) => s.customizing);
  const set = useApp((s) => s.set);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const visible = customizing ? layout : layout.filter((w) => w.visible);

  const onEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const ids = layout.map((w) => w.id);
    const next = arrayMove(
      layout,
      ids.indexOf(e.active.id as DashboardWidgetId),
      ids.indexOf(e.over.id as DashboardWidgetId),
    );
    void updateSettings({ dashboardLayout: next });
  };

  return (
    <div className="mx-auto flex max-w-[1200px] flex-col gap-4">
      <div className="flex justify-end">
        <Button
          size="sm"
          variant={customizing ? 'primary' : 'ghost'}
          onClick={() => set({ customizing: !customizing })}
        >
          {customizing ? t('dashboard.doneCustomizing') : t('dashboard.customize')}
        </Button>
      </div>
      {customizing ? (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onEnd}>
          <SortableContext items={visible.map((w) => w.id)} strategy={rectSortingStrategy}>
            <div className="grid grid-cols-12 gap-4">
              {visible.map((w) => (
                <SortableWidget key={w.id} config={w} />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      ) : (
        // Outside customize mode widgets register no droppables, so task drags reach the timeline.
        <div className="grid grid-cols-12 gap-4">
          {visible.map((w) => (
            <WidgetShell key={w.id} config={w} customizing={false} />
          ))}
        </div>
      )}
    </div>
  );
}

function SortableWidget({ config }: { config: DashboardWidgetConfig }) {
  const sortable = useSortable({ id: config.id });
  return <WidgetShell config={config} customizing sortable={sortable} />;
}

function WidgetShell({
  config,
  customizing,
  sortable,
}: {
  config: DashboardWidgetConfig;
  customizing: boolean;
  sortable?: ReturnType<typeof useSortable>;
}) {
  const { t } = useTranslation();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = sortable ?? {
    attributes: {},
    listeners: {},
    setNodeRef: undefined,
    transform: null,
    transition: undefined,
    isDragging: false,
  };
  const layout = useApp((s) => s.settings.dashboardLayout);
  const patch = (p: Partial<DashboardWidgetConfig>) =>
    void updateSettings({
      dashboardLayout: layout.map((w) => (w.id === config.id ? { ...w, ...p } : w)),
    });
  const nextSize = { sm: 'md', md: 'lg', lg: 'sm' } as const;
  const Body = WIDGETS[config.id];
  const bare = config.id === 'greeting' || config.id === 'capture';
  return (
    <motion.section
      ref={setNodeRef}
      layout
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        zIndex: isDragging ? 10 : undefined,
      }}
      className={cx(
        SPAN[config.size],
        bare && !customizing ? '' : 'glass p-4',
        !config.visible && 'opacity-40',
        isDragging && 'shadow-2xl',
      )}
      aria-label={t(`dashboard.widgets.${config.id}`)}
    >
      {customizing && (
        <div className="mb-2 flex items-center gap-1">
          <button
            {...attributes}
            {...listeners}
            className="cursor-grab rounded-pill p-1 text-fg-3 hover:bg-hover"
            aria-label={t(`dashboard.widgets.${config.id}`)}
          >
            <GripVertical size={16} />
          </button>
          <span className="flex-1 text-[13px] font-semibold text-fg-2">
            {t(`dashboard.widgets.${config.id}`)}
          </span>
          <IconButton
            size="sm"
            label={t('dashboard.resize')}
            onClick={() => patch({ size: nextSize[config.size] })}
          >
            <Maximize2 size={14} />
          </IconButton>
          <IconButton
            size="sm"
            label={config.visible ? t('common.hide') : t('common.show')}
            onClick={() => patch({ visible: !config.visible })}
          >
            {config.visible ? <Eye size={14} /> : <EyeOff size={14} />}
          </IconButton>
        </div>
      )}
      <div className={customizing ? 'pointer-events-none' : ''}>
        <Body />
      </div>
    </motion.section>
  );
}

function Title({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between">
      <h2 className="text-[13px] font-semibold uppercase tracking-wider text-fg-3">{children}</h2>
      {action}
    </div>
  );
}

// ---------- Widgets ----------

function Greeting() {
  const { t, i18n } = useTranslation();
  const tasks = useApp((s) => s.tasks);
  const events = useApp((s) => s.events);
  const ready = useApp((s) => s.modelReady);
  const set = useApp((s) => s.set);
  const { rich } = useMotionPrefs();
  const summary = useQuery({
    queryKey: [
      'daySummary',
      tasks.length,
      events.length,
      ready,
      i18n.language,
      tasks.filter((x) => x.status === 'done').length,
    ],
    queryFn: () => getServices().planner.daySummary(new Date(), ready),
    staleTime: 60_000,
  });
  const s = summary.data;
  const line = s?.sentence
    ? s.sentence
    : s && s.taskCount + s.meetingCount === 0
      ? t('mul.summaryEmpty')
      : s?.biggestFree
        ? t('mul.summaryFree', { tasks: s.taskCount, meetings: s.meetingCount, ...s.biggestFree })
        : s
          ? t('mul.summary', { tasks: s.taskCount, meetings: s.meetingCount })
          : '';
  const h = new Date().getHours();
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 px-1 py-2">
      <div>
        <p className="text-[13px] font-medium text-fg-3">
          {fmt(new Date(), i18n.language === 'ko' ? 'M월 d일 EEEE' : 'EEEE, d MMMM')}
        </p>
        <motion.h1
          initial={{ opacity: 0, y: rich ? 12 : 4 }}
          animate={{ opacity: 1, y: 0 }}
          className="mt-1 text-[40px] font-bold leading-[1.05] tracking-[-0.03em]"
        >
          {t(`greeting.${greetingKey()}`)}
          <span className="text-accent">.</span>
        </motion.h1>
        <p className="mt-2 flex items-center gap-2 text-[17px] text-fg-2">
          <MulAvatar size={22} thinking={summary.isFetching} calm={!summary.isFetching} />
          {line}
        </p>
      </div>
      <div className="flex gap-2">
        {h < 12 ? (
          <Button
            variant="ghost"
            icon={<Sunrise size={16} />}
            onClick={() => set({ ritual: 'morning' })}
          >
            {t('rituals.morning')}
          </Button>
        ) : h >= 17 ? (
          <Button
            variant="ghost"
            icon={<Sunset size={16} />}
            onClick={() => set({ ritual: 'evening' })}
          >
            {t('rituals.evening')}
          </Button>
        ) : null}
        <Button variant="primary" icon={<Sparkles size={16} />} onClick={() => void planDay()}>
          {t('today.planWithMul')}
        </Button>
      </div>
    </div>
  );
}

function TodayWidget() {
  const { t } = useTranslation();
  const tasks = useApp((s) => s.tasks);
  const setTab = useApp((s) => s.setTab);
  const g = useMemo(() => groupToday(tasks), [tasks]);
  const list = [...g.overdue, ...g.scheduled, ...g.anytime];
  return (
    <>
      <Title
        action={
          <button
            className="text-[12px] text-fg-3 hover:text-accent"
            onClick={() => setTab('today')}
          >
            {list.length > 6 ? t('common.more', { count: list.length - 6 }) : ''}
          </button>
        }
      >
        {t('dashboard.widgets.today')}
      </Title>
      {list.length === 0 ? (
        <EmptyState
          kind={g.done.length ? 'done' : 'calm'}
          title={g.done.length ? t('today.allDoneTitle') : t('today.emptyTitle')}
        />
      ) : (
        <div className="flex flex-col gap-0.5">
          {list.slice(0, 6).map((x) => (
            <DraggableTask key={x.id} task={x} />
          ))}
        </div>
      )}
    </>
  );
}

function TimelineWidget() {
  const { t } = useTranslation();
  const tb = useApp((s) => s.settings.timeBlocking);
  return (
    <>
      <Title>{t('dashboard.widgets.timeline')}</Title>
      <div className="h-[320px]">
        <DayTimeline scrollToNow pxPerHour={44} interactive={tb} compact />
      </div>
    </>
  );
}

function NextWidget() {
  const { t } = useTranslation();
  const tasks = useApp((s) => s.tasks);
  const focus = useApp((s) => s.focus);
  const next = useMemo(() => {
    const g = groupToday(tasks);
    const now = Date.now();
    const timed = g.scheduled.filter(
      (x) => x.scheduledEnd && new Date(x.scheduledEnd).getTime() > now,
    );
    return focus?.taskId
      ? tasks.find((x) => x.id === focus.taskId)
      : (timed[0] ?? g.overdue[0] ?? g.anytime[0] ?? null);
  }, [tasks, focus]);
  return (
    <>
      <Title>{t('dashboard.widgets.next')}</Title>
      {next ? (
        <div className="flex flex-col gap-3">
          <div className="flex items-start gap-3">
            <TaskCheck
              checked={next.status === 'done'}
              onChange={() => void toggleComplete(next.id)}
              label={next.title}
              priority={next.priority}
            />
            <div className="min-w-0">
              <p className="text-[17px] font-semibold leading-snug tracking-tight">{next.title}</p>
              <p className="text-[13px] text-fg-3 tabular">{taskWhen(next)}</p>
            </div>
          </div>
          <Button
            variant="jade"
            size="sm"
            icon={<Timer size={15} />}
            onClick={() => void startFocus({ taskId: next.id })}
          >
            {t('task.focus')}
          </Button>
        </div>
      ) : (
        <p className="text-[14px] text-fg-2">{t('dashboard.nothingNext')}</p>
      )}
    </>
  );
}

export function HabitsWidget() {
  const { t } = useTranslation();
  const habits = useApp((s) => s.habits);
  const today = new Date();
  const days = Array.from(
    { length: 7 },
    (_, i) => new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6 + i),
  );
  const todays = habits.filter((h) => h.daysOfWeek.includes(today.getDay()));
  return (
    <>
      <Title>{t('habits.title')}</Title>
      {todays.length === 0 ? (
        <p className="text-[13px] text-fg-3">{t('habits.emptyHint')}</p>
      ) : (
        <div className="flex flex-col gap-2">
          {todays.map((h) => {
            const done = h.log.includes(format(today, 'yyyy-MM-dd'));
            return (
              <div key={h.id} className="flex items-center gap-3">
                <TaskCheck checked={done} onChange={() => void toggleHabit(h)} label={h.title} />
                <span className="flex-1 truncate text-[14px]">{h.title}</span>
                <span className="flex gap-1" aria-hidden>
                  {days.map((d) => (
                    <span
                      key={d.toISOString()}
                      className={cx(
                        'h-1.5 w-1.5 rounded-pill',
                        h.log.includes(format(d, 'yyyy-MM-dd')) ? 'bg-jade' : 'bg-hairline',
                      )}
                    />
                  ))}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

function WeekWidget() {
  const { t } = useTranslation();
  const tasks = useApp((s) => s.tasks);
  const events = useApp((s) => s.events);
  const settings = useApp((s) => s.settings);
  const setTab = useApp((s) => s.setTab);
  const days = weekDays(new Date());
  return (
    <>
      <Title>{t('dashboard.widgets.week')}</Title>
      <button className="grid w-full grid-cols-7 gap-2 text-left" onClick={() => setTab('week')}>
        {days.map((d) => {
          const load = dayLoad(
            d,
            tasksOnDay(tasks, d),
            eventsOnDay(events, d)
              .filter((e) => !e.allDay)
              .map((e) => ({ start: +new Date(e.start), end: +new Date(e.end) })),
            settings.workdayStart,
            settings.workdayEnd,
            settings.defaultEstimateMinutes,
          );
          const today = isSameDay(d, new Date());
          return (
            <div key={d.toISOString()} className="flex flex-col items-center gap-1.5">
              <div className="relative flex h-24 w-full max-w-7 items-end overflow-hidden rounded-pill bg-hairline">
                <motion.div
                  className="w-full rounded-pill"
                  style={{ background: load.ratio > 1 ? 'var(--heu-accent)' : 'var(--heu-jade)' }}
                  initial={{ height: 0 }}
                  animate={{
                    height: `${Math.min(100, Math.max(load.plannedMinutes ? 8 : 0, load.ratio * 100))}%`,
                  }}
                />
              </div>
              <span
                className={cx('text-[12px]', today ? 'font-semibold text-accent' : 'text-fg-3')}
              >
                {fmt(d, 'EEEEE')}
              </span>
            </div>
          );
        })}
      </button>
    </>
  );
}

function ProjectsWidget() {
  const { t } = useTranslation();
  const projects = useApp((s) => s.projects);
  const tasks = useApp((s) => s.tasks);
  const set = useApp((s) => s.set);
  const active = projects.filter((p) => p.status === 'active').slice(0, 4);
  return (
    <>
      <Title>{t('dashboard.widgets.projects')}</Title>
      {active.length === 0 ? (
        <p className="text-[13px] text-fg-3">{t('projects.emptyHint')}</p>
      ) : (
        <div className="flex flex-col gap-2.5">
          {active.map((p) => {
            const pr = projectProgress(p, tasks);
            return (
              <button
                key={p.id}
                onClick={() => set({ tab: 'projects', projectId: p.id })}
                className="flex items-center gap-3 rounded-[14px] text-left hover:bg-hover"
              >
                <ProgressRing value={pr.ratio} size={36} stroke={4} color={p.color}>
                  {Math.round(pr.ratio * 100)}
                </ProgressRing>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] font-medium">{p.title}</p>
                  <p className="truncate text-[12px] text-fg-3">
                    {pr.next
                      ? pr.next.title
                      : t('projects.progress', { done: pr.done, total: pr.total })}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}

function JournalWidget() {
  const { t } = useTranslation();
  const setTab = useApp((s) => s.setTab);
  return (
    <>
      <Title>{t('journal.prompt')}</Title>
      <button onClick={() => setTab('journal')} className="w-full text-left">
        <p className="text-[17px] font-medium leading-snug tracking-tight">
          {getServices().planner.journalPrompt()}
        </p>
        <p className="mt-2 text-[13px] text-accent">{t('rituals.writeJournal')} →</p>
      </button>
    </>
  );
}

function CaptureWidget() {
  return <CaptureBar variant="inline" />;
}

const WIDGETS: Record<DashboardWidgetId, () => React.ReactNode> = {
  greeting: Greeting,
  today: TodayWidget,
  timeline: TimelineWidget,
  next: NextWidget,
  habits: HabitsWidget,
  week: WeekWidget,
  projects: ProjectsWidget,
  journal: JournalWidget,
  capture: CaptureWidget,
};
