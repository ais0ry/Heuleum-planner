import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import Markdown from 'react-markdown';
import { extractWikiLinks, newId, resolveWikiLink, type Priority, type Task } from '@heuleum/core';
import { useTranslation } from '@heuleum/i18n';
import { Button, IconButton, TaskCheck, cx } from '@heuleum/ui';
import { Link2, Scissors, Timer, Trash2, X, Eye, PencilLine } from 'lucide-react';
import { format } from 'date-fns';
import { useApp } from '../state/store';
import {
  addSubtask,
  deleteTasks,
  splitWithMul,
  toggleComplete,
  updateTask,
} from '../state/actions';
import { startFocus } from '../lib/focus';
import { TaskRow } from './TaskRow';

const REPEATS: { key: string; rule: string | null }[] = [
  { key: 'none', rule: null },
  { key: 'daily', rule: 'FREQ=DAILY' },
  { key: 'weekdays', rule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR' },
  { key: 'weekly', rule: 'FREQ=WEEKLY' },
  { key: 'monthly', rule: 'FREQ=MONTHLY' },
];

const toLocalInput = (iso: string | null) =>
  iso ? format(new Date(iso), "yyyy-MM-dd'T'HH:mm") : '';
const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);

export function TaskDetail() {
  const id = useApp((s) => s.detailTaskId);
  const task = useApp((s) => s.tasks.find((t) => t.id === id));
  const close = () => useApp.getState().set({ detailTaskId: null });
  return (
    <AnimatePresence>
      {task && (
        <motion.aside
          key="detail"
          initial={{ opacity: 0, x: 40 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 40 }}
          className="glass-strong fixed bottom-3 right-3 top-3 z-30 flex w-[min(440px,94vw)] flex-col rounded-[28px]"
          aria-label={task.title}
        >
          <Detail key={task.id} task={task} onClose={close} />
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

function Detail({ task, onClose }: { task: Task; onClose: () => void }) {
  const { t } = useTranslation();
  const projects = useApp((s) => s.projects);
  const allTasks = useApp((s) => s.tasks);
  const subtasks = useMemo(
    () =>
      allTasks
        .filter((x) => x.parentTaskId === task.id && !x.deletedAt)
        .sort((a, b) => a.order - b.order),
    [allTasks, task.id],
  );
  const [title, setTitle] = useState(task.title);
  const [notes, setNotes] = useState(task.notes);
  const [preview, setPreview] = useState(Boolean(task.notes));
  const [tags, setTags] = useState(task.tags.join(' '));
  const [sub, setSub] = useState('');
  const [item, setItem] = useState('');

  useEffect(() => setTitle(task.title), [task.title]);

  const links = extractWikiLinks(notes)
    .map((l) => ({ label: l, target: resolveWikiLink(l, allTasks, projects) }))
    .filter((l) => l.target);

  const saveNotes = () => notes !== task.notes && void updateTask(task.id, { notes });

  return (
    <>
      <div className="flex items-center gap-3 p-5 pb-3">
        <TaskCheck
          checked={task.status === 'done'}
          onChange={() => void toggleComplete(task.id)}
          label={t('task.complete')}
          priority={task.priority}
        />
        <input
          id="task-title-input"
          value={title}
          aria-label={t('task.title')}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() =>
            title.trim() &&
            title !== task.title &&
            void updateTask(task.id, { title: title.trim() })
          }
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          className="min-w-0 flex-1 bg-transparent text-[22px] font-semibold tracking-tight outline-none"
        />
        <IconButton label={t('common.close')} onClick={onClose}>
          <X size={18} />
        </IconButton>
      </div>

      <div className="heu-scroll flex-1 space-y-5 px-5 pb-5">
        {/* Priority */}
        <Field label={t('task.priority')}>
          <div className="flex gap-1.5">
            {([1, 2, 3, 4] as Priority[]).map((p) => (
              <button
                key={p}
                onClick={() => void updateTask(task.id, { priority: p })}
                className={cx(
                  'h-8 rounded-pill px-3 text-[13px] font-semibold transition-colors',
                  task.priority === p
                    ? p === 1
                      ? 'bg-accent text-white'
                      : 'bg-accent-soft text-accent'
                    : 'bg-hover text-fg-3 hover:text-fg-2',
                )}
              >
                P{p}
              </button>
            ))}
          </div>
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label={t('task.due')}>
            <input
              id="task-due-input"
              type="datetime-local"
              value={toLocalInput(task.dueAt)}
              onChange={(e) => void updateTask(task.id, { dueAt: fromLocalInput(e.target.value) })}
              className="h-9 w-full rounded-[12px] bg-hover px-2.5 text-[13px] outline-none"
            />
          </Field>
          <Field label={t('task.estimate')}>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={5}
                step={5}
                value={task.estimateMinutes ?? ''}
                placeholder="—"
                onChange={(e) =>
                  void updateTask(task.id, {
                    estimateMinutes: e.target.value ? Number(e.target.value) : null,
                  })
                }
                className="h-9 w-full rounded-[12px] bg-hover px-2.5 text-[13px] tabular outline-none"
                aria-label={t('task.estimate')}
              />
              <span className="text-[12px] text-fg-3">min</span>
            </div>
          </Field>
          <Field label={t('task.scheduled')}>
            <input
              type="datetime-local"
              value={toLocalInput(task.scheduledStart)}
              onChange={(e) => {
                const start = fromLocalInput(e.target.value);
                const len = (task.estimateMinutes ?? 30) * 60_000;
                void updateTask(task.id, {
                  scheduledStart: start,
                  scheduledEnd: start
                    ? new Date(new Date(start).getTime() + len).toISOString()
                    : null,
                  scheduledByMul: false,
                });
              }}
              className="h-9 w-full rounded-[12px] bg-hover px-2.5 text-[13px] outline-none"
              aria-label={t('task.scheduled')}
            />
          </Field>
          <Field label={t('task.repeat')}>
            <select
              value={
                REPEATS.find((r) => r.rule === task.recurrenceRule)?.key ??
                (task.recurrenceRule ? 'custom' : 'none')
              }
              onChange={(e) =>
                void updateTask(task.id, {
                  recurrenceRule:
                    REPEATS.find((r) => r.key === e.target.value)?.rule ?? task.recurrenceRule,
                })
              }
              className="h-9 w-full rounded-[12px] bg-hover px-2 text-[13px] outline-none"
              aria-label={t('task.repeat')}
            >
              {REPEATS.map((r) => (
                <option key={r.key} value={r.key}>
                  {t(`task.repeatOptions.${r.key}`)}
                </option>
              ))}
              {task.recurrenceRule && !REPEATS.some((r) => r.rule === task.recurrenceRule) && (
                <option value="custom">{t('task.repeatOptions.custom')}</option>
              )}
            </select>
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label={t('task.project')}>
            <select
              id="task-project-input"
              value={task.projectId ?? ''}
              onChange={(e) => void updateTask(task.id, { projectId: e.target.value || null })}
              className="h-9 w-full rounded-[12px] bg-hover px-2 text-[13px] outline-none"
            >
              <option value="">{t('common.inbox')}</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('task.tags')}>
            <input
              id="task-tags-input"
              value={tags}
              placeholder="#uni #health"
              onChange={(e) => setTags(e.target.value)}
              onBlur={() =>
                void updateTask(task.id, {
                  tags: [
                    ...new Set(
                      tags
                        .split(/[\s,]+/)
                        .map((x) => x.replace(/^#/, '').toLowerCase())
                        .filter(Boolean),
                    ),
                  ],
                })
              }
              className="h-9 w-full rounded-[12px] bg-hover px-2.5 text-[13px] outline-none"
            />
          </Field>
        </div>

        {/* Notes */}
        <Field
          label={t('task.notes')}
          extra={
            <IconButton
              size="sm"
              label={preview ? t('common.edit') : t('common.show')}
              onClick={() => setPreview(!preview)}
            >
              {preview ? <PencilLine size={14} /> : <Eye size={14} />}
            </IconButton>
          }
        >
          {preview && notes ? (
            <div
              className="markdown min-h-[80px] cursor-text rounded-[14px] bg-hover px-3 py-2 text-[14px]"
              onDoubleClick={() => setPreview(false)}
            >
              <Markdown
                components={{
                  p: ({ children }) => <p>{linkify(children)}</p>,
                  li: ({ children }) => <li>{linkify(children)}</li>,
                }}
              >
                {notes}
              </Markdown>
            </div>
          ) : (
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              onBlur={() => {
                saveNotes();
                if (notes) setPreview(true);
              }}
              placeholder={t('task.notesPlaceholder')}
              rows={5}
              className="w-full resize-y rounded-[14px] bg-hover px-3 py-2 text-[14px] outline-none placeholder:text-fg-3"
            />
          )}
          {links.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {links.map((l) => (
                <button
                  key={l.label}
                  onClick={() => {
                    const target = l.target!;
                    if (target.type === 'task')
                      useApp.getState().set({ detailTaskId: target.item.id });
                    else
                      useApp
                        .getState()
                        .set({ tab: 'projects', projectId: target.item.id, detailTaskId: null });
                  }}
                  className="inline-flex h-7 items-center gap-1 rounded-pill bg-accent-soft px-2.5 text-[12px] font-medium text-accent"
                >
                  <Link2 size={12} /> {l.label}
                </button>
              ))}
            </div>
          )}
        </Field>

        {/* Subtasks */}
        <Field label={t('task.subtasks')}>
          <div className="flex flex-col">
            <AnimatePresence initial={false}>
              {subtasks.map((s) => (
                <TaskRow key={s.id} task={s} compact />
              ))}
            </AnimatePresence>
            <input
              value={sub}
              onChange={(e) => setSub(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && sub.trim()) {
                  void addSubtask(task, sub);
                  setSub('');
                }
              }}
              placeholder={t('task.addSubtask')}
              className="mt-1 h-9 rounded-[12px] bg-transparent px-3 text-[14px] outline-none placeholder:text-fg-3 focus:bg-hover"
            />
          </div>
        </Field>

        {/* Checklist */}
        <Field label={t('task.checklist')}>
          <div className="flex flex-col gap-1">
            {task.checklist.map((c) => (
              <label
                key={c.id}
                className="group flex items-center gap-2.5 rounded-[12px] px-2 py-1 hover:bg-hover"
              >
                <input
                  type="checkbox"
                  checked={c.done}
                  onChange={() =>
                    void updateTask(task.id, {
                      checklist: task.checklist.map((x) =>
                        x.id === c.id ? { ...x, done: !x.done } : x,
                      ),
                    })
                  }
                  className="h-4 w-4 accent-[var(--heu-jade)]"
                />
                <span className={cx('flex-1 text-[14px]', c.done && 'text-fg-3 line-through')}>
                  {c.text}
                </span>
                <button
                  aria-label={t('common.delete')}
                  className="opacity-0 group-hover:opacity-60"
                  onClick={() =>
                    void updateTask(task.id, {
                      checklist: task.checklist.filter((x) => x.id !== c.id),
                    })
                  }
                >
                  <X size={12} />
                </button>
              </label>
            ))}
            <input
              value={item}
              onChange={(e) => setItem(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && item.trim()) {
                  void updateTask(task.id, {
                    checklist: [...task.checklist, { id: newId(), text: item.trim(), done: false }],
                  });
                  setItem('');
                }
              }}
              placeholder={t('task.addChecklist')}
              className="h-9 rounded-[12px] bg-transparent px-3 text-[14px] outline-none placeholder:text-fg-3 focus:bg-hover"
            />
          </div>
        </Field>
        <p className="text-[12px] text-fg-3">{t(`task.source.${task.source}`)}</p>
      </div>

      <div className="flex items-center gap-2 border-t border-hairline p-4">
        <Button
          size="sm"
          variant="soft"
          icon={<Timer size={15} />}
          onClick={() => void startFocus({ taskId: task.id })}
        >
          {t('task.focus')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          icon={<Scissors size={15} />}
          onClick={() => void splitWithMul(task.id)}
        >
          {t('task.split')}
        </Button>
        <div className="flex-1" />
        <IconButton label={t('common.delete')} onClick={() => void deleteTasks([task.id])}>
          <Trash2 size={16} />
        </IconButton>
      </div>
    </>
  );
}

/** Turn [[Links]] inside rendered markdown text into styled spans. */
function linkify(children: React.ReactNode): React.ReactNode {
  if (typeof children === 'string') {
    const parts = children.split(/(\[\[[^\]]+\]\])/g);
    return parts.map((p, i) =>
      /^\[\[.+\]\]$/.test(p) ? (
        <span key={i} className="rounded-md bg-accent-soft px-1 text-accent">
          {p.slice(2, -2)}
        </span>
      ) : (
        p
      ),
    );
  }
  if (Array.isArray(children)) return children.map((c, i) => <span key={i}>{linkify(c)}</span>);
  return children;
}

function Field({
  label,
  children,
  extra,
}: {
  label: string;
  children: React.ReactNode;
  extra?: React.ReactNode;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-[12px] font-semibold uppercase tracking-wider text-fg-3">
          {label}
        </span>
        {extra}
      </div>
      {children}
    </div>
  );
}
