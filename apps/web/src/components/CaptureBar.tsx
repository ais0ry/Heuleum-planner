import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { parseCapture, type Chip as ParsedChip } from '@heuleum/core';
import { useTranslation } from '@heuleum/i18n';
import { Chip, IconButton, Kbd, cx } from '@heuleum/ui';
import {
  CalendarDays,
  Clock,
  Flag,
  FolderClosed,
  Hash,
  Mic,
  Plus,
  Repeat,
  Square,
} from 'lucide-react';
import { captureTask } from '../state/actions';
import { useApp } from '../state/store';
import { describeRepeat, dayLabel, hhmm, minutesLabel } from '../lib/format';
import { useVoice } from '../lib/voice';

interface Props {
  variant?: 'inline' | 'overlay' | 'compact';
  autoFocus?: boolean;
  onSaved?: (openDetails: boolean, id: string) => void;
  onClose?: () => void;
  projectId?: string | null;
  /** Use the persisted draft (overlay/hotkey capture never loses text). */
  persistDraft?: boolean;
  placeholder?: string;
}

const icons = {
  date: CalendarDays,
  duration: Clock,
  priority: Flag,
  tag: Hash,
  project: FolderClosed,
  recurrence: Repeat,
};

function chipLabel(c: ParsedChip, hasTime: boolean) {
  switch (c.kind) {
    case 'date': {
      const d = new Date(String(c.value));
      return hasTime ? `${dayLabel(d)} ${hhmm(d)}` : dayLabel(d);
    }
    case 'duration':
      return minutesLabel(Number(c.value));
    case 'priority':
      return `P${c.value}`;
    case 'tag':
      return `#${c.value}`;
    case 'project':
      return String(c.value);
    case 'recurrence':
      return describeRepeat(String(c.value)) ?? c.text;
  }
}

export function CaptureBar({
  variant = 'inline',
  autoFocus,
  onSaved,
  onClose,
  projectId = null,
  persistDraft,
  placeholder,
}: Props) {
  const { t } = useTranslation();
  const draft = useApp((s) => s.captureDraft);
  const setUi = useApp((s) => s.set);
  const [local, setLocal] = useState('');
  const value = persistDraft ? draft : local;
  const setValue = (v: string) => (persistDraft ? setUi({ captureDraft: v }) : setLocal(v));
  const [ignore, setIgnore] = useState<string[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const voice = useVoice((text) => setValue(value ? `${value} ${text}` : text));

  useEffect(() => {
    if (autoFocus) requestAnimationFrame(() => input.current?.focus());
  }, [autoFocus]);

  const parsed = useMemo(
    () => (value.trim() ? parseCapture(value, { ignore }) : null),
    [value, ignore],
  );

  const save = async (openDetails: boolean) => {
    const res = await captureTask(value, ignore, projectId ? { projectId } : {});
    if (!res) return;
    setValue('');
    setIgnore([]);
    onSaved?.(openDetails, res.task.id);
  };

  const big = variant === 'overlay';
  return (
    <div className={cx('w-full', variant === 'inline' && 'glass px-2 py-2', big && 'p-2')}>
      <div className="flex items-center gap-2">
        <span
          className={cx(
            'flex shrink-0 items-center justify-center rounded-pill bg-accent text-white',
            big ? 'ml-1 h-9 w-9' : 'ml-1 h-7 w-7',
          )}
        >
          <Plus size={big ? 20 : 16} />
        </span>
        <input
          ref={input}
          value={value}
          aria-label={t('capture.placeholderShort')}
          placeholder={
            placeholder ??
            (variant === 'compact' ? t('capture.placeholderShort') : t('capture.placeholder'))
          }
          onChange={(e) => {
            setValue(e.target.value);
            if (!e.target.value) setIgnore([]);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void save(e.shiftKey);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              if (value && !persistDraft) setValue('');
              else onClose?.();
              input.current?.blur();
            }
          }}
          className={cx(
            'min-w-0 flex-1 bg-transparent outline-none placeholder:text-fg-3',
            big ? 'h-12 text-[20px]' : 'h-9 text-[15px]',
          )}
        />
        <IconButton
          label={voice.recording ? t('capture.listening') : t('capture.voice')}
          onClick={() => (voice.recording ? voice.stop() : void voice.start())}
          className={voice.recording ? 'bg-accent-soft text-accent' : ''}
        >
          {voice.recording ? <Square size={16} /> : <Mic size={18} />}
        </IconButton>
      </div>
      {(parsed?.chips.length || ignore.length) && variant !== 'compact' ? (
        <div className="flex flex-wrap items-center gap-1.5 px-2 pb-1 pt-2">
          <AnimatePresence initial={false}>
            {parsed?.chips.map((c) => {
              const Icon = icons[c.kind];
              return (
                <Chip
                  key={c.key}
                  tone={
                    c.kind === 'date' || c.kind === 'duration'
                      ? 'jade'
                      : c.kind === 'tag'
                        ? 'neutral'
                        : 'accent'
                  }
                  onRemove={() => setIgnore((x) => [...x, c.key])}
                  removeLabel={t('capture.removeChip', { text: c.text })}
                >
                  <Icon size={12} />
                  {chipLabel(c, parsed.hasTime)}
                </Chip>
              );
            })}
          </AnimatePresence>
        </div>
      ) : null}
      {big && (
        <div className="flex items-center gap-2 px-3 pb-1 pt-2 text-[12px] text-fg-3">
          <Kbd>Enter</Kbd> {t('common.save')} <Kbd>Shift+Enter</Kbd> {t('common.edit')}{' '}
          <Kbd>Esc</Kbd> {t('common.close')}
          {voice.error && <span className="ml-auto text-accent">{voice.error}</span>}
        </div>
      )}
    </div>
  );
}
