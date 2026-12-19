import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@heuleum/ui/styles.css';
import './index.css';
import { initI18n, resolveLanguage } from '@heuleum/i18n';
import { App } from './App';
import { initServices } from './state/services';
import { bindStore, useApp } from './state/store';
import { currentView } from './platform';
import { useThemeAttributes } from './shell';
import { completeGoogleRedirect } from './lib/calendar';
import { detectModel } from './lib/mulModel';
import { resumeSync } from './lib/sync';

const view = currentView();
document.documentElement.dataset.view = view;

function Root() {
  useThemeAttributes();
  return <App view={view} />;
}

async function boot() {
  initI18n(resolveLanguage('auto'));
  // Opening local storage takes a few ms; components can rely on services existing.
  await initServices();
  bindStore();
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <Root />
    </StrictMode>,
  );
  await useApp.getState().loadAll();
  if (view === 'main') {
    // Each of these is optional; none blocks the UI.
    void completeGoogleRedirect().catch(() => {});
    void resumeSync().catch(() => {});
    void detectModel().catch(() => {});
  }
}

void boot();
