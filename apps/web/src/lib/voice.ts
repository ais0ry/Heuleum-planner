/**
 * Local voice input. Audio is recorded, resampled to 16 kHz mono and transcribed on-device:
 *  - desktop: whisper.cpp sidecar (base model) via a Tauri command
 *  - web: Whisper in the browser via transformers.js (model cached after first use)
 * Nothing is sent to a server.
 */
import { useRef, useState } from 'react';
import { i18next } from '@heuleum/i18n';
import { isTauri, platform } from '../platform';

async function toMono16k(blob: Blob): Promise<Float32Array> {
  const buf = await blob.arrayBuffer();
  const ctx = new AudioContext();
  const decoded = await ctx.decodeAudioData(buf);
  void ctx.close();
  const off = new OfflineAudioContext(1, Math.ceil(decoded.duration * 16000), 16000);
  const src = off.createBufferSource();
  src.buffer = decoded;
  src.connect(off.destination);
  src.start();
  const rendered = await off.startRendering();
  return rendered.getChannelData(0);
}

function wav(samples: Float32Array, rate = 16000): Uint8Array {
  const out = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const w = (o: number, s: string) =>
    [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF');
  out.setUint32(4, 36 + samples.length * 2, true);
  w(8, 'WAVE');
  w(12, 'fmt ');
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, 1, true);
  out.setUint32(24, rate, true);
  out.setUint32(28, rate * 2, true);
  out.setUint16(32, 2, true);
  out.setUint16(34, 16, true);
  w(36, 'data');
  out.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 0x7fff, true));
  return new Uint8Array(out.buffer);
}

type Asr = (
  audio: Float32Array,
  opts: Record<string, unknown>,
) => Promise<{ text: string } | { text: string }[]>;
let webAsr: Promise<Asr> | null = null;

async function transcribeWeb(samples: Float32Array, lang: string): Promise<string> {
  webAsr ??= import('@huggingface/transformers').then(
    (m) =>
      m.pipeline('automatic-speech-recognition', 'Xenova/whisper-base') as unknown as Promise<Asr>,
  );
  const asr = await webAsr;
  const language = { en: 'english', ru: 'russian', ko: 'korean' }[lang] ?? 'english';
  const res = await asr(samples, { language, task: 'transcribe' });
  return (Array.isArray(res) ? res[0]?.text : res.text)?.trim() ?? '';
}

export function useVoice(onText: (text: string) => void) {
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<MediaRecorder | null>(null);

  const start = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: Blob[] = [];
      const r = new MediaRecorder(stream);
      r.ondataavailable = (e) => chunks.push(e.data);
      r.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setRecording(false);
        setBusy(true);
        try {
          const samples = await toMono16k(new Blob(chunks, { type: r.mimeType }));
          const lang = i18next.language;
          // Desktop prefers the native whisper.cpp binary; without it, the in-app model works everywhere.
          const text =
            (isTauri ? await platform.transcribe(wav(samples), lang) : null) ||
            (await transcribeWeb(samples, lang));
          if (text) onText(text);
          else setError(i18next.t('capture.voiceUnavailable'));
        } catch {
          setError(i18next.t('capture.voiceUnavailable'));
        } finally {
          setBusy(false);
        }
      };
      r.start();
      rec.current = r;
      setRecording(true);
    } catch {
      setError(i18next.t('capture.voiceUnavailable'));
    }
  };

  const stop = () => rec.current?.state === 'recording' && rec.current.stop();
  return { recording, busy, error, start, stop };
}
