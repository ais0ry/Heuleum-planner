/**
 * One drag-and-drop context for the whole app (dnd-kit). Drop targets describe themselves
 * through `data`, so a task can be dragged from any list onto a list (reorder), a week day,
 * a board column or the day timeline.
 */
import { useState, type ReactNode } from 'react';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { addMinutes, startOfDay } from 'date-fns';
import type { Task, TaskStatus } from '@heuleum/core';
import { useApp } from '../state/store';
import { moveTasksToDay, reorderTasks, scheduleTask, updateTask } from '../state/actions';
import { TaskRow } from './TaskRow';

export type DropData =
  | { kind: 'list'; ids: string[] }
  | { kind: 'day'; date: string }
  | { kind: 'status'; status: TaskStatus }
  | { kind: 'timeline'; date: string; startHour: number; pxPerMinute: number; snap: number };

export function AppDnd({ children }: { children: ReactNode }) {
  const [active, setActive] = useState<Task | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    // Space/Enter are Heuleum's complete/edit keys, so keyboard dragging uses G (grab), then
    // arrows, and G or Enter to drop.
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: ['KeyG'], cancel: ['Escape'], end: ['KeyG', 'Enter', 'Space'] },
    }),
  );

  const onStart = (e: DragStartEvent) => {
    const id = String(e.active.id).replace(/^drag:/, '');
    setActive(useApp.getState().tasks.find((t) => t.id === id) ?? null);
  };

  const onEnd = async (e: DragEndEvent) => {
    setActive(null);
    const id = String(e.active.id).replace(/^drag:/, '');
    const over = e.over;
    if (!over) return;
    const data = (over.data.current ?? {}) as Partial<DropData> & {
      sortable?: { containerId: string };
      list?: string[];
    };
    const selected = useApp.getState().selected;
    const ids = selected.includes(id) ? selected : [id];

    // Sortable item dropped on another item in the same list → reorder.
    if (data.sortable && data.list) {
      const list = data.list;
      const from = list.indexOf(id);
      const to = list.indexOf(String(over.id));
      if (from >= 0 && to >= 0 && from !== to) await reorderTasks(arrayMove(list, from, to));
      return;
    }
    if (data.kind === 'day') {
      await moveTasksToDay(ids, startOfDay(new Date(data.date!)));
    } else if (data.kind === 'status') {
      for (const x of ids) {
        await updateTask(x, {
          status: data.status!,
          completedAt: data.status === 'done' ? new Date().toISOString() : null,
        });
      }
    } else if (data.kind === 'timeline') {
      // Where did the pointer end up? activator position + delta, relative to the timeline top.
      const pointer = e.activatorEvent as PointerEvent | MouseEvent;
      const y = ('clientY' in pointer ? pointer.clientY : 0) + e.delta.y - over.rect.top;
      const minutes =
        Math.round(y / data.pxPerMinute! / data.snap!) * data.snap! + data.startHour! * 60;
      const task = useApp.getState().tasks.find((t) => t.id === id);
      const est = task?.estimateMinutes ?? useApp.getState().settings.defaultEstimateMinutes;
      const start = addMinutes(startOfDay(new Date(data.date!)), Math.max(0, minutes));
      await scheduleTask(id, start, addMinutes(start, est));
    }
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={onStart}
      onDragEnd={onEnd}
      onDragCancel={() => setActive(null)}
    >
      {children}
      <DragOverlay dropAnimation={{ duration: 180, easing: 'cubic-bezier(0.22,1,0.36,1)' }}>
        {active ? (
          <div className="glass-strong rounded-[14px] shadow-2xl">
            <TaskRow task={active} still compact />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

/** Sortable list of tasks. */
export function SortableTasks({
  id,
  tasks,
  compact,
}: {
  id: string;
  tasks: Task[];
  compact?: boolean;
}) {
  const ids = tasks.map((t) => t.id);
  return (
    <SortableContext id={id} items={ids} strategy={verticalListSortingStrategy}>
      <div role="listbox" aria-multiselectable className="flex flex-col gap-0.5">
        {tasks.map((t) => (
          <SortableRow key={t.id} task={t} list={ids} compact={compact} />
        ))}
      </div>
    </SortableContext>
  );
}

function SortableRow({ task, list, compact }: { task: Task; list: string[]; compact?: boolean }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
    data: { list },
  });
  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Translate.toString(transform),
        transition,
        opacity: isDragging ? 0.35 : 1,
      }}
    >
      <TaskRow
        task={task}
        visibleIds={list}
        compact={compact}
        dragHandleProps={{ ...attributes, ...listeners, role: 'option', tabIndex: -1 }}
      />
    </div>
  );
}

/** A non-sortable draggable row (e.g. in dashboard widgets). */
export function DraggableTask({ task, compact }: { task: Task; compact?: boolean }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `drag:${task.id}` });
  return (
    <div ref={setNodeRef} style={{ opacity: isDragging ? 0.35 : 1 }}>
      <TaskRow
        task={task}
        compact={compact}
        dragHandleProps={{ ...attributes, ...listeners, role: 'option', tabIndex: -1 }}
      />
    </div>
  );
}

export function DropZone({
  id,
  data,
  className,
  children,
}: {
  id: string;
  data: DropData;
  className?: string;
  children: ReactNode | ((isOver: boolean) => ReactNode);
}) {
  const { setNodeRef, isOver } = useDroppable({ id, data });
  return (
    <div ref={setNodeRef} className={className} data-over={isOver || undefined}>
      {typeof children === 'function' ? children(isOver) : children}
    </div>
  );
}
