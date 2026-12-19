/** Global keyboard layer: tabs, palette, capture, Mul, and task shortcuts on the selection. */
import { useEffect } from 'react';
import { useTranslation } from '@heuleum/i18n';
import { GlassDialog, Kbd } from '@heuleum/ui';
import { TABS, useApp } from '../state/store';
import { deleteTasks, splitWithMul, toggleComplete, updateTask } from '../state/actions';
import { startFocus } from '../lib/focus';
import { modKey } from '../platform';

function isTyping(e: KeyboardEvent) {
  const el = e.target as HTMLElement | null;
  return (
    !!el &&
    (el.tagName === 'INPUT' ||
      el.tagName === 'TEXTAREA' ||
      el.isContentEditable ||
      el.getAttribute('role') === 'combobox')
  );
}

function visibleTaskIds(): string[] {
  return [...document.querySelectorAll<HTMLElement>('main [data-task-id]')].map(
    (el) => el.dataset.taskId!,
  );
}

export function useGlobalKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useApp.getState();
      if (!s.settings.onboarded) return;
      const mod = e.metaKey || e.ctrlKey;

      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        s.set({ paletteOpen: !s.paletteOpen });
        return;
      }
      if (mod && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        s.set({ mulOpen: !s.mulOpen });
        return;
      }
      if (mod && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        s.set({ captureOpen: true });
        return;
      }
      if (mod && /^[1-8]$/.test(e.key)) {
        e.preventDefault();
        s.setTab(TABS[Number(e.key) - 1]!);
        return;
      }
      if (isTyping(e) || s.paletteOpen || s.captureOpen) return;
      if (e.key === '?' || (e.shiftKey && e.key === '/')) {
        e.preventDefault();
        s.set({ shortcutsOpen: true });
        return;
      }
      if (e.key === 'Escape') {
        // A dialog/drawer closes itself on Escape; don't also drop the selection behind it.
        if ((e.target as HTMLElement | null)?.closest?.('[role="dialog"]')) return;
        if (s.focus?.fullscreen) s.set({ focus: { ...s.focus, fullscreen: false } });
        else if (s.detailTaskId) s.set({ detailTaskId: null });
        else if (s.selected.length) s.set({ selected: [] });
        return;
      }
      if (!mod && !e.altKey && /^[1-8]$/.test(e.key)) {
        e.preventDefault();
        s.setTab(TABS[Number(e.key) - 1]!);
        return;
      }
      if (e.key.toLowerCase() === 'n' && !mod) {
        e.preventDefault();
        s.set({ captureOpen: true });
        return;
      }

      // Selection movement
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'j' || e.key === 'k') {
        const ids = visibleTaskIds();
        if (!ids.length) return;
        e.preventDefault();
        const cur = s.cursor ? ids.indexOf(s.cursor) : -1;
        const next =
          e.key === 'ArrowDown' || e.key === 'j'
            ? Math.min(ids.length - 1, cur + 1)
            : Math.max(0, cur - 1);
        const id = ids[next]!;
        s.select(id, e.shiftKey ? 'range' : 'single', ids);
        document.querySelector(`main [data-task-id="${id}"]`)?.scrollIntoView({ block: 'nearest' });
        return;
      }

      const sel = s.selected.length ? s.selected : s.detailTaskId ? [s.detailTaskId] : [];
      if (!sel.length) {
        if (e.key.toLowerCase() === 'f') void startFocus({});
        return;
      }
      const first = sel[0]!;
      switch (e.key) {
        case ' ':
          e.preventDefault();
          sel.forEach((id) => void toggleComplete(id));
          break;
        case 'Enter':
        case 'e':
        case 'E':
          e.preventDefault();
          s.openTask(first);
          setTimeout(() => document.getElementById('task-title-input')?.focus(), 50);
          break;
        case 'd':
        case 'D':
          e.preventDefault();
          s.openTask(first);
          setTimeout(() => document.getElementById('task-due-input')?.focus(), 50);
          break;
        case 'p':
        case 'P': {
          e.preventDefault();
          const t = s.tasks.find((x) => x.id === first);
          const next = (((t?.priority ?? 4) % 4) + 1) as 1 | 2 | 3 | 4;
          sel.forEach((id) => void updateTask(id, { priority: next }));
          break;
        }
        case '1':
        case '2':
        case '3':
        case '4':
          sel.forEach((id) => void updateTask(id, { priority: Number(e.key) as 1 | 2 | 3 | 4 }));
          break;
        case 't':
        case 'T':
          e.preventDefault();
          s.openTask(first);
          setTimeout(() => document.getElementById('task-tags-input')?.focus(), 50);
          break;
        case 'm':
        case 'M':
          e.preventDefault();
          s.openTask(first);
          setTimeout(() => document.getElementById('task-project-input')?.focus(), 50);
          break;
        case 'f':
        case 'F':
          e.preventDefault();
          void startFocus({ taskId: first });
          break;
        case 's':
        case 'S':
          e.preventDefault();
          void splitWithMul(first);
          break;
        case 'Backspace':
        case 'Delete':
          e.preventDefault();
          void deleteTasks(sel);
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

export function ShortcutsOverlay() {
  const { t } = useTranslation();
  const open = useApp((s) => s.shortcutsOpen);
  const set = useApp((s) => s.set);
  const rows: [string, string][] = [
    [`${modKey} K`, t('shortcuts.palette')],
    [`${modKey} N · N`, t('shortcuts.newTask')],
    [`${modKey} J`, t('shortcuts.mul')],
    [`1–8 · ${modKey} 1–8`, t('shortcuts.tabs')],
    ['↑ ↓ · J K', t('shortcuts.navigate')],
    [`Shift / ${modKey} + click`, t('shortcuts.select')],
    ['Space', t('shortcuts.complete')],
    ['G', t('shortcuts.drag')],
    ['E · Enter', t('shortcuts.edit')],
    ['D', t('shortcuts.date')],
    ['P · 1–4', t('shortcuts.priority')],
    ['T', t('shortcuts.tag')],
    ['M', t('shortcuts.move')],
    ['F', t('shortcuts.focus')],
    ['S', t('shortcuts.split')],
    ['?', t('shortcuts.help')],
  ];
  return (
    <GlassDialog
      open={open}
      onOpenChange={(o) => set({ shortcutsOpen: o })}
      title={t('shortcuts.title')}
    >
      <div className="mt-4 grid grid-cols-1 gap-x-8 gap-y-2 sm:grid-cols-2">
        {rows.map(([k, label]) => (
          <div key={label} className="flex items-center justify-between gap-3 text-[14px]">
            <span className="text-fg-2">{label}</span>
            <span className="flex gap-1">
              {k.split(' ').filter((x) => x !== '·' && x !== '+').length > 0 && <Kbd>{k}</Kbd>}
            </span>
          </div>
        ))}
      </div>
    </GlassDialog>
  );
}
