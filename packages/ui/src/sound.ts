/**
 * All sounds are synthesised with Web Audio: no audio files to bundle, fully offline,
 * and the installer stays small.
 */
let ctx: AudioContext | null = null;
const audio = () => (ctx ??= new AudioContext());

/** Soft water-drop "plip" for task completion. */
export function playDrop(volume = 0.25) {
  try {
    const ac = audio();
    const t = ac.currentTime;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(900, t);
    osc.frequency.exponentialRampToValueAtTime(1500, t + 0.05);
    osc.frequency.exponentialRampToValueAtTime(520, t + 0.18);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(volume, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    osc.connect(gain).connect(ac.destination);
    osc.start(t);
    osc.stop(t + 0.3);
  } catch {
    /* audio unavailable */
  }
}

/** Gentle two-note chime for focus session end. */
export function playChime(volume = 0.2) {
  try {
    const ac = audio();
    [660, 990].forEach((f, i) => {
      const t = ac.currentTime + i * 0.18;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.frequency.value = f;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(volume, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
      osc.connect(gain).connect(ac.destination);
      osc.start(t);
      osc.stop(t + 1.3);
    });
  } catch {
    /* audio unavailable */
  }
}

export type AmbientId = 'rain' | 'river' | 'ocean' | 'window' | 'brown';
export const AMBIENT_IDS: AmbientId[] = ['rain', 'river', 'ocean', 'window', 'brown'];

function noiseBuffer(ac: AudioContext, kind: 'white' | 'brown' | 'pink', seconds = 4) {
  const len = ac.sampleRate * seconds;
  const buf = ac.createBuffer(2, len, ac.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let last = 0;
    let b0 = 0,
      b1 = 0,
      b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === 'white') d[i] = w;
      else if (kind === 'brown') {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      } else {
        b0 = 0.99765 * b0 + w * 0.099046;
        b1 = 0.963 * b1 + w * 0.2965164;
        b2 = 0.57 * b2 + w * 1.0526913;
        d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2;
      }
    }
  }
  return buf;
}

interface Voice {
  gain: GainNode;
  stop: () => void;
}

/** A mixer of procedurally generated ambient layers. */
export class AmbientMixer {
  private voices = new Map<AmbientId, Voice>();
  private master: GainNode | null = null;

  private ensure() {
    const ac = audio();
    if (!this.master) {
      this.master = ac.createGain();
      this.master.gain.value = 0.8;
      this.master.connect(ac.destination);
    }
    void ac.resume();
    return { ac, master: this.master };
  }

  private build(id: AmbientId): Voice {
    const { ac, master } = this.ensure();
    const out = ac.createGain();
    out.gain.value = 0;
    out.connect(master);
    const nodes: AudioScheduledSourceNode[] = [];
    const src = (kind: 'white' | 'brown' | 'pink') => {
      const s = ac.createBufferSource();
      s.buffer = noiseBuffer(ac, kind);
      s.loop = true;
      nodes.push(s);
      return s;
    };
    const lfo = (rate: number, depth: number, target: AudioParam) => {
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.frequency.value = rate;
      g.gain.value = depth;
      o.connect(g).connect(target);
      nodes.push(o);
    };

    if (id === 'brown') {
      src('brown').connect(out);
    } else if (id === 'rain' || id === 'window') {
      const s = src('white');
      const hp = ac.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = id === 'window' ? 1800 : 900;
      const lp = ac.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = id === 'window' ? 7000 : 9000;
      const g = ac.createGain();
      g.gain.value = id === 'window' ? 0.35 : 0.5;
      s.connect(hp).connect(lp).connect(g).connect(out);
      lfo(0.13, 0.08, g.gain);
    } else if (id === 'river') {
      const s = src('pink');
      const bp = ac.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 600;
      bp.Q.value = 0.6;
      s.connect(bp).connect(out);
      lfo(0.3, 180, bp.frequency);
    } else {
      // ocean: brown noise with slow swell
      const s = src('brown');
      const lp = ac.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 500;
      const g = ac.createGain();
      g.gain.value = 0.6;
      s.connect(lp).connect(g).connect(out);
      lfo(0.08, 0.45, g.gain);
      lfo(0.08, 300, lp.frequency);
    }
    nodes.forEach((n) => n.start());
    return { gain: out, stop: () => nodes.forEach((n) => n.stop()) };
  }

  /** Set a layer's volume (0..1). 0 removes the layer. */
  set(id: AmbientId, volume: number) {
    const existing = this.voices.get(id);
    if (volume <= 0) {
      if (existing) {
        const ac = audio();
        existing.gain.gain.setTargetAtTime(0, ac.currentTime, 0.3);
        setTimeout(() => existing.stop(), 1500);
        this.voices.delete(id);
      }
      return;
    }
    const v = existing ?? this.build(id);
    this.voices.set(id, v);
    v.gain.gain.setTargetAtTime(volume, audio().currentTime, 0.4);
  }

  stopAll() {
    for (const id of [...this.voices.keys()]) this.set(id, 0);
  }

  active(): AmbientId[] {
    return [...this.voices.keys()];
  }
}
