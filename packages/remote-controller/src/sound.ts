// Sounds a game asks the phone to play: tiny synth recipes (no files), plus one steady tone (e.g. an engine).
import type { Synth } from 'remote-core';

let ctx: AudioContext | undefined;
let noise: AudioBuffer | undefined;
let hum: { osc: OscillatorNode; gain: GainNode } | undefined;

/** Call inside a tap: iOS only lets a page start audio from a user gesture. */
export function unlock() {
  try {
    ctx ??= new AudioContext();
    if (ctx.state !== 'running') void ctx.resume();
  } catch {}
}

function noiseBuffer(c: AudioContext) {
  if (noise) return noise;
  noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return noise;
}

export function play(parts: Synth[]) {
  const c = ctx;
  if (!c || c.state !== 'running') return;
  for (const p of parts) {
    const t0 = c.currentTime + (p.delay ?? 0) / 1000, t1 = t0 + p.ms / 1000;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0001, p.gain), t0 + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t1);
    g.connect(c.destination);
    let src: AudioScheduledSourceNode, freq: AudioParam;
    if (p.wave === 'noise') {
      // Noise through a band-pass: the band sweeps f0 -> f1 (whooshes, hisses, crunches).
      const b = c.createBufferSource();
      b.buffer = noiseBuffer(c);
      b.loop = true;
      const f = c.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = 1.5;
      b.connect(f).connect(g);
      src = b;
      freq = f.frequency;
    } else {
      const o = c.createOscillator();
      o.type = p.wave;
      o.connect(g);
      src = o;
      freq = o.frequency;
    }
    freq.setValueAtTime(p.f0, t0);
    freq.exponentialRampToValueAtTime(p.f1, t1);
    src.start(t0);
    src.stop(t1 + 0.02);
  }
}

/** Steady tone: f Hz, gain g (0 = off). Glides, so a few updates a second sound smooth. */
export function setHum(f: number, g: number) {
  const c = ctx;
  if (!c) return;
  if (!hum) {
    const osc = c.createOscillator(), gain = c.createGain(), lp = c.createBiquadFilter();
    osc.type = 'sawtooth';
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    gain.gain.value = 0;
    osc.connect(lp).connect(gain).connect(c.destination);
    osc.start();
    hum = { osc, gain };
  }
  hum.osc.frequency.setTargetAtTime(Math.max(20, f), c.currentTime, 0.08);
  hum.gain.gain.setTargetAtTime(g, c.currentTime, 0.08);
}
