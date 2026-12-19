import { uuidv7 } from 'uuidv7';

/** Fields every synced entity carries. Times are ISO-8601 strings in UTC. */
export interface BaseEntity {
  id: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  /** Monotonic per-record version, bumped on every local write. */
  version: number;
}

export type Priority = 1 | 2 | 3 | 4;
export type TaskStatus = 'todo' | 'doing' | 'done';
export type TaskSource = 'manual' | 'ai' | 'import' | 'calendar';

export interface Goal extends BaseEntity {
  title: string;
  description: string;
  color: string;
  targetDate: string | null;
  status: 'active' | 'achieved' | 'archived';
}

export interface Project extends BaseEntity {
  goalId: string | null;
  title: string;
  color: string;
  icon: string;
  status: 'active' | 'archived';
  order: number;
}

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface Task extends BaseEntity {
  projectId: string | null;
  title: string;
  notes: string;
  priority: Priority;
  dueAt: string | null;
  scheduledStart: string | null;
  scheduledEnd: string | null;
  estimateMinutes: number | null;
  tags: string[];
  status: TaskStatus;
  completedAt: string | null;
  recurrenceRule: string | null;
  parentTaskId: string | null;
  checklist: ChecklistItem[];
  source: TaskSource;
  order: number;
  /** Set when the scheduled block was placed by Mul (not by the user). */
  scheduledByMul?: boolean;
}

export interface Tag extends BaseEntity {
  name: string;
  color: string;
}

export interface Habit extends BaseEntity {
  title: string;
  icon: string;
  /** 0 = Sunday … 6 = Saturday */
  daysOfWeek: number[];
  /** yyyy-MM-dd local dates the habit was checked. */
  log: string[];
}

export interface JournalEntry extends BaseEntity {
  /** yyyy-MM-dd, one entry per day. */
  date: string;
  body: string;
  mood: string | null;
}

export interface CalendarAccount extends BaseEntity {
  provider: 'google' | 'apple';
  label: string;
  /** Opaque, never synced: tokens live in the OS keychain / encrypted local store. */
  credentialRef: string;
  writeCalendarId: string | null;
}

export interface CalendarEvent extends BaseEntity {
  accountId: string;
  provider: 'google' | 'apple' | 'heuleum';
  externalId: string;
  calendarId: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  readOnly: boolean;
  /** True when Heuleum (Mul or the user via time-blocking) created this event. */
  createdByHeuleum: boolean;
}

export interface FocusSession extends BaseEntity {
  taskId: string | null;
  start: string;
  end: string | null;
  plannedMinutes: number;
  sound: string | null;
  blockedSitesUsed: boolean;
}

export type MulActionType =
  | 'createTask'
  | 'updateTask'
  | 'moveTask'
  | 'scheduleBlock'
  | 'unscheduleBlock'
  | 'splitTask'
  | 'archiveTask'
  | 'rollover';

export interface MulAction extends BaseEntity {
  timestamp: string;
  type: MulActionType;
  description: string;
  entityType: EntityType;
  entityId: string;
  /** Full entity snapshot before the change (null when Mul created it). */
  before: unknown;
  after: unknown;
  undone: boolean;
  /** Groups the actions of one autopilot run, e.g. "plan day". */
  batchId: string;
}

export type ThemeMode = 'light' | 'dark' | 'system' | 'custom';
export type MotionLevel = 'subtle' | 'rich';
export type AutopilotLevel = 'full' | 'suggest' | 'off';
export type MulModelSize = 'light' | 'default' | 'smart';
export type Language = 'en' | 'ru' | 'ko';

export interface Settings extends BaseEntity {
  language: Language | 'auto';
  theme: ThemeMode;
  accent: string;
  background: string | null;
  glassIntensity: number;
  motion: MotionLevel;
  flowBackground: boolean;
  sounds: boolean;
  reduceTransparency: boolean;
  captureHotkey: string;
  timeBlocking: boolean;
  workdayStart: string;
  workdayEnd: string;
  bufferMinutes: number;
  defaultEstimateMinutes: number;
  /** Hours of the day in which the user has most energy (local, 0–23). */
  energyWindows: { start: string; end: string }[];
  autopilot: AutopilotLevel;
  mulModel: MulModelSize;
  morningRitualTime: string;
  eveningRitualTime: string;
  weeklyReviewDay: number;
  quietHoursStart: string;
  quietHoursEnd: string;
  nudges: boolean;
  launchAtStartup: boolean;
  islandEnabled: boolean;
  blockedSites: string[];
  blockedApps: string[];
  dashboardLayout: DashboardWidgetConfig[];
  onboarded: boolean;
}

export interface DashboardWidgetConfig {
  id: DashboardWidgetId;
  visible: boolean;
  size: 'sm' | 'md' | 'lg';
}

export type DashboardWidgetId =
  | 'greeting'
  | 'today'
  | 'timeline'
  | 'next'
  | 'habits'
  | 'week'
  | 'projects'
  | 'journal'
  | 'capture';

export interface EntityMap {
  goal: Goal;
  project: Project;
  task: Task;
  tag: Tag;
  habit: Habit;
  journal: JournalEntry;
  calendarAccount: CalendarAccount;
  calendarEvent: CalendarEvent;
  focusSession: FocusSession;
  mulAction: MulAction;
  settings: Settings;
}

export type EntityType = keyof EntityMap;

export const ENTITY_TYPES: EntityType[] = [
  'goal',
  'project',
  'task',
  'tag',
  'habit',
  'journal',
  'calendarAccount',
  'calendarEvent',
  'focusSession',
  'mulAction',
  'settings',
];

/** Entity types that never leave the device (credentials refs etc.). */
export const LOCAL_ONLY_TYPES: EntityType[] = ['calendarAccount'];

export const newId = (): string => uuidv7();

export function baseFields(now: Date = new Date()): BaseEntity {
  const iso = now.toISOString();
  return { id: newId(), createdAt: iso, updatedAt: iso, deletedAt: null, version: 1 };
}

export function makeTask(partial: Partial<Task> & { title: string }, now = new Date()): Task {
  return {
    ...baseFields(now),
    projectId: null,
    notes: '',
    priority: 4,
    dueAt: null,
    scheduledStart: null,
    scheduledEnd: null,
    estimateMinutes: null,
    tags: [],
    status: 'todo',
    completedAt: null,
    recurrenceRule: null,
    parentTaskId: null,
    checklist: [],
    source: 'manual',
    order: now.getTime(),
    ...partial,
  };
}

export function makeProject(
  partial: Partial<Project> & { title: string },
  now = new Date(),
): Project {
  return {
    ...baseFields(now),
    goalId: null,
    color: '#FF0257',
    icon: 'circle',
    status: 'active',
    order: now.getTime(),
    ...partial,
  };
}

export function makeGoal(partial: Partial<Goal> & { title: string }, now = new Date()): Goal {
  return {
    ...baseFields(now),
    description: '',
    color: '#3ED6A8',
    targetDate: null,
    status: 'active',
    ...partial,
  };
}

export function makeHabit(partial: Partial<Habit> & { title: string }, now = new Date()): Habit {
  return {
    ...baseFields(now),
    icon: 'drop',
    daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    log: [],
    ...partial,
  };
}

export const DEFAULT_DASHBOARD: DashboardWidgetConfig[] = [
  { id: 'greeting', visible: true, size: 'lg' },
  { id: 'capture', visible: true, size: 'lg' },
  { id: 'today', visible: true, size: 'md' },
  { id: 'timeline', visible: true, size: 'md' },
  { id: 'next', visible: true, size: 'sm' },
  { id: 'habits', visible: true, size: 'sm' },
  { id: 'week', visible: true, size: 'md' },
  { id: 'projects', visible: true, size: 'sm' },
  { id: 'journal', visible: true, size: 'sm' },
];

export const SETTINGS_ID = '00000000-0000-7000-8000-000000000001';

export function defaultSettings(now = new Date()): Settings {
  return {
    ...baseFields(now),
    id: SETTINGS_ID,
    language: 'auto',
    theme: 'system',
    accent: '#FF0257',
    background: null,
    glassIntensity: 1,
    motion: 'subtle',
    flowBackground: true,
    sounds: true,
    reduceTransparency: false,
    captureHotkey: 'Alt+Space',
    timeBlocking: false,
    workdayStart: '09:00',
    workdayEnd: '18:00',
    bufferMinutes: 10,
    defaultEstimateMinutes: 30,
    energyWindows: [{ start: '09:00', end: '12:00' }],
    autopilot: 'full',
    mulModel: 'default',
    morningRitualTime: '08:30',
    eveningRitualTime: '21:00',
    weeklyReviewDay: 0,
    quietHoursStart: '22:00',
    quietHoursEnd: '08:00',
    nudges: true,
    launchAtStartup: true,
    islandEnabled: true,
    blockedSites: [
      'youtube.com',
      'twitter.com',
      'x.com',
      'instagram.com',
      'reddit.com',
      'tiktok.com',
    ],
    blockedApps: [],
    dashboardLayout: DEFAULT_DASHBOARD,
    onboarded: false,
  };
}
