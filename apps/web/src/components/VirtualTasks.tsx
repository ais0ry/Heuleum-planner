import { useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { Task } from '@heuleum/core';
import { TaskRow } from './TaskRow';
import { SortableTasks } from './Dnd';

/** Large lists (5,000+) are virtualized; small ones stay sortable and animated. */
export function TaskList({
  id,
  tasks,
  compact,
  maxHeight,
}: {
  id: string;
  tasks: Task[];
  compact?: boolean;
  maxHeight?: number;
}) {
  if (tasks.length <= 150) return <SortableTasks id={id} tasks={tasks} compact={compact} />;
  return <VirtualTasks tasks={tasks} compact={compact} maxHeight={maxHeight ?? 640} />;
}

function VirtualTasks({
  tasks,
  compact,
  maxHeight,
}: {
  tasks: Task[];
  compact?: boolean;
  maxHeight: number;
}) {
  const parent = useRef<HTMLDivElement>(null);
  const ids = tasks.map((t) => t.id);
  const v = useVirtualizer({
    count: tasks.length,
    getScrollElement: () => parent.current,
    estimateSize: () => (compact ? 42 : 54),
    overscan: 12,
  });
  return (
    <div
      ref={parent}
      role="listbox"
      aria-multiselectable
      className="heu-scroll"
      style={{ maxHeight }}
    >
      <div style={{ height: v.getTotalSize(), position: 'relative' }}>
        {v.getVirtualItems().map((item) => (
          <div
            key={tasks[item.index]!.id}
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              transform: `translateY(${item.start}px)`,
            }}
          >
            <TaskRow task={tasks[item.index]!} visibleIds={ids} compact={compact} still />
          </div>
        ))}
      </div>
    </div>
  );
}
