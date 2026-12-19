import { create } from 'zustand';
import {
  defaultSettings,
  type CalendarAccount,
  type CalendarEvent,
  type EntityType,
  type FocusSession,
  type Goal,
  type Habit,
  type JournalEntry,
  type MulAction,
  type Project,
  type Settings,
  type Tag,
  type Task,
} from '@heuleum/core';
import { getServices } from './services';
import { bus } from '../platform';

export type Tab =
  | 'dashboard'
  | 'today'
  | 'week'
  | 'projects'
  | 'calendar'
  | 'journal'
  | 'focus'
  | 'settings'
  | 'activity';
export const TABS: Tab[] = [
  'dashboard',
  'today',
  'week',
  'projects',
  'calendar',
  'journal',
  'focus',
  'settings',
];

export type Ritual = 'morning' | 'evening' | 'weekly' | null;

export interface FocusState {
  sessionId: string;
  taskId: string | null;
  phase: 'work' | 'break';
  plannedMinutes: number;
  breakMinutes: number;
  /** epoch ms when the current phase ends (null while paused) */
  endsAt: number | null;
  /** remaining ms while paused */
  remaining: number | null;
  blockSites: boolean;
  fullscreen: boolean;
}

interface Data {
  tasks: Task[];
  projects: Project[];
  goals: Goal[];
  tags: Tag[];
  habits: Habit[];
  journal: JournalEntry[];
  events: CalendarEvent[];
  calendarAccounts: CalendarAccount[];
  focusSessions: FocusSession[];
  mulActions: MulAction[];
  settings: Settings;
  loaded: boolean;
}

interface Ui {
  tab: Tab;
  selected: string[];
  cursor: string | null;
  detailTaskId: string | null;
  projectId: string | null;
  paletteOpen: boolean;
  captureOpen: boolean;
  captureDraft: string;
  mulOpen: boolean;
  /** A request queued for Mul's chat (e.g. from "Plan my week"). */
  mulPrompt: string | null;
  shortcutsOpen: boolean;
  ritual: Ritual;
  focus: FocusState | null;
  customizing: boolean;
  sidebarCollapsed: boolean;
  modelProgress: number | null;
  modelReady: boolean;
  syncStatus: 'off' | 'idle' | 'syncing' | 'offline' | 'error';
}

interface Actions {
  set: (patch: Partial<Ui>) => void;
  reload: (type: EntityType) => Promise<void>;
  loadAll: () => Promise<void>;
  setTab: (tab: Tab) => void;
  openTask: (id: string | null) => void;
  select: (id: string, mode?: 'single' | 'toggle' | 'range', visible?: string[]) => void;
}

export type AppState = Data & Ui & Actions;

const key: Partial<Record<EntityType, keyof Data>> = {
  task: 'tasks',
  project: 'projects',
  goal: 'goals',
  tag: 'tags',
  habit: 'habits',
  journal: 'journal',
  calendarEvent: 'events',
  calendarAccount: 'calendarAccounts',
  focusSession: 'focusSessions',
  mulAction: 'mulActions',
};

export const useApp = create<AppState>((set, get) => ({
  tasks: [],
  projects: [],
  goals: [],
  tags: [],
  habits: [],
  journal: [],
  events: [],
  calendarAccounts: [],
  focusSessions: [],
  mulActions: [],
  settings: defaultSettings(),
  loaded: false,

  tab: 'dashboard',
  selected: [],
  cursor: null,
  detailTaskId: null,
  projectId: null,
  paletteOpen: false,
  captureOpen: false,
  captureDraft: localStorage.getItem('heuleum.captureDraft') ?? '',
  mulOpen: false,
  mulPrompt: null,
  shortcutsOpen: false,
  ritual: null,
  focus: JSON.parse(localStorage.getItem('heuleum.focus') ?? 'null') as FocusState | null,
  customizing: false,
  sidebarCollapsed: localStorage.getItem('heuleum.sidebar') === 'collapsed',
  modelProgress: null,
  modelReady: false,
  syncStatus: 'off',

  set: (patch) => {
    set(patch);
    if ('captureDraft' in patch)
      localStorage.setItem('heuleum.captureDraft', patch.captureDraft ?? '');
    if ('focus' in patch)
      localStorage.setItem('heuleum.focus', JSON.stringify(patch.focus ?? null));
    if ('sidebarCollapsed' in patch)
      localStorage.setItem('heuleum.sidebar', patch.sidebarCollapsed ? 'collapsed' : 'open');
  },

  reload: async (type) => {
    const { repo } = getServices();
    if (type === 'settings') {
      const s = await getServices().settings();
      set({ settings: s });
      localStorage.setItem('heuleum.boot', JSON.stringify({ theme: s.theme, accent: s.accent }));
      return;
    }
    const k = key[type];
    if (!k) return;
    set({ [k]: await repo.list(type) } as Partial<Data>);
  },

  loadAll: async () => {
    await Promise.all(
      (
        [
          'task',
          'project',
          'goal',
          'tag',
          'habit',
          'journal',
          'calendarEvent',
          'calendarAccount',
          'focusSession',
          'mulAction',
          'settings',
        ] as EntityType[]
      ).map((t) => get().reload(t)),
    );
    set({ loaded: true });
  },

  setTab: (tab) => set({ tab, selected: [], cursor: null }),
  openTask: (id) => set({ detailTaskId: id }),
  select: (id, mode = 'single', visible = []) => {
    const cur = get().selected;
    if (mode === 'toggle')
      set({ selected: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id], cursor: id });
    else if (mode === 'range' && get().cursor && visible.length) {
      const a = visible.indexOf(get().cursor!);
      const b = visible.indexOf(id);
      if (a >= 0 && b >= 0) set({ selected: visible.slice(Math.min(a, b), Math.max(a, b) + 1) });
    } else set({ selected: [id], cursor: id });
  },
}));

/** Wire repo + cross-window events to the store. Call once after services init. */
export function bindStore() {
  const { repo } = getServices();
  const pending = new Set<EntityType>();
  let scheduled = false;
  const queue = (type: EntityType) => {
    pending.add(type);
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      const types = [...pending];
      pending.clear();
      types.forEach((t) => void useApp.getState().reload(t));
    });
  };
  repo.subscribe((c) => queue(c.type));
  bus.on('changed', (p) => queue((p as { type: EntityType }).type));
  bus.on('focus', (p) => useApp.setState({ focus: p as FocusState | null }));
}

export const settingsOf = () => useApp.getState().settings;
