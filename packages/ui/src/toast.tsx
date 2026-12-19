import { useSyncExternalStore, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { MulAvatar } from './components';

export interface Toast {
  id: number;
  message: ReactNode;
  tone?: 'mul' | 'info' | 'success' | 'error';
  action?: { label: string; onClick: () => void };
  duration?: number;
}

let toasts: Toast[] = [];
let seq = 0;
const subs = new Set<() => void>();
const emit = () => subs.forEach((s) => s());

export function toast(t: Omit<Toast, 'id'>) {
  const id = ++seq;
  toasts = [...toasts.slice(-3), { ...t, id }];
  emit();
  const duration = t.duration ?? (t.action ? 6500 : 3500);
  if (duration > 0) setTimeout(() => dismissToast(id), duration);
  return id;
}

export function dismissToast(id: number) {
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}

function useToasts() {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => toasts,
  );
}

export function Toaster() {
  const list = useToasts();
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed bottom-5 left-1/2 z-[60] flex w-[min(460px,92vw)] -translate-x-1/2 flex-col items-center gap-2"
    >
      <AnimatePresence initial={false}>
        {list.map((t) => (
          <motion.div
            key={t.id}
            layout
            initial={{ opacity: 0, y: 16, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            className="glass-strong pointer-events-auto flex w-full items-center gap-3 rounded-pill py-2 pl-3 pr-2 text-[14px]"
            role="status"
          >
            {t.tone === 'mul' ? (
              <MulAvatar size={22} />
            ) : (
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-pill"
                style={{
                  background:
                    t.tone === 'error'
                      ? '#ff4d4d'
                      : t.tone === 'success'
                        ? 'var(--heu-jade)'
                        : 'var(--heu-accent)',
                }}
              />
            )}
            <span className="min-w-0 flex-1 truncate">{t.message}</span>
            {t.action && (
              <button
                onClick={() => {
                  t.action!.onClick();
                  dismissToast(t.id);
                }}
                className="shrink-0 rounded-pill bg-accent-soft px-3 py-1 text-[13px] font-semibold text-accent hover:brightness-110"
              >
                {t.action.label}
              </button>
            )}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
