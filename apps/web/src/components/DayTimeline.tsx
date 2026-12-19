import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { eventsOnDay, tasksOnDay, type CalendarEvent, type Task } from '@heuleum/core';
import { useTranslation } from '@heuleum/i18n';
import { cx } from '@heuleum/ui';
import { Sparkles } from 'lucide-react';
import { format, isSameDay, startOfDay } from 'date-fns';
import { useApp } from '../state/store';
import { updateTask } from '../state/actions';
import { DropZone } from './Dnd';
import { hhmm } from '../lib/format';

interface Props {
  date?: Date;
  startHour?: number;
  endHour?: number;
  pxPerHour?: number;
  interactive?: boolean;
  compact?: boolean;
  /** Scroll so "now" is visible on mount. */
  scrollToNow?: boolean;
}

const SNAP = 15;

interface Item {
  id: string;
  kind: 'event' | 'task';
  title: string;
  start: number; // minutes from midnight
  end: number;
  color?: string;
  task?: Task;
  event?: CalendarEvent;
  mul?: boolean;
  done?: boolean;
}

/** Lay out overlapping items into columns. */
function layout(items: Item[]) {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end);
  const out: (Item & { col: number; cols: number })[] = [];
  let group: (Item & { col: number; cols: number })[] = [];
  let groupEnd = -1;
  const flush = () => {
    const cols = Math.max(1, ...group.map((g) => g.col + 1));
    group.forEach((g) => (g.cols = cols));
    out.push(...group);
    group = [];
  };
  for (const it of sorted) {
    if (it.start >= groupEnd) {
      flush();
      groupEnd = it.end;
    }
    const used = new Set(group.filter((g) => g.end > it.start).map((g) => g.col));
    let col = 0;
    while (used.has(col)) col++;
    group.push({ ...it, col, cols: 1 });
    groupEnd = Math.max(groupEnd, it.end);
  }
  flush();
  return out;
}

export function DayTimeline({
  date = new Date(),
  startHour = 6,
  endHour = 24,
  pxPerHour = 56,
  interactive,
  compact,
  scrollToNow,
}: Props) {
  const { t } = useTranslation();
  const tasks = useApp((s) => s.tasks);
  const events = useApp((s) => s.events);
  const projects = useApp((s) => s.projects);
  const openTask = useApp((s) => s.openTask);
  const scroller = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(() => new Date());
  const ppm = pxPerHour / 60;

  useEffect(() => {
    const i = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(i);
  }, []);

  const items = useMemo(() => {
    const sod = startOfDay(date).getTime();
    const mins = (iso: string) => Math.round((new Date(iso).getTime() - sod) / 60_000);
    const ev: Item[] = eventsOnDay(events, date)
      .filter((e) => !e.allDay)
      .map((e) => ({
        id: e.id,
        kind: 'event',
        title: e.title,
        start: Math.max(0, mins(e.start)),
        end: Math.min(24 * 60, mins(e.end)),
        event: e,
      }));
    const tk: Item[] = tasksOnDay(tasks, date)
      .filter((x) => x.scheduledStart && x.scheduledEnd)
      .map((x) => ({
        id: x.id,
        kind: 'task',
        title: x.title,
        start: mins(x.scheduledStart!),
        end: Math.max(mins(x.scheduledStart!) + 15, mins(x.scheduledEnd!)),
        color: x.projectId ? projects.find((p) => p.id === x.projectId)?.color : undefined,
        task: x,
        mul: x.scheduledByMul,
        done: x.status === 'done',
      }));
    return layout([...ev, ...tk]);
  }, [tasks, events, projects, date]);

  useEffect(() => {
    if (!scrollToNow || !scroller.current) return;
    const m = now.getHours() * 60 + now.getMinutes();
    scroller.current.scrollTop = Math.max(0, (m - startHour * 60) * ppm - 80);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollToNow]);

  const allDay = eventsOnDay(events, date).filter((e) => e.allDay);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const showNow = isSameDay(now, date) && nowMin >= startHour * 60 && nowMin <= endHour * 60;
  const height = (endHour - startHour) * pxPerHour;

  const body = (
    <div className="relative" style={{ height }}>
      {Array.from({ length: endHour - startHour }, (_, i) => (
        <div
          key={i}
          className="absolute left-0 right-0 flex items-start"
          style={{ top: i * pxPerHour }}
        >
          <span className="w-11 shrink-0 -translate-y-2 pr-2 text-right text-[11px] text-fg-3 tabular">
            {String(startHour + i).padStart(2, '0')}:00
          </span>
          <span className="h-px flex-1 bg-hairline" />
        </div>
      ))}
      <div className="absolute bottom-0 left-12 right-1 top-0">
        {items
          .filter((it) => it.end > startHour * 60 && it.start < endHour * 60)
          .map((it) => (
            <Block
              key={it.id}
              item={it}
              ppm={ppm}
              startHour={startHour}
              interactive={interactive && it.kind === 'task'}
              compact={compact}
              onOpen={() => it.task && openTask(it.task.id)}
              label={t('dashboard.now')}
            />
          ))}
        {showNow && (
          <div
            className="pointer-events-none absolute left-[-6px] right-0 z-20 flex items-center"
            style={{ top: (nowMin - startHour * 60) * ppm }}
          >
            <span className="h-2.5 w-2.5 rounded-pill bg-accent shadow-[0_0_12px_var(--heu-accent)]" />
            <span className="h-[2px] flex-1 bg-accent" />
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      {allDay.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5 pl-12">
          {allDay.map((e) => (
            <span
              key={e.id}
              className="rounded-pill bg-jade-soft px-2.5 py-0.5 text-[12px] text-jade-strong"
            >
              {e.title}
            </span>
          ))}
        </div>
      )}
      <div ref={scroller} className="heu-scroll min-h-0 flex-1 pt-2">
        {interactive ? (
          <DropZone
            id={`timeline:${format(date, 'yyyy-MM-dd')}`}
            data={{
              kind: 'timeline',
              date: startOfDay(date).toISOString(),
              startHour,
              pxPerMinute: ppm,
              snap: SNAP,
            }}
            className="data-[over]:rounded-[14px] data-[over]:bg-accent-soft/40"
          >
            {body}
          </DropZone>
        ) : (
          body
        )}
      </div>
    </div>
  );
}

function Block({
  item,
  ppm,
  startHour,
  interactive,
  compact,
  onOpen,
}: {
  item: Item & { col: number; cols: number };
  ppm: number;
  startHour: number;
  interactive?: boolean;
  compact?: boolean;
  onOpen: () => void;
  label: string;
}) {
  const [drag, setDrag] = useState<{ mode: 'move' | 'resize'; y0: number; dy: number } | null>(
    null,
  );
  const dyMin = drag ? Math.round(drag.dy / ppm / SNAP) * SNAP : 0;
  const start = item.start + (drag?.mode === 'move' ? dyMin : 0);
  const end = item.end + dyMin;
  const top = (start - startHour * 60) * ppm;
  const h = Math.max(18, (end - start) * ppm - 2);
  const isEvent = item.kind === 'event';
  const color = item.color ?? 'var(--heu-accent)';

  const onPointerDown = (mode: 'move' | 'resize') => (e: React.PointerEvent) => {
    if (!interactive) return;
    e.stopPropagation();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    setDrag({ mode, y0: e.clientY, dy: 0 });
  };
  const onPointerMove = (e: React.PointerEvent) =>
    drag && setDrag({ ...drag, dy: e.clientY - drag.y0 });
  const onPointerUp = async () => {
    if (!drag) return;
    const d = dyMin;
    const mode = drag.mode;
    setDrag(null);
    if (!d) {
      if (mode === 'move') onOpen();
      return;
    }
    const task = item.task!;
    const s = new Date(task.scheduledStart!);
    const en = new Date(task.scheduledEnd!);
    if (mode === 'move') s.setMinutes(s.getMinutes() + d);
    en.setMinutes(en.getMinutes() + d);
    if (en <= s) return;
    await updateTask(task.id, {
      scheduledStart: s.toISOString(),
      scheduledEnd: en.toISOString(),
      scheduledByMul: false,
      estimateMinutes: Math.round((en.getTime() - s.getTime()) / 60_000),
    });
  };

  const sod = new Date();
  sod.setHours(0, 0, 0, 0);
  return (
    <motion.div
      layout={!drag}
      initial={{ opacity: 0, scale: 0.97 }}
      animate={{ opacity: 1, scale: 1 }}
      onPointerDown={interactive ? onPointerDown('move') : undefined}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onClick={!interactive ? onOpen : undefined}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && onOpen()}
      aria-label={`${item.title} ${hhmm(sod.getTime() + start * 60_000)}–${hhmm(sod.getTime() + end * 60_000)}`}
      className={cx(
        'absolute overflow-hidden rounded-[12px] px-2.5 py-1 text-[12px] leading-tight',
        isEvent ? 'border border-hairline bg-hover text-fg-2' : 'text-fg shadow-sm',
        interactive && 'cursor-grab active:cursor-grabbing',
        drag && 'z-30 shadow-xl',
        item.done && 'opacity-50',
      )}
      style={{
        top,
        height: h,
        left: `calc(${(item.col / item.cols) * 100}% + 2px)`,
        width: `calc(${100 / item.cols}% - 4px)`,
        background: isEvent
          ? undefined
          : `color-mix(in oklab, ${color} 18%, var(--heu-glass-strong))`,
        borderLeft: isEvent ? undefined : `3px solid ${color}`,
      }}
    >
      <div className="flex items-center gap-1 font-medium">
        {item.mul && <Sparkles size={10} className="shrink-0 text-accent" />}
        <span className={cx('truncate', item.done && 'line-through')}>{item.title}</span>
      </div>
      {!compact && h > 30 && (
        <div className="text-[11px] text-fg-3 tabular">
          {hhmm(sod.getTime() + start * 60_000)}–{hhmm(sod.getTime() + end * 60_000)}
        </div>
      )}
      {interactive && (
        <div
          onPointerDown={onPointerDown('resize')}
          className="absolute bottom-0 left-0 right-0 h-2 cursor-ns-resize"
          aria-hidden
        />
      )}
    </motion.div>
  );
}
