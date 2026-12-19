import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { runAgent, type ChatMessage } from '@heuleum/mul';
import { useTranslation } from '@heuleum/i18n';
import { Button, GlassDialog, IconButton, MulAvatar, ProgressPill, cx } from '@heuleum/ui';
import { ArrowUp, Download, Pause, X } from 'lucide-react';
import { useApp } from '../state/store';
import { getServices } from '../state/services';
import { planDay } from '../state/actions';
import { downloadModel, hasWebGpu, modelSize, pauseDownload } from '../lib/mulModel';
import { lang } from '../lib/format';

interface Bubble {
  role: 'user' | 'mul';
  text: string;
  tools?: string[];
}

export function MulPanel() {
  const { t } = useTranslation();
  const open = useApp((s) => s.mulOpen);
  const set = useApp((s) => s.set);
  const ready = useApp((s) => s.modelReady);
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const [history, setHistory] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const queued = useApp((s) => s.mulPrompt);
  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 80);
  }, [open]);
  useEffect(() => {
    if (open && queued) {
      set({ mulPrompt: null });
      void send(queued);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, queued]);
  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' });
  }, [bubbles]);

  const send = async (text: string) => {
    if (!text.trim() || busy) return;
    const { runtime, tools } = getServices();
    const rt = runtime();
    setInput('');
    setBubbles((b) => [...b, { role: 'user', text }, { role: 'mul', text: '', tools: [] }]);
    if (!rt || !ready) {
      // Without a model Mul still handles the most common request deterministically.
      if (/plan|план|계획/i.test(text)) {
        const plan = await planDay();
        setBubbles((b) =>
          replaceLast(b, {
            role: 'mul',
            text: t('today.planned', { count: plan.scheduled.length }),
          }),
        );
      } else {
        setBubbles((b) => replaceLast(b, { role: 'mul', text: t('mul.noModel') }));
      }
      return;
    }
    setBusy(true);
    try {
      const res = await runAgent({
        runtime: rt,
        tools,
        lang: lang(),
        history,
        input: text,
        onEvent: (e) => {
          if (e.kind === 'tool')
            setBubbles((b) =>
              replaceLast(b, {
                ...b[b.length - 1]!,
                tools: [...(b[b.length - 1]!.tools ?? []), e.name!],
              }),
            );
          if (e.kind === 'token')
            setBubbles((b) =>
              replaceLast(b, { ...b[b.length - 1]!, text: b[b.length - 1]!.text + e.text }),
            );
        },
      });
      setHistory(
        res.messages.filter((m) => m.role === 'user' || (m.role === 'assistant' && !m.tool_calls)),
      );
    } catch {
      setBubbles((b) => replaceLast(b, { role: 'mul', text: t('mul.error') }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.aside
          initial={{ opacity: 0, x: 40, scale: 0.98 }}
          animate={{ opacity: 1, x: 0, scale: 1 }}
          exit={{ opacity: 0, x: 40, scale: 0.98 }}
          className="glass-strong fixed bottom-3 right-3 top-3 z-40 flex w-[min(400px,94vw)] flex-col rounded-[28px]"
          aria-label={t('mul.chat')}
        >
          <header className="flex items-center gap-3 p-5 pb-3">
            <MulAvatar thinking={busy} calm={!busy && ready} size={30} />
            <div className="flex-1">
              <div className="text-[17px] font-semibold tracking-tight">{t('mul.name')}</div>
              <div className="text-[12px] text-fg-3">
                {busy ? t('mul.thinking') : ready ? t('mul.ready') : t('mul.noModel')}
              </div>
            </div>
            <IconButton label={t('common.close')} onClick={() => set({ mulOpen: false })}>
              <X size={18} />
            </IconButton>
          </header>

          <div ref={scroller} className="heu-scroll flex flex-1 flex-col gap-3 px-5 py-2">
            {!ready && <ModelCard />}
            {bubbles.length === 0 && (
              <div className="mt-auto flex flex-col gap-2">
                {(['left', 'plan', 'friday'] as const).map((k) => (
                  <button
                    key={k}
                    onClick={() => void send(t(`mul.suggestions.${k}`))}
                    className="rounded-pill bg-hover px-4 py-2 text-left text-[14px] text-fg-2 hover:text-fg"
                  >
                    {t(`mul.suggestions.${k}`)}
                  </button>
                ))}
              </div>
            )}
            {bubbles.map((b, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                className={cx(
                  'max-w-[88%] rounded-[20px] px-4 py-2.5 text-[14px] leading-relaxed',
                  b.role === 'user' ? 'self-end bg-accent text-white' : 'self-start bg-hover',
                )}
              >
                {b.tools && b.tools.length > 0 && (
                  <div className="mb-1 text-[11px] text-fg-3">
                    {b.tools.map((x) => t('mul.toolUsed', { name: x })).join(' · ')}
                  </div>
                )}
                {b.text ||
                  (busy && i === bubbles.length - 1 ? <MulAvatar thinking size={18} /> : null)}
              </motion.div>
            ))}
          </div>

          <form
            className="m-3 flex items-end gap-2 rounded-[22px] bg-hover p-2"
            onSubmit={(e) => {
              e.preventDefault();
              void send(input);
            }}
          >
            <textarea
              ref={inputRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void send(input);
                }
                if (e.key === 'Escape') set({ mulOpen: false });
              }}
              placeholder={t('mul.placeholder')}
              aria-label={t('mul.placeholder')}
              className="max-h-32 min-h-9 flex-1 resize-none bg-transparent px-2 py-1.5 text-[14px] outline-none placeholder:text-fg-3"
            />
            <button
              type="submit"
              disabled={!input.trim() || busy}
              aria-label={t('common.save')}
              className="flex h-9 w-9 items-center justify-center rounded-pill bg-accent text-white disabled:opacity-30"
            >
              <ArrowUp size={18} />
            </button>
          </form>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

const replaceLast = (b: Bubble[], x: Bubble) => [...b.slice(0, -1), x];

export function ModelCard() {
  const { t } = useTranslation();
  const progress = useApp((s) => s.modelProgress);
  const size = useApp((s) => s.settings.mulModel);
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="rounded-[20px] border border-hairline p-4">
      <p className="text-[14px] text-fg-2">{t('mul.noModel')}</p>
      {progress !== null ? (
        <div className="mt-3 flex items-center gap-3">
          <ProgressPill
            value={progress}
            label={t('mul.downloading', { percent: Math.round(progress * 100) })}
          />
          <span className="shrink-0 text-[12px] text-fg-3 tabular">
            {Math.round(progress * 100)}%
          </span>
          <IconButton size="sm" label={t('common.pause')} onClick={() => void pauseDownload()}>
            <Pause size={14} />
          </IconButton>
        </div>
      ) : (
        <Button
          className="mt-3"
          variant="primary"
          size="sm"
          icon={<Download size={15} />}
          onClick={() => setConfirm(true)}
        >
          {t('mul.download', { size: modelSize(size) })}
        </Button>
      )}
      <GlassDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={t('mul.downloadDialogTitle')}
        description={t('mul.downloadDialogBody', { size: modelSize(size) })}
      >
        {!hasWebGpu() && <p className="mt-3 text-[13px] text-accent">{t('mul.noWebGpu')}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirm(false)}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            icon={<Download size={16} />}
            onClick={() => {
              setConfirm(false);
              void downloadModel().catch(() => {});
            }}
          >
            {t('mul.download', { size: modelSize(size) })}
          </Button>
        </div>
      </GlassDialog>
    </div>
  );
}
