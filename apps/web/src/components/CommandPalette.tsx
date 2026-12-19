import { useMemo, useState } from 'react';
import { Command } from 'cmdk';
import { AnimatePresence, motion } from 'motion/react';
import { searchTasks } from '@heuleum/core';
import { useTranslation } from '@heuleum/i18n';
import { Kbd, MulAvatar } from '@heuleum/ui';
import {
  CalendarDays,
  CalendarRange,
  FolderKanban,
  FolderPlus,
  Keyboard,
  LayoutGrid,
  Moon,
  NotebookPen,
  Plus,
  Settings,
  Sparkles,
  Sun,
  Sunrise,
  Sunset,
  Target,
  Timer,
  Undo2,
  CheckCircle2,
} from 'lucide-react';
import { TABS, useApp, type Tab } from '../state/store';
import {
  captureTask,
  createGoal,
  createProject,
  planDay,
  undoAllMulToday,
  updateSettings,
} from '../state/actions';
import { startFocus } from '../lib/focus';
import { keyLabel } from '../platform';

const TAB_ICONS: Record<Tab, typeof Sun> = {
  dashboard: LayoutGrid,
  today: Sun,
  week: CalendarRange,
  projects: FolderKanban,
  calendar: CalendarDays,
  journal: NotebookPen,
  focus: Timer,
  settings: Settings,
  activity: Sparkles,
};

export function CommandPalette() {
  const { t } = useTranslation();
  const open = useApp((s) => s.paletteOpen);
  const set = useApp((s) => s.set);
  const tasks = useApp((s) => s.tasks);
  const projects = useApp((s) => s.projects);
  const settings = useApp((s) => s.settings);
  const [q, setQ] = useState('');

  const close = () => {
    set({ paletteOpen: false });
    setQ('');
  };
  const run = (fn: () => unknown) => () => {
    close();
    void fn();
  };

  const hits = useMemo(() => (q.trim().length > 1 ? searchTasks(tasks, q, 8) : []), [q, tasks]);
  const projectHits = useMemo(
    () =>
      q.trim()
        ? projects.filter((p) => p.title.toLowerCase().includes(q.toLowerCase())).slice(0, 4)
        : [],
    [q, projects],
  );

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center pt-[14vh]"
          onMouseDown={close}
        >
          {/* Overlay is a sibling, not an ancestor, so the palette's backdrop blur sees the page. */}
          <motion.div
            className="absolute inset-0 bg-black/20"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97 }}
            onMouseDown={(e) => e.stopPropagation()}
            className="glass-strong relative w-[min(640px,92vw)] overflow-hidden rounded-[28px]"
          >
            <Command
              label={t('palette.placeholder')}
              loop
              onKeyDown={(e) => {
                if (e.key === 'Escape') close();
              }}
              filter={(value, search) =>
                value.toLowerCase().includes(search.toLowerCase()) ? 1 : 0
              }
            >
              <div className="flex items-center gap-3 border-b border-hairline px-5">
                <MulAvatar size={22} />
                <Command.Input
                  autoFocus
                  value={q}
                  onValueChange={setQ}
                  placeholder={t('palette.placeholder')}
                  className="h-14 flex-1 bg-transparent text-[17px] outline-none placeholder:text-fg-3"
                />
                <Kbd>Esc</Kbd>
              </div>
              <Command.List className="heu-scroll max-h-[56vh] p-2 [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-fg-3">
                <Command.Empty>
                  <button
                    onClick={run(() => captureTask(q))}
                    className="flex w-full items-center gap-3 rounded-[14px] px-3 py-3 text-left text-fg-2 hover:bg-hover"
                  >
                    <Plus size={16} className="text-accent" />
                    {t('palette.noResults')}
                  </button>
                </Command.Empty>

                {hits.length > 0 && (
                  <Command.Group heading={t('palette.tasks')}>
                    {hits.map((task) => (
                      <Item
                        key={task.id}
                        value={`task ${task.title} ${task.id}`}
                        icon={CheckCircle2}
                        onSelect={run(() => set({ detailTaskId: task.id }))}
                      >
                        <span className={task.status === 'done' ? 'text-fg-3 line-through' : ''}>
                          {task.title}
                        </span>
                      </Item>
                    ))}
                  </Command.Group>
                )}
                {projectHits.length > 0 && (
                  <Command.Group heading={t('nav.projects')}>
                    {projectHits.map((p) => (
                      <Item
                        key={p.id}
                        value={`project ${p.title} ${p.id}`}
                        icon={FolderKanban}
                        onSelect={run(() => set({ tab: 'projects', projectId: p.id }))}
                      >
                        {p.title}
                      </Item>
                    ))}
                  </Command.Group>
                )}

                <Command.Group heading={t('palette.create')}>
                  <Item
                    value={t('palette.newTask')}
                    icon={Plus}
                    shortcut={keyLabel('N')}
                    onSelect={run(() => set({ captureOpen: true }))}
                  >
                    {t('palette.newTask')}
                  </Item>
                  <Item
                    value={t('palette.newProject')}
                    icon={FolderPlus}
                    onSelect={run(async () => {
                      const p = await createProject(q.trim() || t('projects.newProject'));
                      if (p) set({ tab: 'projects', projectId: p.id });
                    })}
                  >
                    {t('palette.newProject')}
                  </Item>
                  <Item
                    value={t('palette.newGoal')}
                    icon={Target}
                    onSelect={run(async () => {
                      await createGoal(q.trim() || t('projects.newGoal'));
                      set({ tab: 'projects' });
                    })}
                  >
                    {t('palette.newGoal')}
                  </Item>
                </Command.Group>

                <Command.Group heading={t('palette.actions')}>
                  <Item value={t('palette.planDay')} icon={Sparkles} onSelect={run(planDay)}>
                    {t('palette.planDay')}
                  </Item>
                  <Item
                    value={t('palette.openMul')}
                    icon={Sparkles}
                    shortcut={keyLabel('J')}
                    onSelect={run(() => set({ mulOpen: true }))}
                  >
                    {t('palette.openMul')}
                  </Item>
                  <Item
                    value={t('palette.startFocus')}
                    icon={Timer}
                    shortcut="F"
                    onSelect={run(() => startFocus({}))}
                  >
                    {t('palette.startFocus')}
                  </Item>
                  <Item
                    value={t('palette.morning')}
                    icon={Sunrise}
                    onSelect={run(() => set({ ritual: 'morning' }))}
                  >
                    {t('palette.morning')}
                  </Item>
                  <Item
                    value={t('palette.evening')}
                    icon={Sunset}
                    onSelect={run(() => set({ ritual: 'evening' }))}
                  >
                    {t('palette.evening')}
                  </Item>
                  <Item
                    value={t('palette.weekly')}
                    icon={CalendarRange}
                    onSelect={run(() => set({ ritual: 'weekly' }))}
                  >
                    {t('palette.weekly')}
                  </Item>
                  <Item
                    value={t('palette.toggleTheme')}
                    icon={Moon}
                    onSelect={run(() =>
                      updateSettings({
                        theme: document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark',
                      }),
                    )}
                  >
                    {t('palette.toggleTheme')}
                  </Item>
                  <Item value={t('palette.undoMul')} icon={Undo2} onSelect={run(undoAllMulToday)}>
                    {t('palette.undoMul')}
                  </Item>
                  <Item
                    value={t('palette.shortcuts')}
                    icon={Keyboard}
                    shortcut="?"
                    onSelect={run(() => set({ shortcutsOpen: true }))}
                  >
                    {t('palette.shortcuts')}
                  </Item>
                </Command.Group>

                <Command.Group heading={t('palette.go')}>
                  {[...TABS, 'activity' as Tab].map((id, i) => (
                    <Item
                      key={id}
                      value={`go ${t(`nav.${id}`)}`}
                      icon={TAB_ICONS[id]}
                      shortcut={i < 8 ? `${i + 1}` : undefined}
                      onSelect={run(() => set({ tab: id }))}
                    >
                      {t(`nav.${id}`)}
                    </Item>
                  ))}
                </Command.Group>
                <span className="sr-only">{settings.language}</span>
                {/* Last, so typing a tab or action name and pressing Enter runs it instead of creating a task. */}
                {q.trim() && (
                  <Command.Group heading={t('palette.create')}>
                    <Item value={`add ${q}`} icon={Plus} onSelect={run(() => captureTask(q))}>
                      {t('palette.newTask')}: <b className="font-semibold">{q}</b>
                    </Item>
                  </Command.Group>
                )}
              </Command.List>
            </Command>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

function Item({
  value,
  icon: Icon,
  shortcut,
  onSelect,
  children,
}: {
  value: string;
  icon: typeof Sun;
  shortcut?: string;
  onSelect: () => void;
  children: React.ReactNode;
}) {
  return (
    <Command.Item
      value={value}
      onSelect={onSelect}
      className="flex h-11 cursor-default items-center gap-3 rounded-[14px] px-3 text-[15px] data-[selected=true]:bg-accent-soft data-[selected=true]:text-fg"
    >
      <Icon size={16} className="shrink-0 text-fg-3" />
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {shortcut && <Kbd>{shortcut}</Kbd>}
    </Command.Item>
  );
}
