import { useMemo } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslation } from '@heuleum/i18n';
import { Button, EmptyState, MulAvatar, cx, listItem } from '@heuleum/ui';
import { Check, Undo2, X } from 'lucide-react';
import { isSameDay } from 'date-fns';
import { useApp } from '../state/store';
import { getServices } from '../state/services';
import { undoAllMulToday, undoMulAction } from '../state/actions';
import { dayLabel, hhmm } from '../lib/format';
import { useState } from 'react';

export function Activity() {
  const { t } = useTranslation();
  const actions = useApp((s) => s.mulActions);
  const sorted = useMemo(
    () => [...actions].sort((a, b) => b.timestamp.localeCompare(a.timestamp)).slice(0, 300),
    [actions],
  );
  const todayCount = sorted.filter(
    (a) => !a.undone && isSameDay(new Date(a.timestamp), new Date()),
  ).length;
  const { autopilot } = getServices();
  const [, force] = useState(0);
  const proposals = autopilot.proposals;

  return (
    <div className="mx-auto flex max-w-[760px] flex-col gap-4">
      <header className="flex flex-wrap items-end justify-between gap-3 px-1">
        <div className="flex items-center gap-3">
          <MulAvatar size={34} calm />
          <div>
            <h1 className="text-[28px] font-bold tracking-[-0.02em]">{t('mul.activity')}</h1>
            <p className="text-[13px] text-fg-3">{t('mul.activityHint')}</p>
          </div>
        </div>
        <Button
          variant="soft"
          size="sm"
          icon={<Undo2 size={15} />}
          disabled={!todayCount}
          onClick={() => void undoAllMulToday()}
        >
          {t('mul.undoAllToday')}
        </Button>
      </header>

      {proposals.length > 0 && (
        <section className="glass p-3">
          <h2 className="mb-1 px-3 text-[13px] font-semibold uppercase tracking-wider text-accent">
            {t('mul.proposals')}
          </h2>
          {proposals.map((p) => (
            <div
              key={p.id}
              className="flex items-center gap-3 rounded-[14px] px-3 py-2 hover:bg-hover"
            >
              <span className="flex-1 text-[14px]">{p.description}</span>
              <Button
                size="sm"
                variant="jade"
                icon={<Check size={14} />}
                onClick={() => void autopilot.accept(p.id).then(() => force((x) => x + 1))}
              >
                {t('common.accept')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                icon={<X size={14} />}
                onClick={() => {
                  autopilot.dismiss(p.id);
                  force((x) => x + 1);
                }}
              >
                {t('common.dismiss')}
              </Button>
            </div>
          ))}
        </section>
      )}

      <section className="glass p-3">
        {sorted.length === 0 ? (
          <EmptyState kind="calm" title={t('mul.noActivity')} />
        ) : (
          <AnimatePresence initial={false}>
            {sorted.map((a) => (
              <motion.div
                key={a.id}
                layout
                {...listItem}
                className={cx(
                  'flex items-center gap-3 rounded-[14px] px-3 py-2.5 hover:bg-hover',
                  a.undone && 'opacity-50',
                )}
              >
                <span className="w-24 shrink-0 text-[12px] text-fg-3 tabular">
                  {dayLabel(a.timestamp)} {hhmm(a.timestamp)}
                </span>
                <span
                  className={cx('min-w-0 flex-1 truncate text-[14px]', a.undone && 'line-through')}
                >
                  {a.description}
                </span>
                {a.undone ? (
                  <span className="text-[12px] text-fg-3">{t('mul.undone')}</span>
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<Undo2 size={14} />}
                    onClick={() => void undoMulAction(a)}
                  >
                    {t('common.undo')}
                  </Button>
                )}
              </motion.div>
            ))}
          </AnimatePresence>
        )}
      </section>
    </div>
  );
}
