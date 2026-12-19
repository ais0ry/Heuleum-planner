/** Morning plan, evening review, weekly review: short guided flows in a glass dialog. */
import { useQuery } from '@tanstack/react-query';
import { groupToday } from '@heuleum/core';
import { useTranslation } from '@heuleum/i18n';
import { Button, DotLoader, GlassDialog, MulAvatar } from '@heuleum/ui';
import { format } from 'date-fns';
import { ArrowRight, BookOpen, Check } from 'lucide-react';
import { getServices } from '../state/services';
import { useApp } from '../state/store';
import { moveToTomorrow, planDay } from '../state/actions';
import { TaskRow } from './TaskRow';

export function Rituals() {
  const { t } = useTranslation();
  const ritual = useApp((s) => s.ritual);
  const set = useApp((s) => s.set);
  const close = () => set({ ritual: null });
  const title = ritual ? t(`rituals.${ritual}`) : '';
  return (
    <GlassDialog
      open={ritual !== null}
      onOpenChange={(o) => !o && close()}
      title={title}
      className="w-[min(560px,94vw)]"
    >
      {ritual === 'morning' && <Morning onDone={close} />}
      {ritual === 'evening' && <Evening onDone={close} />}
      {ritual === 'weekly' && <Weekly onDone={close} />}
    </GlassDialog>
  );
}

function Morning({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const tasks = useApp((s) => s.tasks);
  const timeBlocking = useApp((s) => s.settings.timeBlocking);
  // Rolling over overdue tasks is a Mul action: logged, undoable.
  const q = useQuery({
    queryKey: ['ritual', 'morning', format(new Date(), 'yyyy-MM-dd')],
    queryFn: () => getServices().planner.morningPlan(),
    staleTime: Infinity,
    gcTime: 0,
  });
  const g = groupToday(tasks);
  const list = [...g.scheduled, ...g.anytime].slice(0, 8);
  if (q.isLoading) return <DotLoader label={t('mul.thinking')} />;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-3">
        <MulAvatar size={30} />
        <p className="text-[15px] leading-relaxed text-fg-2">
          {q.data?.summary.sentence ??
            (q.data?.rolled ? t('mul.rolled', { count: q.data.rolled }) : t('rituals.noLeftovers'))}
        </p>
      </div>
      <h3 className="text-[13px] font-semibold uppercase tracking-wider text-fg-3">
        {t('rituals.planToday')}
      </h3>
      <div className="flex max-h-[40vh] flex-col overflow-auto">
        {list.length ? (
          list.map((task) => <TaskRow key={task.id} task={task} still />)
        ) : (
          <p className="py-4 text-center text-fg-3">{t('mul.summaryEmpty')}</p>
        )}
      </div>
      <div className="flex justify-end gap-2">
        {timeBlocking && !q.data?.plan && (
          <Button variant="soft" onClick={() => void planDay()}>
            {t('mul.suggestions.plan')}
          </Button>
        )}
        <Button variant="primary" icon={<Check size={16} />} onClick={onDone}>
          {t('rituals.confirm')}
        </Button>
      </div>
    </div>
  );
}

function Evening({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const tasks = useApp((s) => s.tasks);
  const set = useApp((s) => s.set);
  const g = groupToday(tasks);
  const leftover = [...g.overdue, ...g.scheduled];
  const prompt = getServices().planner.journalPrompt();
  return (
    <div className="flex flex-col gap-4">
      <Section title={t('rituals.doneToday')}>
        {g.done.length ? (
          <ul className="flex flex-wrap gap-1.5">
            {g.done.map((x) => (
              <li
                key={x.id}
                className="rounded-pill bg-jade-soft px-3 py-1 text-[13px] text-jade-strong"
              >
                {x.title}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-fg-3">—</p>
        )}
      </Section>
      {leftover.length > 0 && (
        <Section title={t('rituals.moveTomorrow')}>
          <div className="flex max-h-[30vh] flex-col overflow-auto">
            {leftover.map((task) => (
              <TaskRow key={task.id} task={task} still />
            ))}
          </div>
          <Button
            variant="soft"
            size="sm"
            icon={<ArrowRight size={14} />}
            className="mt-2 self-start"
            onClick={() => void moveToTomorrow(leftover.map((x) => x.id))}
          >
            {t('rituals.moveAll')}
          </Button>
        </Section>
      )}
      <div className="rounded-[20px] bg-hover p-4 text-[15px] italic text-fg-2">{prompt}</div>
      <div className="flex justify-end gap-2">
        <Button
          variant="soft"
          icon={<BookOpen size={16} />}
          onClick={() => {
            onDone();
            set({ tab: 'journal' });
          }}
        >
          {t('rituals.writeJournal')}
        </Button>
        <Button variant="primary" onClick={onDone}>
          {t('common.done')}
        </Button>
      </div>
    </div>
  );
}

function Weekly({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const set = useApp((s) => s.set);
  const q = useQuery({
    queryKey: ['ritual', 'weekly'],
    queryFn: () => getServices().planner.weeklyReview(),
    gcTime: 0,
  });
  if (q.isLoading || !q.data) return <DotLoader label={t('common.loading')} />;
  return (
    <div className="flex flex-col gap-4">
      <Section title={`${t('rituals.wins')} · ${q.data.wins.length}`}>
        <ul className="flex max-h-[24vh] flex-wrap gap-1.5 overflow-auto">
          {q.data.wins.map((w, i) => (
            <li
              key={i}
              className="rounded-pill bg-jade-soft px-3 py-1 text-[13px] text-jade-strong"
            >
              {w}
            </li>
          ))}
        </ul>
      </Section>
      {q.data.slipped.length > 0 && (
        <Section title={`${t('rituals.slipped')} · ${q.data.slipped.length}`}>
          <ul className="flex flex-col gap-1 text-[14px] text-fg-2">
            {q.data.slipped.slice(0, 8).map((s) => (
              <li key={s.id}>· {s.title}</li>
            ))}
          </ul>
        </Section>
      )}
      <div className="flex justify-end gap-2">
        <Button
          variant="primary"
          onClick={() => {
            onDone();
            set({ tab: 'week', mulOpen: true, mulPrompt: t('rituals.planNextWeek') });
          }}
        >
          {t('rituals.planNextWeek')}
        </Button>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-[13px] font-semibold uppercase tracking-wider text-fg-3">{title}</h3>
      {children}
    </section>
  );
}
