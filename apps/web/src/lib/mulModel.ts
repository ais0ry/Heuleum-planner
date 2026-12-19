/** Mul model lifecycle: detect, download (with progress + pause), connect. */
import { MODELS, WebLlmRuntime } from '@heuleum/mul';
import type { MulModelSize } from '@heuleum/core';
import { getServices } from '../state/services';
import { useApp } from '../state/store';
import { bus, isTauri, platform } from '../platform';

let worker: Worker | null = null;
let webRuntime: WebLlmRuntime | null = null;

function webRuntimeFor(size: MulModelSize) {
  webRuntime = new WebLlmRuntime(size, async (modelId, onProgress) => {
    const { CreateWebWorkerMLCEngine } = await import('@mlc-ai/web-llm');
    worker = new Worker(new URL('./mulWorker.ts', import.meta.url), { type: 'module' });
    return CreateWebWorkerMLCEngine(worker, modelId, { initProgressCallback: onProgress });
  });
  return webRuntime;
}

/** On boot: connect if the model is already on this device. Never downloads. */
export async function detectModel() {
  const size = useApp.getState().settings.mulModel;
  if (isTauri) {
    const rt = await platform.localRuntime(size);
    if (rt) {
      getServices().setRuntime(rt);
      useApp.getState().set({ modelReady: true });
    }
    return;
  }
  if (await WebLlmRuntime.isCached(size)) {
    getServices().setRuntime(webRuntimeFor(size));
    useApp.getState().set({ modelReady: true });
  }
}

export async function downloadModel() {
  const size = useApp.getState().settings.mulModel;
  const set = useApp.getState().set;
  set({ modelProgress: 0 });
  try {
    if (isTauri) {
      const off = bus.on('mul-progress', (p) =>
        set({ modelProgress: (p as { progress: number }).progress }),
      );
      await platform.downloadModel(size);
      off();
      await platform.startModel(size);
      const rt = await platform.localRuntime(size);
      getServices().setRuntime(rt);
    } else {
      const rt = webRuntimeFor(size);
      await rt.load((p) => set({ modelProgress: p.progress }));
      getServices().setRuntime(rt);
    }
    set({ modelReady: true, modelProgress: null });
  } catch (e) {
    // Paused or failed: keep what's cached, show the button again.
    set({ modelProgress: null });
    throw e;
  }
}

export async function pauseDownload() {
  if (isTauri) await platform.pauseModelDownload();
  else {
    worker?.terminate();
    worker = null;
    webRuntime?.reset();
  }
  useApp.getState().set({ modelProgress: null });
}

export const modelSize = (size: MulModelSize) => MODELS[size].approxDownload;
export const hasWebGpu = () => isTauri || WebLlmRuntime.hasWebGpu();
