import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { MotionConfig, useReducedMotion, type Transition } from 'motion/react';

export type MotionMode = 'subtle' | 'rich' | 'reduced';

interface MotionPrefs {
  mode: MotionMode;
  /** Default transition for layout/enter/exit. */
  t: Transition;
  /** Snappier transition for small things (chips, checks). */
  fast: Transition;
  /** Springy transition used only in Rich mode (falls back to `t`). */
  spring: Transition;
  rich: boolean;
}

const subtle: Transition = { duration: 0.2, ease: [0.22, 1, 0.36, 1] };
const fastSubtle: Transition = { duration: 0.15, ease: [0.22, 1, 0.36, 1] };
const springRich: Transition = { type: 'spring', stiffness: 420, damping: 32, mass: 0.8 };
const none: Transition = { duration: 0 };

const Ctx = createContext<MotionPrefs>({
  mode: 'subtle',
  t: subtle,
  fast: fastSubtle,
  spring: subtle,
  rich: false,
});

export function MotionProvider({
  mode,
  children,
}: {
  mode: 'subtle' | 'rich';
  children: ReactNode;
}) {
  const osReduced = useReducedMotion();
  const effective: MotionMode = osReduced ? 'reduced' : mode;
  const value = useMemo<MotionPrefs>(() => {
    if (effective === 'reduced')
      return { mode: effective, t: none, fast: none, spring: none, rich: false };
    if (effective === 'rich')
      return {
        mode: effective,
        t: springRich,
        fast: { type: 'spring', stiffness: 600, damping: 30 },
        spring: springRich,
        rich: true,
      };
    return { mode: effective, t: subtle, fast: fastSubtle, spring: subtle, rich: false };
  }, [effective]);
  return (
    <Ctx.Provider value={value}>
      <MotionConfig
        reducedMotion={effective === 'reduced' ? 'always' : 'never'}
        transition={value.t}
      >
        {children}
      </MotionConfig>
    </Ctx.Provider>
  );
}

export const useMotionPrefs = () => useContext(Ctx);

/** Enter/exit presets for list items. */
export const listItem = {
  initial: { opacity: 0, y: 6, scale: 0.98 },
  animate: { opacity: 1, y: 0, scale: 1 },
  exit: { opacity: 0, x: 24, scale: 0.96, transition: { duration: 0.16 } },
};

export const popIn = {
  initial: { opacity: 0, scale: 0.96, y: -6 },
  animate: { opacity: 1, scale: 1, y: 0 },
  exit: { opacity: 0, scale: 0.97, y: -4, transition: { duration: 0.12 } },
};
