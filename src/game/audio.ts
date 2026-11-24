/**
 * All sound is synthesised with the Web Audio API: no audio files to ship,
 * license or load. Each cue is built differently (noise, FM, plucks, sweeps)
 * so a player can tell them apart without looking.
 */
import type { Fx } from "./engine";

export class Sound {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  muted = false;

  /** Browsers only allow audio after a user gesture; call this on a click. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    try {
      this.ctx = new Ctor();
    } catch {
      return;
    }
    const comp = this.ctx.createDynamicsCompressor();
    this.out = this.ctx.createGain();
    this.out.gain.value = 0.5;
    this.out.connect(comp).connect(this.ctx.destination);

    const len = this.ctx.sampleRate * 0.5;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    return this.muted;
  }

  private ready(): { ctx: AudioContext; out: GainNode } | null {
    if (this.muted || !this.ctx || !this.out || this.ctx.state !== "running") return null;
    return { ctx: this.ctx, out: this.out };
  }

  private env(ctx: AudioContext, out: AudioNode, peak: number, attack: number, decay: number, at: number): GainNode {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(peak, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
    g.connect(out);
    return g;
  }

  private burst(freq: number, q: number, peak: number, decay: number, type: BiquadFilterType = "bandpass", delay = 0) {
    const r = this.ready();
    if (!r || !this.noise) return;
    const at = r.ctx.currentTime + delay;
    const src = r.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = r.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    src.connect(f).connect(this.env(r.ctx, r.out, peak, 0.002, decay, at));
    src.start(at, Math.random() * 0.3);
    src.stop(at + decay + 0.05);
  }

  private tone(type: OscillatorType, from: number, to: number, peak: number, decay: number, delay = 0, attack = 0.004) {
    const r = this.ready();
    if (!r) return;
    const at = r.ctx.currentTime + delay;
    const o = r.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, at);
    if (to !== from) o.frequency.exponentialRampToValueAtTime(to, at + decay);
    o.connect(this.env(r.ctx, r.out, peak, attack, decay, at));
    o.start(at);
    o.stop(at + attack + decay + 0.05);
  }

  /** A bell-like FM pluck: a carrier bent by a fast-decaying modulator. */
  private bell(freq: number, peak: number, decay: number, delay = 0) {
    const r = this.ready();
    if (!r) return;
    const at = r.ctx.currentTime + delay;
    const car = r.ctx.createOscillator();
    const mod = r.ctx.createOscillator();
    const depth = r.ctx.createGain();
    car.frequency.value = freq;
    mod.frequency.value = freq * 2.76;
    depth.gain.setValueAtTime(freq * 1.8, at);
    depth.gain.exponentialRampToValueAtTime(1, at + decay * 0.6);
    mod.connect(depth).connect(car.frequency);
    car.connect(this.env(r.ctx, r.out, peak, 0.003, decay, at));
    car.start(at);
    mod.start(at);
    car.stop(at + decay + 0.1);
    mod.stop(at + decay + 0.1);
  }

  /** Target hit: a dry snap plus a thump; the snap climbs with the combo. */
  hit(combo: number) {
    this.burst(2200 + Math.min(combo, 20) * 140, 3, 0.5, 0.05);
    this.tone("sine", 190, 80, 0.5, 0.07);
  }
  miss() {
    this.burst(320, 0.8, 0.35, 0.09, "lowpass");
  }
  /** Correct call: two bells a fifth apart. */
  called() {
    this.bell(660, 0.4, 0.35);
    this.bell(990, 0.35, 0.5, 0.08);
  }
  /** Flanked: a falling saw growl under a wash of noise. */
  flanked() {
    this.tone("sawtooth", 240, 55, 0.35, 0.45);
    this.burst(900, 0.5, 0.3, 0.35, "lowpass");
  }
  wrong() {
    this.tone("square", 130, 110, 0.18, 0.14);
  }
  tick() {
    this.tone("sine", 880, 860, 0.3, 0.05);
    this.burst(4000, 6, 0.15, 0.02);
  }
  go() {
    [392, 523, 784].forEach((f, i) => this.tone("triangle", f, f, 0.28, 0.4, i * 0.02, 0.01));
  }
  finish() {
    [523, 659, 784, 1047].forEach((f, i) => this.bell(f, 0.3, 0.6, i * 0.11));
  }
  uiClick() {
    this.burst(3000, 5, 0.2, 0.025);
  }

  /** Map engine events to cues. Minimap pings are silent on purpose. */
  play(fx: Fx[], combo: number) {
    for (const f of fx) {
      if (f.type === "hit") this.hit(combo);
      else if (f.type === "miss") this.miss();
      else if (f.type === "called") this.called();
      else if (f.type === "flanked") this.flanked();
      else if (f.type === "wrong") this.wrong();
    }
  }
}
