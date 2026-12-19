import { memo } from 'react';
import { motion } from 'motion/react';
import { useTranslation } from '@heuleum/i18n';
import { TaskCheck, cx, listItem } from '@heuleum/ui';
import type { Task } from '@heuleum/core';
import { CalendarClock, GitBranch, Repeat, Sparkles, StickyNote } from 'lucide-react';
import { useApp } from '../state/store';
import { toggleComplete } from '../state/actions';
import { describeRepeat, minutesLabel, taskWhen } from '../lib/format';

interface Props {
  task: Task;
  visibleIds?: string[];
  compact?: boolean;
  /** Disable enter/exit animation (virtualized lists). */
  still?: boolean;
  dragHandleProps?: Record<string, unknown>;
}

export const TaskRow = memo(function TaskRow({
  task,
  visibleIds = [],
  compact,
  still,
  dragHandleProps,
}: Props) {
  const { t } = useTranslation();
  const selected = useApp((s) => s.selected.includes(task.id));
  const project = useApp((s) =>
    task.projectId ? s.projects.find((p) => p.id === task.projectId) : undefined,
  );
  const subCount = useApp(
    (s) => s.tasks.filter((x) => x.parentTaskId === task.id && !x.deletedAt).length,
  );
  const subDone = useApp(
    (s) =>
      s.tasks.filter((x) => x.parentTaskId === task.id && !x.deletedAt && x.status === 'done')
        .length,
  );
  const select = useApp((s) => s.select);
  const openTask = useApp((s) => s.openTask);
  const done = task.status === 'done';
  const when = taskWhen(task);
  const overdue =
    !done && task.dueAt && new Date(task.dueAt) < new Date(new Date().setHours(0, 0, 0, 0));

  const Wrapper = still ? 'div' : motion.div;
  const motionProps = still ? {} : { layout: 'position' as const, ...listItem };

  return (
    <Wrapper
      {...motionProps}
      data-task-id={task.id}
      role="option"
      aria-selected={selected}
      tabIndex={-1}
      onClick={(e: React.MouseEvent) => {
        if (e.metaKey || e.ctrlKey) select(task.id, 'toggle');
        else if (e.shiftKey) select(task.id, 'range', visibleIds);
        else {
          select(task.id);
          openTask(task.id);
        }
      }}
      className={cx(
        cx(
          'group relative flex cursor-default select-none items-center rounded-[14px] transition-colors',
          compact ? 'gap-2 px-2' : 'gap-3 px-3',
        ),
        compact ? 'min-h-[40px] py-1.5' : 'min-h-[48px] py-2',
        selected ? 'bg-accent-soft' : 'hover:bg-hover',
      )}
      {...dragHandleProps}
    >
      <TaskCheck
        checked={done}
        onChange={() => void toggleComplete(task.id)}
        label={`${t('task.complete')}: ${task.title}`}
        priority={task.priority}
      />
      <div className="min-w-0 flex-1">
        <div
          className={cx(
            'leading-snug transition-colors',
            compact ? 'line-clamp-2 text-[14px]' : 'truncate text-[15px]',
            done && 'text-fg-3 line-through decoration-jade/60',
          )}
        >
          {task.title}
        </div>
        {!compact &&
          (when || project || task.tags.length > 0 || task.estimateMinutes || subCount > 0) && (
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[12px] text-fg-3">
              {when && (
                <span
                  className={cx('inline-flex items-center gap-1 tabular', overdue && 'text-accent')}
                >
                  <CalendarClock size={12} />
                  {when}
                </span>
              )}
              {task.estimateMinutes ? (
                <span className="tabular">{minutesLabel(task.estimateMinutes)}</span>
              ) : null}
              {task.recurrenceRule && (
                <span
                  className="inline-flex items-center gap-1"
                  title={describeRepeat(task.recurrenceRule) ?? ''}
                >
                  <Repeat size={12} />
                </span>
              )}
              {subCount > 0 && (
                <span className="inline-flex items-center gap-1 tabular">
                  <GitBranch size={12} /> {subDone}/{subCount}
                </span>
              )}
              {task.notes && <StickyNote size={12} aria-label={t('task.notes')} />}
              {project && (
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-pill" style={{ background: project.color }} />
                  {project.title}
                </span>
              )}
              {task.tags.map((tag) => (
                <span key={tag} className="text-fg-3">
                  #{tag}
                </span>
              ))}
              {task.source === 'ai' && (
                <Sparkles size={12} className="text-accent" aria-label={t('task.source.ai')} />
              )}
            </div>
          )}
      </div>
      {task.priority <= 2 && !done && !compact && (
        <span
          className={cx(
            'rounded-pill px-2 py-0.5 text-[11px] font-semibold',
            task.priority === 1 ? 'bg-accent text-white' : 'bg-accent-soft text-accent',
          )}
        >
          P{task.priority}
        </span>
      )}
    </Wrapper>
  );
});
