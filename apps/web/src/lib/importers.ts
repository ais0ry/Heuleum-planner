/**
 * One-time imports with a preview step. Everything runs on-device:
 *  - Google Tasks via the user's own Google token (same account as Calendar).
 *  - Apple Reminders: on macOS a Rust bridge (EventKit); everywhere else an exported .ics.
 *  - .ics VTODO and .csv files.
 * Imported tasks get deterministic ids, so importing twice doesn't duplicate.
 */
import { makeProject, makeTask, type Task } from '@heuleum/core';
import { getServices } from '../state/services';
import { useApp } from '../state/store';
import { isTauri, os } from '../platform';
import { googleApi, stableId } from './calendar';
import { icsPriority, parseIcs } from './ics';

export interface ImportItem {
  sourceId: string;
  title: string;
  notes: string;
  dueAt: string | null;
  completed: boolean;
  priority: 1 | 2 | 3 | 4;
  tags: string[];
  recurrenceRule: string | null;
}

export interface ImportPreview {
  source: 'google-tasks' | 'reminders' | 'ics' | 'csv';
  lists: { name: string; items: ImportItem[] }[];
}

export const previewCount = (p: ImportPreview) => p.lists.reduce((n, l) => n + l.items.length, 0);

// ---------- Google Tasks ----------
interface GTask {
  id: string;
  title?: string;
  notes?: string;
  due?: string;
  status?: 'needsAction' | 'completed';
  deleted?: boolean;
}

export async function previewGoogleTasks(): Promise<ImportPreview> {
  const account = useApp.getState().calendarAccounts.find((a) => a.provider === 'google');
  if (!account) throw new Error('GOOGLE_NOT_CONNECTED');
  const lists = await googleApi<{ items?: { id: string; title: string }[] }>(
    account,
    '/tasks/v1/users/@me/lists?maxResults=100',
  );
  const out: ImportPreview = { source: 'google-tasks', lists: [] };
  for (const list of lists.items ?? []) {
    const items: ImportItem[] = [];
    let pageToken = '';
    do {
      const q = new URLSearchParams({
        maxResults: '100',
        showCompleted: 'false',
        showHidden: 'false',
        ...(pageToken ? { pageToken } : {}),
      });
      const res = await googleApi<{ items?: GTask[]; nextPageToken?: string }>(
        account,
        `/tasks/v1/lists/${encodeURIComponent(list.id)}/tasks?${q}`,
      );
      for (const t of res.items ?? []) {
        if (t.deleted || !t.title?.trim()) continue;
        items.push({
          sourceId: `gtasks:${t.id}`,
          title: t.title.trim(),
          notes: t.notes ?? '',
          // Google Tasks stores due dates as midnight UTC with no time; keep it as a local date.
          dueAt: t.due ? localDate(t.due.slice(0, 10)) : null,
          completed: t.status === 'completed',
          priority: 4,
          tags: [],
          recurrenceRule: null,
        });
      }
      pageToken = res.nextPageToken ?? '';
    } while (pageToken);
    out.lists.push({ name: list.title, items });
  }
  return out;
}

// ---------- Apple Reminders ----------
export const remindersBridgeAvailable = () => isTauri && os === 'macos';

interface BridgeReminder {
  id: string;
  title: string;
  notes: string | null;
  due: string | null;
  completed: boolean;
  priority: number;
  list: string;
}

export async function previewReminders(): Promise<ImportPreview> {
  if (!remindersBridgeAvailable()) throw new Error('REMINDERS_NEEDS_MAC');
  const { invoke } = await import('@tauri-apps/api/core');
  const rows = await invoke<BridgeReminder[]>('reminders_list');
  const byList = new Map<string, ImportItem[]>();
  for (const r of rows) {
    if (r.completed) continue;
    const list = byList.get(r.list) ?? [];
    list.push({
      sourceId: `reminders:${r.id}`,
      title: r.title,
      notes: r.notes ?? '',
      dueAt: r.due,
      completed: false,
      priority: icsPriority(r.priority),
      tags: [],
      recurrenceRule: null,
    });
    byList.set(r.list, list);
  }
  return { source: 'reminders', lists: [...byList].map(([name, items]) => ({ name, items })) };
}

// ---------- Files ----------
export async function previewFile(file: File): Promise<ImportPreview> {
  const text = await file.text();
  if (file.name.toLowerCase().endsWith('.csv')) return previewCsv(text, file.name);
  return previewIcs(text, file.name);
}

export function previewIcs(text: string, fileName = 'Import'): ImportPreview {
  const calName = /X-WR-CALNAME:(.+)/i.exec(text)?.[1]?.trim();
  const byList = new Map<string, ImportItem[]>();
  for (const c of parseIcs(text)) {
    if (c.type !== 'VTODO' || c.completed || !c.summary.trim()) continue;
    const name = c.list ?? calName ?? fileName.replace(/\.[^.]+$/, '');
    const list = byList.get(name) ?? [];
    list.push({
      sourceId: `ics:${c.uid}`,
      title: c.summary.trim(),
      notes: c.description,
      dueAt: (c.due ?? c.start)?.toISOString() ?? null,
      completed: false,
      priority: icsPriority(c.priority),
      tags: c.categories.map((x) => x.toLowerCase().replace(/\s+/g, '-')),
      recurrenceRule: c.rrule ? `RRULE:${c.rrule}` : null,
    });
    byList.set(name, list);
  }
  return { source: 'ics', lists: [...byList].map(([name, items]) => ({ name, items })) };
}

/** RFC 4180-ish CSV. Recognises title/name/task, notes/description, due/date, list/project, priority, tags columns. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',' || ch === ';' || ch === '\t') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

export function previewCsv(text: string, fileName = 'Import'): ImportPreview {
  const [header, ...body] = parseCsv(text.replace(/^\uFEFF/, ''));
  if (!header) return { source: 'csv', lists: [] };
  const cols = header.map((h) => h.trim().toLowerCase());
  const find = (...names: string[]) => cols.findIndex((c) => names.includes(c));
  const iTitle = Math.max(
    0,
    find('title', 'name', 'task', 'content', 'название', 'задача', '제목', '할 일'),
  );
  const iNotes = find('notes', 'description', 'note', 'заметки', '메모');
  const iDue = find('due', 'due date', 'date', 'deadline', 'срок', '마감');
  const iList = find('list', 'project', 'список', 'проект', '목록', '프로젝트');
  const iPrio = find('priority', 'приоритет', '우선순위');
  const iTags = find('tags', 'labels', 'теги', '태그');
  const byList = new Map<string, ImportItem[]>();
  const fallbackList = fileName.replace(/\.[^.]+$/, '');
  body.forEach((r, n) => {
    const title = r[iTitle]?.trim();
    if (!title) return;
    const name = (iList >= 0 && r[iList]?.trim()) || fallbackList;
    const due = iDue >= 0 ? r[iDue]?.trim() : '';
    const parsed = due ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(due) ? localDate(due) : due) : null;
    const prio = iPrio >= 0 ? Number(r[iPrio]) : NaN;
    const list = byList.get(name) ?? [];
    list.push({
      sourceId: `csv:${fileName}:${n}:${title}`,
      title,
      notes: iNotes >= 0 ? (r[iNotes] ?? '') : '',
      dueAt: parsed && !isNaN(parsed.getTime()) ? parsed.toISOString() : null,
      completed: false,
      priority: prio >= 1 && prio <= 4 ? (prio as 1 | 2 | 3 | 4) : 4,
      tags:
        iTags >= 0
          ? (r[iTags] ?? '')
              .split(/[\s,]+/)
              .filter(Boolean)
              .map((x) => x.replace(/^#/, ''))
          : [],
      recurrenceRule: null,
    });
    byList.set(name, list);
  });
  return { source: 'csv', lists: [...byList].map(([name, items]) => ({ name, items })) };
}

function localDate(ymd: string) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y!, m! - 1, d!, 9).toISOString();
}

/** Writes the selected lists. Each list becomes a project (reused by name). Returns the number of tasks written. */
export async function commitImport(preview: ImportPreview, listNames?: string[]): Promise<number> {
  const { repo } = getServices();
  const state = useApp.getState();
  const projects = [...state.projects];
  const tasks: Task[] = [];
  let order = Date.now();
  for (const list of preview.lists) {
    if (listNames && !listNames.includes(list.name)) continue;
    let project = projects.find((p) => p.title.toLowerCase() === list.name.toLowerCase());
    if (!project && list.items.length) {
      project = makeProject({ title: list.name, color: '#3ED6A8' });
      projects.push(project);
      await repo.put('project', project);
    }
    for (const item of list.items) {
      tasks.push(
        makeTask({
          id: await stableId('import', preview.source, item.sourceId),
          title: item.title,
          notes: item.notes,
          dueAt: item.dueAt,
          priority: item.priority,
          tags: item.tags,
          recurrenceRule: item.recurrenceRule,
          projectId: project?.id ?? null,
          status: item.completed ? 'done' : 'todo',
          source: 'import',
          order: order++,
        }),
      );
    }
  }
  // Don't clobber tasks the user already imported and then edited.
  const existing = new Set(state.tasks.map((t) => t.id));
  const fresh = tasks.filter((t) => !existing.has(t.id));
  if (fresh.length) await repo.putMany('task', fresh);
  return fresh.length;
}
