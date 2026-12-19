import { motion } from 'motion/react';
import { useTranslation } from '@heuleum/i18n';
import { Dot, IconButton, Kbd, LogoMark, MulAvatar, Tip, cx, useMotionPrefs } from '@heuleum/ui';
import {
  Activity,
  CalendarDays,
  CalendarRange,
  FolderKanban,
  LayoutGrid,
  NotebookPen,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings as SettingsIcon,
  Sun,
  Timer,
} from 'lucide-react';
import { TABS, useApp, type Tab } from '../state/store';
import { keyLabel } from '../platform';

const ICONS: Record<Tab, typeof Sun> = {
  dashboard: LayoutGrid,
  today: Sun,
  week: CalendarRange,
  projects: FolderKanban,
  calendar: CalendarDays,
  journal: NotebookPen,
  focus: Timer,
  settings: SettingsIcon,
  activity: Activity,
};

export function Sidebar() {
  const { t } = useTranslation();
  const tab = useApp((s) => s.tab);
  const setTab = useApp((s) => s.setTab);
  const collapsed = useApp((s) => s.sidebarCollapsed);
  const set = useApp((s) => s.set);
  const focus = useApp((s) => s.focus);
  const syncStatus = useApp((s) => s.syncStatus);
  const overdue = useApp(
    (s) =>
      s.tasks.filter(
        (x) =>
          !x.deletedAt &&
          x.status !== 'done' &&
          x.dueAt &&
          new Date(x.dueAt) < new Date(new Date().setHours(0, 0, 0, 0)),
      ).length,
  );
  const { fast } = useMotionPrefs();

  const item = (id: Tab, index?: number) => {
    const Icon = ICONS[id];
    const active = tab === id;
    const label = t(`nav.${id}`);
    const btn = (
      <button
        key={id}
        onClick={() => setTab(id)}
        aria-current={active ? 'page' : undefined}
        aria-label={label}
        className={cx(
          'relative flex h-10 items-center gap-3 rounded-pill text-[14px] font-medium transition-colors',
          collapsed ? 'w-10 justify-center' : 'w-full px-3',
          active ? 'text-fg' : 'text-fg-2 hover:bg-hover hover:text-fg',
        )}
      >
        {active && (
          <motion.span
            layoutId="nav-active"
            transition={fast}
            className="absolute inset-0 rounded-pill bg-accent-soft"
          />
        )}
        <Icon size={18} className={cx('relative shrink-0', active && 'text-accent')} />
        {!collapsed && <span className="relative flex-1 truncate text-left">{label}</span>}
        {!collapsed && index !== undefined && (
          <span className="relative hidden text-[11px] text-fg-3 lg:inline">{index + 1}</span>
        )}
        {id === 'today' && overdue > 0 && (
          <Dot size={7} className={cx('relative', collapsed && 'absolute right-1.5 top-1.5')} />
        )}
        {id === 'focus' && focus && (
          <Dot
            size={7}
            pulse
            color="var(--heu-jade)"
            className={cx('relative', collapsed && 'absolute right-1.5 top-1.5')}
          />
        )}
      </button>
    );
    return collapsed ? (
      <Tip key={id} label={label}>
        {btn}
      </Tip>
    ) : (
      btn
    );
  };

  return (
    <motion.nav
      aria-label="Main"
      animate={{ width: collapsed ? 64 : 232 }}
      transition={fast}
      className="glass relative z-10 m-3 mr-0 flex shrink-0 flex-col gap-1 overflow-hidden p-3"
      data-tauri-drag-region
    >
      <div
        className={cx('mb-3 flex items-center gap-2', collapsed ? 'justify-center' : 'px-2')}
        data-tauri-drag-region
      >
        <LogoMark size={20} />
        {!collapsed && <span className="text-[17px] font-semibold tracking-tight">Heuleum</span>}
      </div>
      <button
        onClick={() => set({ paletteOpen: true })}
        className={cx(
          'mb-2 flex h-9 items-center gap-2 rounded-pill bg-hover text-[13px] text-fg-3 hover:text-fg-2',
          collapsed ? 'w-10 justify-center' : 'px-3',
        )}
        aria-label={t('palette.placeholder')}
      >
        <Search size={15} />
        {!collapsed && (
          <>
            <span className="flex-1 text-left">{t('common.search')}</span>
            <Kbd>{keyLabel('K')}</Kbd>
          </>
        )}
      </button>
      {TABS.slice(0, 7).map((id, i) => item(id, i))}
      <div className="flex-1" />
      <button
        onClick={() => set({ mulOpen: true })}
        className={cx(
          'flex h-10 items-center gap-3 rounded-pill text-[14px] font-medium text-fg-2 hover:bg-hover hover:text-fg',
          collapsed ? 'w-10 justify-center' : 'px-2.5',
        )}
        aria-label={t('mul.chat')}
      >
        <MulAvatar size={22} />
        {!collapsed && (
          <>
            <span className="flex-1 text-left">{t('mul.chat')}</span>
            <Kbd>{keyLabel('J')}</Kbd>
          </>
        )}
      </button>
      {item('activity')}
      {item('settings', 7)}
      <div
        className={cx(
          'mt-1 flex items-center',
          collapsed ? 'flex-col gap-2' : 'justify-between px-1',
        )}
      >
        <span
          className="flex items-center gap-1.5 text-[11px] text-fg-3"
          title={t(`settings.syncStatus.${syncStatus}`)}
        >
          <Dot
            size={6}
            color={
              syncStatus === 'idle'
                ? 'var(--heu-jade)'
                : syncStatus === 'error'
                  ? '#ff4d4d'
                  : 'var(--heu-fg-3)'
            }
            pulse={syncStatus === 'syncing'}
          />
          {!collapsed && t(`settings.syncStatus.${syncStatus}`)}
        </span>
        <IconButton
          size="sm"
          label={collapsed ? t('nav.expand') : t('nav.collapse')}
          onClick={() => set({ sidebarCollapsed: !collapsed })}
        >
          {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
        </IconButton>
      </div>
    </motion.nav>
  );
}
