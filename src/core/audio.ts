import type { SettingsStore } from './settings';

export type SfxName =
  | 'ui'
  | 'swing'
  | 'hit'
  | 'crit'
  | 'shoot'
  | 'bolt'
  | 'explosion'
  | 'pickup'
  | 'gold'
  | 'potion'
  | 'heal'
  | 'levelup'
  | 'quest'
  | 'portal'
  | 'death'
  | 'enemyDeath'
  | 'roar'
  | 'deny'
  | 'lightning'
  | 'stomp'
  | 'equip'
  | 'shatter';

export type Mood = 'none' | 'menu' | 'hub' | 'rift' | 'boss';

// Полностью процедурный звук: WebAudio синтезирует и эффекты, и эмбиент-музыку,
// поэтому игре не нужны внешние аудиофайлы.
export class AudioSys {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private mood: Mood = 'none';
  private tickTimer = 0;
  private nextBar = 0;
  private barIndex = 0;
  private readonly settings: SettingsStore;

  constructor(settings: SettingsStore) {
    this.settings = settings;
    settings.onChange(() => this.applyVolumes());
  }

  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    try {
      const w = window as Window & { webkitAudioContext?: typeof AudioContext };
      const AC = window.AudioContext ?? w.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.musicBus = ctx.createGain();
      this.sfxBus = ctx.createGain();
      this.musicBus.connect(this.master);
      this.sfxBus.connect(this.master);
      this.master.connect(ctx.destination);

      const len = Math.floor(ctx.sampleRate * 0.8);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;

      this.applyVolumes();
      this.startScheduler();
      if (ctx.state === 'suspended') void ctx.resume();
    } catch {
      this.ctx = null;
    }
  }

  private applyVolumes(): void {
    if (!this.ctx || !this.master || !this.musicBus || !this.sfxBus) return;
    const s = this.settings.value;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(s.masterVolume, t, 0.05);
    this.musicBus.gain.setTargetAtTime(s.musicVolume * 0.9, t, 0.05);
    this.sfxBus.gain.setTargetAtTime(s.sfxVolume, t, 0.05);
  }

  setMood(mood: Mood): void {
    if (this.mood === mood) return;
    this.mood = mood;
    this.nextBar = 0;
    if (this.ctx) this.nextBar = this.ctx.currentTime + 0.15;
  }

  private startScheduler(): void {
    if (this.tickTimer) return;
    this.tickTimer = window.setInterval(() => this.scheduleMusic(), 120);
  }

  private scheduleMusic(): void {
    const ctx = this.ctx;
    if (!ctx || this.mood === 'none' || ctx.state !== 'running') return;
    if (this.nextBar < ctx.currentTime - 1) this.nextBar = ctx.currentTime + 0.1;
    while (this.nextBar < ctx.currentTime + 0.6) {
      this.scheduleBar(this.nextBar, this.barIndex++);
      this.nextBar += 3.6;
    }
  }

  private scheduleBar(t: number, index: number): void {
    const prog: Record<Exclude<Mood, 'none'>, number[][]> = {
      menu: [
        [55, 110, 130.81, 164.81],
        [43.65, 87.31, 110, 130.81],
        [65.41, 130.81, 155.56, 196],
        [49, 98, 123.47, 146.83],
      ],
      hub: [
        [55, 110, 130.81, 164.81],
        [41.2, 82.41, 123.47, 146.83],
        [43.65, 87.31, 130.81, 155.56],
        [49, 98, 146.83, 185],
      ],
      rift: [
        [73.42, 146.83, 174.61, 220],
        [58.27, 116.54, 146.83, 174.61],
        [87.31, 174.61, 220, 261.63],
        [65.41, 130.81, 164.81, 196],
      ],
      boss: [
        [55, 110, 155.56, 196],
        [46.25, 92.5, 138.59, 185],
        [61.74, 123.47, 185, 220],
        [51.91, 103.83, 155.56, 207.65],
      ],
    };
    const moodKey: Exclude<Mood, 'none'> = this.mood === 'none' ? 'menu' : this.mood;
    const chord = prog[moodKey][index % prog[moodKey].length];
    const isRift = this.mood === 'rift' || this.mood === 'boss';

    for (let i = 0; i < chord.length; i++) {
      this.pad(chord[i], t, 3.9, i === 0 ? 0.075 : 0.038, i < 2 ? 'sawtooth' : 'triangle');
    }

    if (isRift) {
      const pattern = [0, 2, 1, 3, 2, 1, 3, 2];
      const stepDur = this.mood === 'boss' ? 0.22 : 0.28;
      for (let i = 0; i < 12; i++) {
        const note = chord[pattern[i % pattern.length]] * 2;
        this.pluck(note, t + i * stepDur, 0.2, 0.045);
      }
      this.kick(t, 0.12);
      this.kick(t + 1.4, 0.1);
      this.kick(t + 2.8, 0.1);
    } else {
      this.bell(chord[2] * 4, t + 0.4, 0.7);
      this.bell(chord[3] * 4, t + 2.1, 0.55);
      if (index % 2 === 1) this.bell(chord[1] * 4, t + 2.9, 0.4);
    }
  }

  private pad(freq: number, t: number, dur: number, vol: number, type: OscillatorType): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicBus) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const f = ctx.createBiquadFilter();
    o.type = type;
    o.frequency.value = freq;
    o.detune.value = Math.random() * 8 - 4;
    f.type = 'lowpass';
    f.frequency.value = 520 + freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 1.1);
    g.gain.setValueAtTime(vol, t + dur - 1.1);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g).connect(this.musicBus);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private pluck(freq: number, t: number, dur: number, vol: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicBus) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const f = ctx.createBiquadFilter();
    o.type = 'triangle';
    o.frequency.value = freq;
    f.type = 'lowpass';
    f.frequency.setValueAtTime(1400, t);
    f.frequency.exponentialRampToValueAtTime(420, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g).connect(this.musicBus);
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  private bell(freq: number, t: number, vol: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicBus) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol * 0.12, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.8);
    o.connect(g).connect(this.musicBus);
    o.start(t);
    o.stop(t + 1.9);
  }

  private kick(t: number, vol: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicBus) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(120, t);
    o.frequency.exponentialRampToValueAtTime(38, t + 0.16);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    o.connect(g).connect(this.musicBus);
    o.start(t);
    o.stop(t + 0.22);
  }

  private tone(type: OscillatorType, f0: number, f1: number, dur: number, vol: number, delay = 0): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfxBus) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(Math.max(20, f0), t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.sfxBus);
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  private noise(dur: number, vol: number, f0: number, f1: number, type: BiquadFilterType = 'lowpass', delay = 0): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfxBus || !this.noiseBuf) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(Math.max(30, f0), t);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.sfxBus);
    src.start(t);
    src.stop(t + dur + 0.03);
  }

  play(name: SfxName): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    switch (name) {
      case 'ui':
        this.tone('sine', 760, 560, 0.06, 0.07);
        break;
      case 'swing':
        this.noise(0.17, 0.16, 1200, 320, 'bandpass');
        break;
      case 'hit':
        this.noise(0.12, 0.32, 700, 140, 'lowpass');
        this.tone('sine', 150, 55, 0.13, 0.22);
        break;
      case 'crit':
        this.noise(0.14, 0.3, 1500, 300, 'bandpass');
        this.tone('triangle', 880, 1500, 0.14, 0.13);
        break;
      case 'shoot':
        this.tone('square', 760, 190, 0.1, 0.09);
        this.noise(0.08, 0.11, 2400, 700, 'highpass');
        break;
      case 'bolt':
        this.tone('sawtooth', 260, 90, 0.18, 0.11);
        break;
      case 'explosion':
        this.noise(0.5, 0.46, 950, 60, 'lowpass');
        this.tone('sine', 130, 34, 0.5, 0.36);
        break;
      case 'pickup':
        this.tone('sine', 640, 980, 0.1, 0.11);
        break;
      case 'gold':
        this.tone('square', 1180, 1560, 0.06, 0.055);
        this.tone('square', 1480, 1880, 0.07, 0.045, 0.06);
        break;
      case 'potion':
        this.tone('sine', 280, 620, 0.24, 0.12);
        this.tone('sine', 480, 940, 0.2, 0.09, 0.13);
        break;
      case 'heal':
        this.tone('sine', 440, 880, 0.4, 0.09);
        break;
      case 'levelup':
        [523, 659, 784, 1047].forEach((f, i) => this.tone('triangle', f, f, 0.22, 0.12, i * 0.11));
        break;
      case 'quest':
        [392, 523, 659, 784].forEach((f, i) => this.tone('triangle', f, f * 1.02, 0.25, 0.1, i * 0.12));
        break;
      case 'portal':
        this.tone('sawtooth', 80, 520, 0.9, 0.12);
        this.noise(0.9, 0.16, 300, 3200, 'bandpass');
        break;
      case 'death':
        this.tone('sawtooth', 240, 38, 0.8, 0.22);
        this.noise(0.6, 0.26, 420, 60, 'lowpass');
        break;
      case 'enemyDeath':
        this.tone('square', 190, 48, 0.2, 0.12);
        this.noise(0.2, 0.18, 800, 120, 'lowpass');
        break;
      case 'roar':
        this.tone('sawtooth', 72, 44, 1.2, 0.3);
        this.tone('sawtooth', 112, 60, 1.0, 0.18);
        this.noise(1.0, 0.26, 320, 90, 'lowpass');
        break;
      case 'deny':
        this.tone('square', 150, 100, 0.14, 0.12);
        break;
      case 'lightning':
        this.noise(0.25, 0.26, 5200, 1500, 'highpass');
        this.tone('sawtooth', 900, 220, 0.15, 0.08);
        break;
      case 'stomp':
        this.tone('sine', 92, 30, 0.5, 0.4);
        this.noise(0.35, 0.32, 220, 55, 'lowpass');
        break;
      case 'equip':
        this.noise(0.08, 0.13, 1800, 900, 'bandpass');
        this.tone('triangle', 520, 720, 0.08, 0.07);
        break;
      case 'shatter':
        this.noise(0.2, 0.22, 3200, 900, 'highpass');
        break;
    }
  }
}
