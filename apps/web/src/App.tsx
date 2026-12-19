import { useEffect } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslation } from '@heuleum/i18n';
import {
  FlowBackground,
  GlassDialog,
  MotionProvider,
  Toaster,
  TipProvider,
  useMotionPrefs,
} from '@heuleum/ui';
import { useApp, type Tab } from './state/store';
import { bus, platform, type WindowView } from './platform';
import { Sidebar } from './components/Sidebar';
import { CommandPalette } from './components/CommandPalette';
import { CaptureBar } from './components/CaptureBar';
import { TaskDetail } from './components/TaskDetail';
import { MulPanel } from './components/MulPanel';
import { ShortcutsOverlay, useGlobalKeys } from './components/Keyboard';
import { AppDnd } from './components/Dnd';
import { Rituals } from './components/Rituals';
import { Onboarding } from './components/Onboarding';
import { Dashboard } from './views/Dashboard';
import { Today } from './views/Today';
import { Week } from './views/Week';
import { Projects } from './views/Projects';
import { Calendar } from './views/Calendar';
import { Journal } from './views/Journal';
import { Focus, FocusRunning } from './views/Focus';
import { Settings } from './views/Settings';
import { Activity } from './views/Activity';
import { SecondaryWindow } from './views/Windows';
import { useBatterySaver, useShellEffects } from './shell';

export const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false, retry: false } },
});

const VIEWS: Record<Tab, () => JSX.Element> = {
  dashboard: Dashboard,
  today: Today,
  week: Week,
  projects: Projects,
  calendar: Calendar,
  journal: Journal,
  focus: Focus,
  settings: Settings,
  activity: Activity,
};

export function App({ view }: { view: WindowView }) {
  const motionLevel = useApp((s) => s.settings.motion);
  return (
    <QueryClientProvider client={queryClient}>
      <MotionProvider mode={motionLevel}>
        <TipProvider delayDuration={400}>
          {view === 'main' ? <MainWindow /> : <SecondaryWindow view={view} />}
        </TipProvider>
      </MotionProvider>
    </QueryClientProvider>
  );
}

function MainWindow() {
  const { t } = useTranslation();
  const loaded = useApp((s) => s.loaded);
  const onboarded = useApp((s) => s.settings.onboarded);
  const tab = useApp((s) => s.tab);
  const focus = useApp((s) => s.focus);
  const captureOpen = useApp((s) => s.captureOpen);
  const set = useApp((s) => s.set);
  const flow = useApp((s) => s.settings.flowBackground);
  const background = useApp((s) => (s.settings.theme === 'custom' ? s.settings.background : null));
  const { mode } = useMotionPrefs();
  const batterySaver = useBatterySaver();
  useGlobalKeys();
  useShellEffects();

  const View = VIEWS[tab];
  if (!loaded) return <FlowBackground paused />;

  return (
    <AppDnd>
      <FlowBackground paused={!flow || mode === 'reduced' || batterySaver} image={background} />
      <div className="relative z-[1] flex h-full">
        <Sidebar />
        <main
          id="main"
          className="min-w-0 flex-1 overflow-y-auto px-4 pb-10 pt-6 sm:px-8"
          aria-label={t(`nav.${tab}`)}
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={tab}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: mode === 'reduced' ? 0 : 0.16 }}
            >
              <View />
            </motion.div>
          </AnimatePresence>
        </main>
        <MulPanel />
      </div>
      {focus?.fullscreen && tab !== 'focus' && <FocusRunning />}
      <TaskDetail />
      <CommandPalette />
      <ShortcutsOverlay />
      <Rituals />
      <GlassDialog
        open={captureOpen}
        onOpenChange={(o) => set({ captureOpen: o })}
        title={t('capture.placeholderShort')}
        hideTitle
        className="w-[min(640px,94vw)] !p-2"
      >
        <CaptureBar
          variant="overlay"
          autoFocus
          persistDraft
          onSaved={() => set({ captureOpen: false })}
          onClose={() => set({ captureOpen: false })}
        />
      </GlassDialog>
      <Toaster />
      {!onboarded && <Onboarding />}
      <MainBridge />
    </AppDnd>
  );
}

/** Requests from the island / tray / widgets. */
function MainBridge() {
  useEffect(
    () =>
      bus.on('main', (p) => {
        const { action, payload } = p as { action: string; payload?: unknown };
        const s = useApp.getState();
        if (action === 'tab') s.setTab(payload as Tab);
        if (action === 'mul') s.set({ mulOpen: true });
        if (action === 'capture') s.set({ captureOpen: true });
        if (action === 'ritual') s.set({ ritual: payload as 'morning' | 'evening' | 'weekly' });
        void platform.showWindow('main');
      }),
    [],
  );
  return null;
}
