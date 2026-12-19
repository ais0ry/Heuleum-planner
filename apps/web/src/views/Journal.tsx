import { useEffect, useMemo, useRef, useState } from 'react';
import { addDays, format } from 'date-fns';
import { useTranslation } from '@heuleum/i18n';
import { EmptyState, IconButton, cx } from '@heuleum/ui';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { useApp } from '../state/store';
import { getServices } from '../state/services';
import { saveJournal } from '../state/actions';
import { fmt } from '../lib/format';

const MOODS = ['😌', '🙂', '😐', '😮‍💨', '🔥', '🌧️'];

export function Journal() {
  const { t } = useTranslation();
  const journal = useApp((s) => s.journal);
  const [date, setDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [query, setQuery] = useState('');
  const entry = journal.find((j) => j.date === date);
  const [body, setBody] = useState(entry?.body ?? '');
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => setBody(entry?.body ?? ''), [date, entry?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const onChange = (v: string) => {
    setBody(v);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void saveJournal(date, { body: v }), 500);
  };

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return journal
      .filter((j) => j.body.toLowerCase().includes(q))
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [journal, query]);

  const recent = [...journal]
    .filter((j) => j.body.trim())
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 30);
  const d = new Date(`${date}T00:00:00`);

  return (
    <div className="mx-auto grid h-full max-w-[1100px] grid-cols-1 gap-4 md:grid-cols-[260px_minmax(0,1fr)]">
      <aside className="glass heu-scroll flex flex-col gap-2 p-3">
        <label className="flex h-9 items-center gap-2 rounded-pill bg-hover px-3">
          <Search size={14} className="text-fg-3" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('journal.search')}
            className="min-w-0 flex-1 bg-transparent text-[13px] outline-none"
          />
        </label>
        {(query ? results : recent).map((j) => (
          <button
            key={j.id}
            onClick={() => {
              setDate(j.date);
              setQuery('');
            }}
            className={cx(
              'rounded-[14px] px-3 py-2 text-left',
              j.date === date ? 'bg-accent-soft' : 'hover:bg-hover',
            )}
          >
            <div className="flex items-center justify-between text-[12px] text-fg-3">
              <span>{fmt(new Date(`${j.date}T00:00:00`), 'EEE d MMM')}</span>
              <span>{j.mood}</span>
            </div>
            <p className="line-clamp-2 text-[13px] text-fg-2">{j.body}</p>
          </button>
        ))}
        {query && results.length === 0 && (
          <p className="px-3 text-[13px] text-fg-3">{t('journal.noResults')}</p>
        )}
      </aside>
      <section className="glass flex min-h-0 flex-col p-6">
        <div className="mb-1 flex items-center gap-2">
          <IconButton
            label={t('common.back')}
            onClick={() => setDate(format(addDays(d, -1), 'yyyy-MM-dd'))}
          >
            <ChevronLeft size={18} />
          </IconButton>
          <h1 className="flex-1 text-center text-[22px] font-bold tracking-tight">
            {fmt(d, 'EEEE, d MMMM')}
          </h1>
          <IconButton
            label={t('common.next')}
            onClick={() => setDate(format(addDays(d, 1), 'yyyy-MM-dd'))}
          >
            <ChevronRight size={18} />
          </IconButton>
        </div>
        <p className="mb-4 text-center text-[15px] text-accent">
          {getServices().planner.journalPrompt()}
        </p>
        <div
          className="mb-3 flex justify-center gap-1"
          role="radiogroup"
          aria-label={t('journal.mood')}
        >
          {MOODS.map((m) => (
            <button
              key={m}
              role="radio"
              aria-checked={entry?.mood === m}
              onClick={() => void saveJournal(date, { mood: entry?.mood === m ? null : m, body })}
              className={cx(
                'h-9 w-9 rounded-pill text-[18px] transition-transform hover:scale-110',
                entry?.mood === m && 'bg-accent-soft ring-2 ring-accent/40',
              )}
            >
              {m}
            </button>
          ))}
        </div>
        {!body && !entry && (
          <EmptyState kind="moon" title={t('journal.emptyTitle')} hint={t('journal.emptyHint')} />
        )}
        <textarea
          value={body}
          onChange={(e) => onChange(e.target.value)}
          placeholder={t('journal.placeholder')}
          aria-label={t('journal.title')}
          className="min-h-[240px] flex-1 resize-none bg-transparent text-[17px] leading-relaxed outline-none placeholder:text-fg-3"
        />
      </section>
    </div>
  );
}
