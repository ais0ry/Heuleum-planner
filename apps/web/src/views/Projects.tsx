import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  projectProgress,
  type Goal,
  type Project,
  type Task,
  type TaskStatus,
} from '@heuleum/core';
import { useTranslation } from '@heuleum/i18n';
import {
  Button,
  EmptyState,
  IconButton,
  ProgressPill,
  ProgressRing,
  Segmented,
  cx,
} from '@heuleum/ui';
import { Archive, Inbox, Plus, Target, Trophy } from 'lucide-react';
import { useApp } from '../state/store';
import { getServices } from '../state/services';
import { createGoal, createProject } from '../state/actions';
import { CaptureBar } from '../components/CaptureBar';
import { DropZone } from '../components/Dnd';
import { TaskList } from '../components/VirtualTasks';
import { TaskRow } from '../components/TaskRow';

const INBOX = '__inbox__';

export function Projects() {
  const { t } = useTranslation();
  const goals = useApp((s) => s.goals);
  const projects = useApp((s) => s.projects);
  const tasks = useApp((s) => s.tasks);
  const projectId = useApp((s) => s.projectId);
  const set = useApp((s) => s.set);
  const [newGoal, setNewGoal] = useState('');
  const [newProject, setNewProject] = useState<{ goalId: string | null; title: string } | null>(
    null,
  );
  const active = projects.filter((p) => p.status === 'active').sort((a, b) => a.order - b.order);
  const selected =
    projectId === INBOX ? null : (projects.find((p) => p.id === projectId) ?? active[0] ?? null);
  const showInbox = projectId === INBOX || (!selected && active.length === 0);

  const byGoal = useMemo(() => {
    const m = new Map<string | null, Project[]>();
    for (const p of active) m.set(p.goalId, [...(m.get(p.goalId) ?? []), p]);
    return m;
  }, [active]);

  const projectButton = (p: Project) => {
    const pr = projectProgress(p, tasks);
    const isSel = !showInbox && selected?.id === p.id;
    return (
      <button
        key={p.id}
        onClick={() => set({ projectId: p.id })}
        className={cx(
          'flex w-full items-center gap-2.5 rounded-pill px-3 py-2 text-left text-[14px] transition-colors',
          isSel ? 'bg-accent-soft text-fg' : 'text-fg-2 hover:bg-hover',
        )}
      >
        <span className="h-2.5 w-2.5 shrink-0 rounded-pill" style={{ background: p.color }} />
        <span className="min-w-0 flex-1 truncate">{p.title}</span>
        <span className="text-[11px] text-fg-3 tabular">{pr.total - pr.done || ''}</span>
      </button>
    );
  };

  const addProjectInput = (goalId: string | null) =>
    newProject && newProject.goalId === goalId ? (
      <input
        autoFocus
        value={newProject.title}
        placeholder={t('projects.projectPlaceholder')}
        onChange={(e) => setNewProject({ goalId, title: e.target.value })}
        onBlur={() => setNewProject(null)}
        onKeyDown={async (e) => {
          if (e.key === 'Enter') {
            const p = await createProject(newProject.title, goalId);
            setNewProject(null);
            if (p) set({ projectId: p.id });
          }
          if (e.key === 'Escape') setNewProject(null);
        }}
        className="h-9 w-full rounded-pill bg-hover px-3 text-[14px] outline-none"
      />
    ) : null;

  return (
    <div className="mx-auto grid h-full max-w-[1240px] grid-cols-1 gap-4 md:grid-cols-[260px_minmax(0,1fr)]">
      <aside className="glass heu-scroll flex flex-col gap-1 p-3">
        <button
          onClick={() => set({ projectId: INBOX })}
          className={cx(
            'flex items-center gap-2.5 rounded-pill px-3 py-2 text-[14px]',
            showInbox ? 'bg-accent-soft' : 'text-fg-2 hover:bg-hover',
          )}
        >
          <Inbox size={15} /> {t('common.inbox')}
        </button>
        <div className="mt-3 flex items-center justify-between px-3">
          <span className="text-[12px] font-semibold uppercase tracking-wider text-fg-3">
            {t('projects.goals')}
          </span>
        </div>
        {goals
          .filter((g) => g.status !== 'archived')
          .map((g) => (
            <GoalBlock
              key={g.id}
              goal={g}
              projects={byGoal.get(g.id) ?? []}
              render={projectButton}
              onAdd={() => setNewProject({ goalId: g.id, title: '' })}
            >
              {addProjectInput(g.id)}
            </GoalBlock>
          ))}
        <input
          value={newGoal}
          onChange={(e) => setNewGoal(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && newGoal.trim()) {
              void createGoal(newGoal);
              setNewGoal('');
            }
          }}
          placeholder={`+ ${t('projects.newGoal')}`}
          className="h-9 rounded-pill bg-transparent px-3 text-[13px] outline-none placeholder:text-fg-3 focus:bg-hover"
        />
        <div className="mt-3 flex items-center justify-between px-3">
          <span className="text-[12px] font-semibold uppercase tracking-wider text-fg-3">
            {t('projects.noGoal')}
          </span>
          <IconButton
            size="sm"
            label={t('projects.newProject')}
            onClick={() => setNewProject({ goalId: null, title: '' })}
          >
            <Plus size={14} />
          </IconButton>
        </div>
        {(byGoal.get(null) ?? []).map(projectButton)}
        {addProjectInput(null)}
      </aside>

      <section className="flex min-h-0 flex-col gap-4">
        {showInbox ? (
          <InboxView />
        ) : selected ? (
          <ProjectView key={selected.id} project={selected} />
        ) : (
          <div className="glass">
            <EmptyState
              kind="calm"
              title={t('projects.emptyTitle')}
              hint={t('projects.emptyHint')}
              action={
                <Button
                  variant="primary"
                  size="sm"
                  icon={<Plus size={15} />}
                  onClick={() => setNewProject({ goalId: null, title: '' })}
                >
                  {t('projects.newProject')}
                </Button>
              }
            />
          </div>
        )}
      </section>
    </div>
  );
}

function GoalBlock({
  goal,
  projects,
  render,
  onAdd,
  children,
}: {
  goal: Goal;
  projects: Project[];
  render: (p: Project) => React.ReactNode;
  onAdd: () => void;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  const tasks = useApp((s) => s.tasks);
  const ratio = projects.length
    ? projects.reduce((s, p) => s + projectProgress(p, tasks).ratio, 0) / projects.length
    : 0;
  return (
    <div className="rounded-[18px] p-1">
      <div className="group flex items-center gap-2 px-2 py-1.5">
        <ProgressRing value={ratio} size={22} stroke={3} color={goal.color} />
        <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{goal.title}</span>
        {goal.status === 'achieved' && <Trophy size={14} className="text-jade" />}
        <IconButton
          size="sm"
          label={t('projects.newProject')}
          onClick={onAdd}
          className="opacity-0 group-hover:opacity-100 focus:opacity-100"
        >
          <Plus size={14} />
        </IconButton>
      </div>
      <div className="ml-3 border-l border-hairline pl-1">
        {projects.map(render)}
        {children}
      </div>
    </div>
  );
}

function InboxView() {
  const { t } = useTranslation();
  const tasks = useApp((s) => s.tasks);
  const list = useMemo(
    () =>
      tasks
        .filter((x) => !x.deletedAt && !x.projectId && !x.parentTaskId && x.status !== 'done')
        .sort((a, b) => a.order - b.order),
    [tasks],
  );
  return (
    <>
      <h1 className="flex items-center gap-2 px-1 text-[28px] font-bold tracking-[-0.02em]">
        <Inbox size={24} className="text-accent" /> {t('common.inbox')}
      </h1>
      <CaptureBar variant="inline" />
      <div className="glass heu-scroll min-h-0 flex-1 p-3">
        {list.length ? (
          <TaskList id="inbox" tasks={list} />
        ) : (
          <EmptyState kind="done" title={t('today.emptyTitle')} />
        )}
      </div>
    </>
  );
}

function ProjectView({ project }: { project: Project }) {
  const { t } = useTranslation();
  const tasks = useApp((s) => s.tasks);
  const goals = useApp((s) => s.goals);
  const [mode, setMode] = useState<'list' | 'board'>('list');
  const own = useMemo(
    () =>
      tasks
        .filter((x) => !x.deletedAt && x.projectId === project.id && !x.parentTaskId)
        .sort((a, b) => a.order - b.order),
    [tasks, project.id],
  );
  const pr = projectProgress(project, tasks);
  const goal = goals.find((g) => g.id === project.goalId);
  const { repo } = getServices();

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3 px-1">
        <div className="min-w-0">
          {goal && (
            <p className="flex items-center gap-1 text-[12px] font-medium text-fg-3">
              <Target size={12} /> {goal.title}
            </p>
          )}
          <input
            defaultValue={project.title}
            onBlur={(e) =>
              e.target.value.trim() &&
              e.target.value !== project.title &&
              void repo.update('project', project.id, { title: e.target.value.trim() })
            }
            className="w-full bg-transparent text-[28px] font-bold tracking-[-0.02em] outline-none"
            aria-label={t('projects.projectPlaceholder')}
          />
        </div>
        <div className="flex items-center gap-2">
          <input
            type="color"
            value={project.color}
            onChange={(e) => void repo.update('project', project.id, { color: e.target.value })}
            className="h-8 w-8 cursor-pointer rounded-pill border-0 bg-transparent"
            aria-label="Color"
          />
          <select
            value={project.goalId ?? ''}
            onChange={(e) =>
              void repo.update('project', project.id, { goalId: e.target.value || null })
            }
            className="h-8 rounded-pill bg-hover px-3 text-[13px] outline-none"
            aria-label={t('projects.goals')}
          >
            <option value="">{t('projects.noGoal')}</option>
            {goals.map((g) => (
              <option key={g.id} value={g.id}>
                {g.title}
              </option>
            ))}
          </select>
          <Segmented
            label="view"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'list', label: t('projects.list') },
              { value: 'board', label: t('projects.board') },
            ]}
          />
          <IconButton
            label={t('projects.archive')}
            onClick={() => void repo.update('project', project.id, { status: 'archived' })}
          >
            <Archive size={16} />
          </IconButton>
        </div>
      </header>
      <div className="glass flex items-center gap-4 p-4">
        <ProgressRing value={pr.ratio} size={52} color={project.color}>
          {Math.round(pr.ratio * 100)}%
        </ProgressRing>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] text-fg-3">
            {t('projects.progress', { done: pr.done, total: pr.total })}
          </p>
          <ProgressPill value={pr.ratio} className="mt-1.5" />
          {pr.next && (
            <p className="mt-2 truncate text-[14px]">
              <span className="text-fg-3">{t('projects.next')}: </span>
              <button
                className="font-medium hover:text-accent"
                onClick={() => useApp.getState().openTask(pr.next!.id)}
              >
                {pr.next.title}
              </button>
            </p>
          )}
        </div>
      </div>
      <CaptureBar variant="inline" projectId={project.id} placeholder={t('projects.addTask')} />
      {mode === 'list' ? (
        <div className="glass heu-scroll min-h-0 flex-1 p-3">
          {own.length ? (
            <TaskList id={`project-${project.id}`} tasks={own.filter((x) => x.status !== 'done')} />
          ) : (
            <EmptyState kind="calm" title={t('today.emptyTitle')} />
          )}
          {own.some((x) => x.status === 'done') && (
            <div className="mt-3 opacity-70">
              {own
                .filter((x) => x.status === 'done')
                .slice(0, 30)
                .map((x) => (
                  <TaskRow key={x.id} task={x} compact />
                ))}
            </div>
          )}
        </div>
      ) : (
        <Board tasks={own} />
      )}
    </>
  );
}

function Board({ tasks }: { tasks: Task[] }) {
  const { t } = useTranslation();
  const cols: TaskStatus[] = ['todo', 'doing', 'done'];
  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 md:grid-cols-3">
      {cols.map((c) => {
        const list = tasks.filter((x) => x.status === c);
        return (
          <DropZone
            key={c}
            id={`status:${c}`}
            data={{ kind: 'status', status: c }}
            className="min-h-[240px]"
          >
            {(over) => (
              <motion.div
                layout
                className={cx(
                  'glass heu-scroll flex h-full flex-col p-3',
                  over && 'ring-2 ring-accent',
                )}
              >
                <h3
                  className={cx(
                    'mb-2 px-2 text-[13px] font-semibold uppercase tracking-wider',
                    c === 'done' ? 'text-jade' : c === 'doing' ? 'text-accent' : 'text-fg-3',
                  )}
                >
                  {t(`projects.${c}`)} <span className="font-normal tabular">{list.length}</span>
                </h3>
                <TaskList id={`board-${c}`} tasks={list} compact />
              </motion.div>
            )}
          </DropZone>
        );
      })}
    </div>
  );
}
