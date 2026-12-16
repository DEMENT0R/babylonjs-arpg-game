import type { SettingsStore } from './settings';

export type SfxName =
  | 'ui'
  | 'uiOpen'
  | 'uiClose'
  | 'swing'
  | 'swingHeavy'
  | 'execute'
  | 'whirl'
  | 'slam'
  | 'dash'
  | 'evade'
  | 'blink'
  | 'hit'
  | 'crit'
  | 'shoot'
  | 'shotgun'
  | 'bolt'
  | 'orb'
  | 'wave'
  | 'frost'
  | 'explosion'
  | 'nova'
  | 'meteorWarn'
  | 'meteorImpact'
  | 'mineArm'
  | 'mineBlast'
  | 'rainWarn'
  | 'rainBlast'
  | 'bellWarn'
  | 'bellToll'
  | 'buff'
  | 'shield'
  | 'vanish'
  | 'pickup'
  | 'gold'
  | 'dropLegendary'
  | 'equip'
  | 'shopBuy'
  | 'shopSell'
  | 'stash'
  | 'deny'
  | 'potion'
  | 'heal'
  | 'levelup'
  | 'quest'
  | 'questProgress'
  | 'portal'
  | 'portalEnter'
  | 'death'
  | 'enemyDeath'
  | 'enemyAlert'
  | 'enemyWindup'
  | 'enemyShoot'
  | 'playerHurt'
  | 'roar'
  | 'bossPhase'
  | 'bossDeath'
  | 'lightning'
  | 'vortex'
  | 'arcaneShot'
  | 'plague'
  | 'stomp'
  | 'shatter'
  | 'step'
  | 'stepHeavy';

export type Mood = 'none' | 'menu' | 'hub' | 'rift' | 'boss';

export interface SfxOpts {
  vol?: number;
  rate?: number;
  pan?: number;
  delay?: number;
  variant?: number;
}

interface Layer {
  gain: GainNode;
  stop: () => void;
}

interface ToneFilter {
  type: BiquadFilterType;
  f: number;
  f1?: number;
  q?: number;
}

type NoiseOpts = {
  q?: number;
  attack?: number;
  buffer?: 'white' | 'brown';
  pan?: number;
};

const MIN_GAP: Partial<Record<SfxName, number>> = {
  hit: 0.035,
  crit: 0.09,
  swing: 0.055,
  swingHeavy: 0.08,
  shoot: 0.04,
  shotgun: 0.08,
  bolt: 0.045,
  orb: 0.06,
  wave: 0.06,
  gold: 0.06,
  pickup: 0.05,
  step: 0.16,
  stepHeavy: 0.22,
  enemyAlert: 0.35,
  enemyWindup: 0.12,
  playerHurt: 0.09,
  enemyDeath: 0.05,
  lightning: 0.07,
};

const JITTER: Partial<Record<SfxName, number>> = {
  swing: 0.05,
  swingHeavy: 0.04,
  shoot: 0.05,
  shotgun: 0.05,
  hit: 0.04,
  crit: 0.04,
  bolt: 0.05,
  orb: 0.04,
  step: 0.08,
  stepHeavy: 0.05,
  pickup: 0.03,
  enemyDeath: 0.06,
  enemyAlert: 0.06,
  enemyShoot: 0.06,
};

// Полностью процедурный звук: WebAudio синтезирует SFX, адаптивную музыку и
// многослойное атмосферное окружение (ночной город, Разлом, логово босса).
export class AudioSys {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private ambienceBus: GainNode | null = null;
  private reverb: ConvolverNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private brownBuf: AudioBuffer | null = null;
  private mood: Mood = 'none';
  private combatActive = false;
  private lowHealth = false;
  private nextHeartbeat = 0;
  private tickTimer = 0;
  private nextBar = 0;
  private barIndex = 0;
  private nextAmbientEvent = 0;
  private ambienceLayers: Layer[] = [];
  private lastPlayed: Partial<Record<SfxName, number>> = {};
  private readonly settings: SettingsStore;

  // Временные параметры текущего SFX-вызова (используются синхронно в tone/noise).
  private sfxVol = 1;
  private sfxRate = 1;
  private sfxPan = 0;
  private sfxDelay = 0;
  private sfxVariant = 0;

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
      this.ambienceBus = ctx.createGain();
      this.musicBus.connect(this.master);
      this.sfxBus.connect(this.master);
      this.ambienceBus.connect(this.master);
      this.master.connect(ctx.destination);

      // Камерный реверб для глубины: короткий затухающий импульс.
      try {
        const rev = ctx.createConvolver();
        rev.buffer = this.makeImpulse(ctx);
        const wet = ctx.createGain();
        wet.gain.value = 0.38;
        rev.connect(wet).connect(this.master);
        this.reverb = rev;
        const send = (bus: GainNode, amount: number) => {
          const g = ctx.createGain();
          g.gain.value = amount;
          bus.connect(g).connect(rev);
        };
        send(this.sfxBus, 0.16);
        send(this.musicBus, 0.34);
        send(this.ambienceBus, 0.52);
      } catch {
        this.reverb = null;
      }

      this.buildNoiseBuffers(ctx);
      this.applyVolumes();
      this.startScheduler();
      this.rebuildAmbience();
      if (this.mood !== 'none') this.nextBar = ctx.currentTime + 0.15;
      if (ctx.state === 'suspended') void ctx.resume();
    } catch {
      this.ctx = null;
    }
  }

  private makeImpulse(ctx: AudioContext): AudioBuffer {
    const rate = ctx.sampleRate;
    const len = Math.floor(rate * 1.9);
    const buf = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let last = 0;
      for (let i = 0; i < len; i++) {
        const x = i / len;
        const env = Math.pow(1 - x, 2.7);
        const white = Math.random() * 2 - 1;
        // Немного окрашенный шум: сглаживание даёт «каменный» хвост.
        last = last * 0.55 + white * 0.45;
        data[i] = last * env * (ch === 0 ? 0.9 : 0.82);
      }
    }
    return buf;
  }

  private buildNoiseBuffers(ctx: AudioContext): void {
    const len = Math.floor(ctx.sampleRate * 1.2);
    const white = ctx.createBuffer(1, len, ctx.sampleRate);
    const wd = white.getChannelData(0);
    for (let i = 0; i < len; i++) wd[i] = Math.random() * 2 - 1;
    this.noiseBuf = white;

    const brown = ctx.createBuffer(1, len, ctx.sampleRate);
    const bd = brown.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      last = (last + 0.02 * w) / 1.02;
      bd[i] = last * 3.2;
    }
    this.brownBuf = brown;
  }

  private applyVolumes(): void {
    if (!this.ctx || !this.master || !this.musicBus || !this.sfxBus || !this.ambienceBus) return;
    const s = this.settings.value;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(s.masterVolume, t, 0.05);
    this.musicBus.gain.setTargetAtTime(s.musicVolume * 0.9, t, 0.05);
    this.sfxBus.gain.setTargetAtTime(s.sfxVolume, t, 0.05);
    this.ambienceBus.gain.setTargetAtTime(s.ambienceVolume * 0.9, t, 0.05);
  }

  // ─────────────────────────── Состояние / режимы ───────────────────────────

  setMood(mood: Mood): void {
    if (this.mood === mood) return;
    this.mood = mood;
    this.barIndex = 0;
    if (this.ctx) {
      this.nextBar = this.ctx.currentTime + 0.12;
      this.nextAmbientEvent = this.ctx.currentTime + 1.1 + Math.random() * 1.6;
    }
    this.rebuildAmbience();
  }

  /** Включает боевые слои музыки (в Разломе) и учащает атмосферные события. */
  setCombat(active: boolean): void {
    this.combatActive = active;
  }

  /** Включает сердцебиение и тревожный низкий пульс при низком здоровье. */
  setLowHealth(active: boolean): void {
    if (this.lowHealth === active) return;
    this.lowHealth = active;
    if (active) this.nextHeartbeat = 0;
  }

  private startScheduler(): void {
    if (this.tickTimer) return;
    this.tickTimer = window.setInterval(() => this.tick(), 100);
  }

  private tick(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    this.scheduleMusic();
    this.scheduleAmbience();
  }

  // ─────────────────────────── Музыка ───────────────────────────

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
    const mood = this.mood;
    const combat = this.combatActive;

    if (mood === 'menu') {
      for (let i = 0; i < chord.length; i++) {
        this.pad(chord[i], t, 4.1, i === 0 ? 0.075 : 0.036, i < 2 ? 'sawtooth' : 'triangle');
      }
      this.pad(chord[0] / 2, t, 4.4, 0.055, 'sine');
      this.bell(chord[2] * 4, t + 0.5, 0.6);
      this.bell(chord[3] * 4, t + 2.2, 0.45);
      if (index % 2 === 1) this.pluck(chord[1] * 2, t + 1.35, 0.85, 0.022);
      return;
    }

    if (mood === 'hub') {
      for (let i = 0; i < chord.length; i++) {
        this.pad(chord[i], t, 4.0, i === 0 ? 0.072 : 0.034, i < 2 ? 'sawtooth' : 'triangle');
      }
      this.pad(chord[0] / 2, t, 4.3, 0.055, 'sine');
      const arp = [0, 1, 2, 3, 2, 1, 2, 0];
      for (let i = 0; i < 8; i++) {
        const f = chord[arp[i] % chord.length] * 2;
        this.pluck(f, t + 0.3 + i * 0.42, 0.36, i % 4 === 0 ? 0.03 : 0.021);
      }
      this.bell(chord[2] * 4, t + 0.55, 0.5);
      this.bell(chord[3] * 4, t + 2.2, 0.34);
      if (index % 2 === 0) this.kick(t, 0.05);
      if (combat) {
        for (let i = 0; i < 8; i++) this.hat(t + i * 0.42 + 0.21, 0.022);
        for (let i = 0; i < 6; i++) this.pluck(chord[(i * 2) % chord.length] * 4, t + 0.6 + i * 0.5, 0.2, 0.017);
      }
      return;
    }

    if (mood === 'rift') {
      for (let i = 0; i < chord.length; i++) {
        this.pad(chord[i], t, 3.7, i === 0 ? 0.065 : 0.031, i < 2 ? 'sawtooth' : 'triangle');
      }
      this.bass(chord[0], t, 3.45, 0.068);
      const pattern = [0, 2, 1, 3, 2, 1, 3, 2, 0, 2, 1, 3, 2, 1, 3, 2];
      const stepDur = 0.2;
      for (let i = 0; i < 16; i++) {
        const note = chord[pattern[i] % chord.length] * 2;
        this.pluck(note, t + i * stepDur, 0.16, i % 4 === 0 ? 0.033 : 0.022);
      }
      this.kick(t, 0.11);
      this.kick(t + 0.95, 0.08);
      this.kick(t + 1.9, 0.09);
      this.kick(t + 2.85, 0.08);
      for (let i = 0; i < 8; i++) this.hat(t + i * 0.42 + 0.21, 0.028);
      if (index % 2 === 1) this.metal(t + 1.8, 0.055);
      if (combat) {
        for (let i = 0; i < 16; i++) {
          if (i % 2 === 1) this.hat(t + i * stepDur, 0.024);
        }
        for (let i = 0; i < 4; i++) {
          this.kick(t + 0.35 + i * 0.9, 0.065);
          this.pluck(chord[(i * 2) % chord.length] * 4, t + 0.4 + i * 0.9, 0.14, 0.018);
        }
      }
      if (index % 4 === 3) this.bell(chord[0] * 8, t + 3.05, 0.28);
      return;
    }

    // boss
    for (let i = 0; i < chord.length; i++) {
      this.pad(chord[i], t, 3.8, i === 0 ? 0.085 : 0.038, i < 2 ? 'sawtooth' : 'triangle');
    }
    this.pad(chord[0] / 2, t, 4.2, 0.08, 'sine');
    this.bass(chord[0], t, 3.5, 0.1);
    const ostinato = [0, 0, 2, 0, 1, 0, 2, 0, 0, 0, 2, 0, 3, 2, 1, 0, 0, 0, 2, 1];
    const step = 0.18;
    for (let i = 0; i < 20; i++) {
      this.pluck(chord[ostinato[i % ostinato.length] % chord.length] * 2, t + i * step, 0.14, i % 4 === 0 ? 0.034 : 0.024);
    }
    const kicks = [0, 0.4, 0.8, 1.2, 1.6, 2.0, 2.4, 2.8, 3.2];
    for (let i = 0; i < kicks.length; i++) this.kick(t + kicks[i], i % 2 === 0 ? 0.115 : 0.06);
    for (let i = 0; i < 9; i++) this.hat(t + i * 0.4 + 0.2, 0.032);
    this.metal(t, 0.075);
    this.metal(t + 1.8, 0.05);
    this.pluck(chord[3] * 4, t + 0.9, 0.42, 0.024);
    this.pluck(chord[2] * 4, t + 2.7, 0.42, 0.022);
    if (combat) {
      for (let i = 0; i < 18; i++) this.hat(t + i * 0.2 + 0.1, 0.018);
      this.bass(chord[0] * 2, t + 1.2, 0.8, 0.035);
      this.bass(chord[0] * 2, t + 3.0, 0.5, 0.03);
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
    f.Q.value = 0.6;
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
    f.frequency.setValueAtTime(1500, t);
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

  private bass(freq: number, t: number, dur: number, vol: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicBus) return;
    const o = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.value = freq;
    o2.type = 'sine';
    o2.frequency.value = freq / 2;
    f.type = 'lowpass';
    f.frequency.value = 260;
    f.Q.value = 1.2;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.08);
    g.gain.setValueAtTime(vol, t + Math.max(0.1, dur - 0.3));
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    o.connect(f);
    o2.connect(f);
    f.connect(g).connect(this.musicBus);
    o.start(t);
    o2.start(t);
    o.stop(t + dur + 0.04);
    o2.stop(t + dur + 0.04);
  }

  private musicNoise(t: number, dur: number, vol: number, type: BiquadFilterType, f0: number, f1: number, q = 1): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicBus || !this.noiseBuf) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(Math.max(30, f0), t);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.musicBus);
    src.start(t);
    src.stop(t + dur + 0.04);
  }

  private hat(t: number, vol: number): void {
    this.musicNoise(t, 0.045, vol, 'highpass', 7200, 5600);
  }

  private metal(t: number, vol: number): void {
    this.musicNoise(t, 0.2, vol, 'bandpass', 1600, 700, 4);
    this.musicNoise(t + 0.02, 0.12, vol * 0.5, 'highpass', 4200, 2600);
  }

  // ─────────────────────────── Атмосфера ───────────────────────────

  private rebuildAmbience(): void {
    const ctx = this.ctx;
    if (!ctx || !this.ambienceBus) return;
    const now = ctx.currentTime;
    for (const l of this.ambienceLayers) {
      l.gain.gain.cancelScheduledValues(now);
      l.gain.gain.setTargetAtTime(0.0001, now, 0.22);
      window.setTimeout(() => l.stop(), 900);
    }
    this.ambienceLayers = [];
    if (this.mood === 'none') return;
    this.nextAmbientEvent = now + 1.0 + Math.random() * 1.8;
    const start = now + 0.05;
    switch (this.mood) {
      case 'menu':
        this.noiseBed(0.4, 'lowpass', 165, 0.4, 0.5, 0.07, 0.32, 'brown', start);
        this.noiseBed(0.034, 'bandpass', 1500, 0.5, 0.4, 0.1, 0.55, 'white', start);
        this.oscBed('sawtooth', 55, 0.05, start, { filter: 'lowpass', f: 150, q: 0.7 });
        this.oscBed('sine', 27.5, 0.055, start);
        this.oscBed('sawtooth', 98, 0.013, start, { filter: 'bandpass', f: 430, q: 3.5, lfoAmp: 0.25, lfoRate: 5.2 });
        this.oscBed('triangle', 164.81, 0.011, start, { filter: 'lowpass', f: 420, lfoAmp: 0.45, lfoRate: 0.09 });
        break;
      case 'hub':
        this.noiseBed(0.42, 'lowpass', 178, 0.4, 0.5, 0.075, 0.34, 'brown', start);
        this.noiseBed(0.036, 'bandpass', 1700, 0.4, 0.5, 0.11, 0.45, 'white', start);
        this.oscBed('sawtooth', 110, 0.018, start, { filter: 'bandpass', f: 440, q: 4, lfoAmp: 0.28, lfoRate: 5.4 });
        this.oscBed('sawtooth', 46, 0.052, start, { filter: 'lowpass', f: 112, q: 0.8, lfoFilter: 0.3, lfoRate: 0.05 });
        this.oscBed('triangle', 110, 0.015, start, { filter: 'lowpass', f: 460, lfoAmp: 0.4, lfoRate: 0.08 });
        this.oscBed('sine', 164.81, 0.011, start, { lfoAmp: 0.45, lfoRate: 0.06 });
        break;
      case 'rift':
        this.noiseBed(0.34, 'bandpass', 240, 0.7, 0.4, 0.09, 0.55, 'brown', start);
        this.noiseBed(0.042, 'bandpass', 1200, 0.6, 0.4, 0.17, 0.7, 'white', start);
        this.oscBed('sawtooth', 41.2, 0.06, start, { filter: 'lowpass', f: 160, q: 1.1, lfoFilter: 0.35, lfoRate: 0.07, detune: 1.006 });
        this.oscBed('sawtooth', 82.4, 0.026, start, { filter: 'bandpass', f: 300, q: 2, lfoAmp: 0.35, lfoRate: 0.23 });
        this.oscBed('sine', 329.63, 0.014, start, { lfoAmp: 0.6, lfoRate: 0.07, detune: 1.004 });
        this.oscBed('sine', 311.13, 0.011, start, { lfoAmp: 0.5, lfoRate: 0.05 });
        break;
      case 'boss':
        this.noiseBed(0.4, 'lowpass', 130, 0.5, 0.4, 0.12, 0.25, 'brown', start);
        this.oscBed('sine', 36.71, 0.085, start, { lfoAmp: 0.35, lfoRate: 0.45 });
        this.oscBed('sawtooth', 73.42, 0.048, start, { filter: 'lowpass', f: 185, q: 1, lfoFilter: 0.3, lfoRate: 0.08, detune: 1.008 });
        this.oscBed('sawtooth', 110, 0.028, start, { filter: 'lowpass', f: 420, q: 1.4, lfoAmp: 0.3, lfoRate: 0.31, detune: 1.012 });
        this.oscBed('sawtooth', 155.56, 0.02, start, { filter: 'lowpass', f: 520, lfoAmp: 0.35, lfoRate: 0.19, detune: 1.006 });
        this.noiseBed(0.02, 'highpass', 2900, 0.5, 0.4, 0.6, 0.4, 'white', start);
        break;
    }
  }

  private addLayer(vol: number, fade: number): GainNode | null {
    const ctx = this.ctx;
    const bus = this.ambienceBus;
    if (!ctx || !bus) return null;
    const g = ctx.createGain();
    const t = ctx.currentTime;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + fade);
    g.connect(bus);
    return g;
  }

  private noiseBed(
    vol: number,
    type: BiquadFilterType,
    freq: number,
    q: number,
    lfoRate: number,
    lfoFilterDepth: number,
    fade: number,
    buffer: 'white' | 'brown',
    start: number,
  ): void {
    const ctx = this.ctx;
    const out = this.addLayer(vol, fade);
    if (!ctx || !out || !this.noiseBuf || !this.brownBuf) return;
    const src = ctx.createBufferSource();
    src.buffer = buffer === 'brown' ? this.brownBuf : this.noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    src.connect(f).connect(out);
    let lfo: OscillatorNode | null = null;
    if (lfoRate > 0 && lfoFilterDepth !== 0) {
      lfo = ctx.createOscillator();
      lfo.frequency.value = lfoRate;
      const d = ctx.createGain();
      d.gain.value = freq * lfoFilterDepth;
      lfo.connect(d).connect(f.frequency);
      lfo.start(start);
    }
    src.start(start);
    const l = lfo;
    this.ambienceLayers.push({
      gain: out,
      stop: () => {
        try {
          src.stop();
          l?.stop();
          src.disconnect();
          l?.disconnect();
          f.disconnect();
          out.disconnect();
        } catch {
          /* already stopped */
        }
      },
    });
  }

  private oscBed(
    type: OscillatorType,
    freq: number,
    vol: number,
    start: number,
    o: {
      filter?: BiquadFilterType;
      f?: number;
      q?: number;
      lfoRate?: number;
      lfoFilter?: number;
      lfoAmp?: number;
      detune?: number;
    } = {},
  ): void {
    const ctx = this.ctx;
    const out = this.addLayer(vol, 2.8);
    if (!ctx || !out) return;
    const t = start;
    const oscs: OscillatorNode[] = [];
    const make = (freqMul: number) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = freq * freqMul;
      oscs.push(osc);
      return osc;
    };
    const a = make(1);
    const b = o.detune !== undefined ? make(o.detune) : null;
    const amp = ctx.createGain();
    amp.gain.value = 1;
    a.connect(amp);
    b?.connect(amp);
    let last: AudioNode = amp;
    if (o.filter && o.f) {
      const f = ctx.createBiquadFilter();
      f.type = o.filter;
      f.frequency.value = o.f;
      f.Q.value = o.q ?? 0.8;
      last.connect(f);
      last = f;
      if (o.lfoRate && o.lfoFilter) {
        const lfo = ctx.createOscillator();
        lfo.frequency.value = o.lfoRate;
        const d = ctx.createGain();
        d.gain.value = o.f * o.lfoFilter;
        lfo.connect(d).connect(f.frequency);
        oscs.push(lfo);
      }
    }
    last.connect(out);
    if (o.lfoRate && o.lfoAmp) {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = o.lfoRate;
      const d = ctx.createGain();
      d.gain.value = o.lfoAmp;
      lfo.connect(d).connect(amp.gain);
      oscs.push(lfo);
    }
    for (const osc of oscs) osc.start(t);
    this.ambienceLayers.push({
      gain: out,
      stop: () => {
        try {
          for (const osc of oscs) osc.stop();
          for (const osc of oscs) osc.disconnect();
          amp.disconnect();
          out.disconnect();
        } catch {
          /* already stopped */
        }
      },
    });
  }

  private scheduleAmbience(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;

    if (this.lowHealth && this.mood !== 'none' && ctx.currentTime >= this.nextHeartbeat) {
      const t = ctx.currentTime + 0.02;
      this.playHeartbeat(t);
      this.nextHeartbeat = t + 0.95;
    }

    if (this.mood === 'none') return;
    if (this.nextAmbientEvent < ctx.currentTime - 0.5) this.nextAmbientEvent = ctx.currentTime + 0.4;
    while (this.nextAmbientEvent < ctx.currentTime + 0.35) {
      this.fireAmbientEvent(this.mood, this.nextAmbientEvent);
      this.nextAmbientEvent += this.ambientGap(this.mood);
    }
  }

  private ambientGap(mood: Mood): number {
    const jitter = Math.random();
    if (mood === 'menu') return 4.8 + jitter * 4.5;
    if (mood === 'hub') return 3.6 + jitter * 4.2;
    if (mood === 'rift') return (this.combatActive ? 2.2 : 3.2) + jitter * 3.4;
    if (mood === 'boss') return 2.0 + jitter * 2.8;
    return 5;
  }

  private fireAmbientEvent(mood: Mood, t: number): void {
    const pan = Math.random() * 1.4 - 0.7;
    if (mood === 'menu') {
      const pool = ['siren', 'train', 'neon', 'vent', 'drip', 'siren', 'clank'];
      this.playAmbientEvent(pool[Math.floor(Math.random() * pool.length)], t, pan);
    } else if (mood === 'hub') {
      const pool = ['clank', 'bark', 'neon', 'vent', 'train', 'drip', 'siren', 'clank'];
      this.playAmbientEvent(pool[Math.floor(Math.random() * pool.length)], t, pan);
    } else if (mood === 'rift') {
      const pool = ['growl', 'creak', 'surge', 'whisper', 'drip', 'growl', 'toll', 'surge'];
      this.playAmbientEvent(pool[Math.floor(Math.random() * pool.length)], t, pan);
    } else if (mood === 'boss') {
      const pool = ['bossGrowl', 'lava', 'surge', 'bossGrowl', 'lava'];
      this.playAmbientEvent(pool[Math.floor(Math.random() * pool.length)], t, pan);
    }
  }

  private playAmbientEvent(kind: string, t: number, pan: number): void {
    switch (kind) {
      case 'siren': {
        this.ambTone(t, 'triangle', 560, 760, 1.15, 0.034, { lowpass: 1100, attack: 0.28, pan });
        this.ambTone(t + 1.2, 'triangle', 760, 520, 1.5, 0.03, { lowpass: 1100, attack: 0.22, pan });
        this.ambTone(t + 1.2, 'sine', 1520, 1040, 1.5, 0.012, { attack: 0.3, pan });
        break;
      }
      case 'train': {
        this.ambNoise(t, 3.6, 0.15, 'lowpass', 120, 70, { buffer: 'brown', attack: 1.15, pan: pan * 0.5 });
        for (let i = 0; i < 5; i++) {
          this.ambNoise(t + 1.1 + i * 0.36, 0.14, 0.05, 'bandpass', 720, 300, { q: 2, pan: pan * 0.5 });
          this.ambTone(t + 1.1 + i * 0.36, 'sine', 95, 62, 0.1, 0.045, { attack: 0.01, pan: pan * 0.5 });
        }
        break;
      }
      case 'clank': {
        this.ambTone(t, 'triangle', 280, 160, 0.22, 0.05, { pan });
        this.ambTone(t + 0.03, 'triangle', 1290, 1230, 0.38, 0.02, { pan });
        this.ambNoise(t, 0.12, 0.035, 'bandpass', 1600, 700, { q: 3, pan });
        break;
      }
      case 'bark': {
        this.ambTone(t, 'sawtooth', 330, 180, 0.14, 0.035, { lowpass: 700, attack: 0.015, pan });
        this.ambTone(t + 0.2, 'sawtooth', 290, 150, 0.17, 0.03, { lowpass: 700, attack: 0.015, pan });
        this.ambNoise(t, 0.2, 0.022, 'bandpass', 500, 260, { q: 1.5, pan });
        break;
      }
      case 'neon': {
        this.ambNoise(t, 0.09, 0.03, 'highpass', 3200, 2000, { pan });
        this.ambTone(t, 'square', 120, 118, 0.11, 0.016, { lowpass: 800, attack: 0.005, pan });
        this.ambNoise(t + 0.14, 0.06, 0.02, 'highpass', 3600, 2400, { pan });
        break;
      }
      case 'drip': {
        this.ambTone(t, 'sine', 1600, 760, 0.09, 0.032, { attack: 0.004, pan });
        this.ambTone(t + 0.2, 'sine', 1350, 650, 0.08, 0.022, { attack: 0.004, pan: pan * 0.6 });
        break;
      }
      case 'vent': {
        this.ambNoise(t, 1.7, 0.04, 'bandpass', 2200, 1600, { q: 0.6, attack: 0.55, pan });
        break;
      }
      case 'growl': {
        this.ambTone(t, 'sawtooth', 85, 52, 1.35, 0.05, { lowpass: 320, attack: 0.36, pan });
        this.ambTone(t + 0.06, 'sawtooth', 89, 55, 1.15, 0.033, { lowpass: 300, attack: 0.32, pan });
        this.ambNoise(t, 0.95, 0.03, 'lowpass', 260, 140, { attack: 0.32, pan });
        break;
      }
      case 'creak': {
        this.ambTone(t, 'sawtooth', 240, 170, 1.0, 0.022, { lowpass: 750, attack: 0.25, pan });
        this.ambTone(t + 0.05, 'sawtooth', 244, 173, 1.0, 0.018, { lowpass: 750, attack: 0.3, pan });
        this.ambNoise(t + 0.1, 0.5, 0.02, 'bandpass', 480, 520, { q: 4, attack: 0.25, pan });
        break;
      }
      case 'surge': {
        this.ambNoise(t, 0.9, 0.05, 'bandpass', 350, 3200, { q: 1.2, attack: 0.34, pan });
        this.ambTone(t, 'sine', 70, 140, 0.9, 0.042, { attack: 0.3, pan });
        this.ambTone(t + 0.1, 'sine', 1500, 2400, 0.6, 0.018, { attack: 0.22, pan });
        break;
      }
      case 'whisper': {
        this.ambNoise(t, 1.4, 0.03, 'bandpass', 850, 1350, { q: 3, attack: 0.5, pan });
        this.ambNoise(t + 0.7, 0.8, 0.021, 'bandpass', 1300, 700, { q: 3, attack: 0.35, pan: -pan * 0.7 });
        break;
      }
      case 'toll': {
        this.ambTone(t, 'sine', 98, 94, 2.6, 0.05, { attack: 0.02, pan });
        this.ambTone(t, 'sine', 196.5, 190, 1.7, 0.026, { attack: 0.02, pan });
        this.ambTone(t, 'sine', 294, 286, 1.2, 0.013, { attack: 0.02, pan });
        break;
      }
      case 'lava': {
        this.ambTone(t, 'sine', 120, 58, 0.22, 0.042, { attack: 0.03, pan });
        this.ambNoise(t, 0.18, 0.026, 'bandpass', 380, 150, { q: 1, pan });
        this.ambTone(t + 0.28, 'sine', 96, 50, 0.2, 0.034, { attack: 0.03, pan: pan * 0.7 });
        this.ambTone(t + 0.62, 'sine', 135, 65, 0.16, 0.024, { attack: 0.025, pan: pan * 0.5 });
        break;
      }
      case 'bossGrowl': {
        this.ambTone(t, 'sawtooth', 68, 44, 1.7, 0.065, { lowpass: 240, attack: 0.42, pan });
        this.ambTone(t + 0.08, 'sawtooth', 102, 66, 1.45, 0.04, { lowpass: 300, attack: 0.36, pan });
        this.ambNoise(t, 1.25, 0.038, 'lowpass', 220, 100, { attack: 0.36, pan });
        break;
      }
    }
  }

  private ambTone(
    t: number,
    type: OscillatorType,
    f0: number,
    f1: number,
    dur: number,
    vol: number,
    o: { pan?: number; attack?: number; lowpass?: number } = {},
  ): void {
    const ctx = this.ctx;
    const bus = this.ambienceBus;
    if (!ctx || !bus) return;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, f0), t);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    let node: AudioNode = osc;
    if (o.lowpass) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = o.lowpass;
      node.connect(f);
      node = f;
    }
    const g = ctx.createGain();
    const atk = Math.min(dur * 0.5, Math.max(0.005, o.attack ?? 0.08));
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    node.connect(g);
    this.routeNode(g, bus, o.pan ?? 0);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  private ambNoise(
    t: number,
    dur: number,
    vol: number,
    type: BiquadFilterType,
    f0: number,
    f1: number,
    o: { q?: number; attack?: number; buffer?: 'white' | 'brown'; pan?: number } = {},
  ): void {
    const ctx = this.ctx;
    const bus = this.ambienceBus;
    if (!ctx || !bus || !this.noiseBuf || !this.brownBuf) return;
    const src = ctx.createBufferSource();
    src.buffer = o.buffer === 'brown' ? this.brownBuf : this.noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = o.q ?? 1;
    f.frequency.setValueAtTime(Math.max(30, f0), t);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = ctx.createGain();
    const atk = Math.min(dur * 0.6, Math.max(0.01, o.attack ?? 0.08));
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g);
    this.routeNode(g, bus, o.pan ?? 0);
    src.start(t);
    src.stop(t + dur + 0.04);
  }

  private playHeartbeat(t: number): void {
    for (const [delay, f0, f1, dur, vol] of [
      [0, 64, 38, 0.13, 0.2],
      [0.18, 52, 32, 0.16, 0.14],
    ] as [number, number, number, number, number][]) {
      this.rawTone(this.sfxBus, t + delay, 'sine', f0, f1, dur, vol, 0, { lowpass: 140 });
    }
  }

  // ─────────────────────────── Низкоуровневые хелперы ───────────────────────────

  private routeNode(node: AudioNode, dest: AudioNode, pan: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (Math.abs(pan) > 0.02 && typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      node.connect(p);
      p.connect(dest);
    } else {
      node.connect(dest);
    }
  }

  /** Тон с явным временем/панорамой (для сердцебиения и внутренних слоёв). */
  private rawTone(
    bus: AudioNode | null,
    t: number,
    type: OscillatorType,
    f0: number,
    f1: number,
    dur: number,
    vol: number,
    pan = 0,
    o: { lowpass?: number; attack?: number } = {},
  ): void {
    const ctx = this.ctx;
    if (!ctx || !bus) return;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, f0), t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    let node: AudioNode = osc;
    if (o.lowpass) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = o.lowpass;
      node.connect(f);
      node = f;
    }
    const g = ctx.createGain();
    const atk = Math.min(dur * 0.5, o.attack ?? 0.012);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    node.connect(g);
    this.routeNode(g, bus, pan);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  private tone(
    type: OscillatorType,
    f0: number,
    f1: number,
    dur: number,
    vol: number,
    delay = 0,
    filter?: ToneFilter,
    attack = 0.012,
  ): void {
    const ctx = this.ctx;
    const bus = this.sfxBus;
    if (!ctx || !bus) return;
    const t = ctx.currentTime + this.sfxDelay + delay;
    const rate = this.sfxRate;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, f0 * rate), t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1 * rate), t + dur);
    let node: AudioNode = osc;
    if (filter) {
      const f = ctx.createBiquadFilter();
      f.type = filter.type;
      f.Q.value = filter.q ?? 1;
      f.frequency.setValueAtTime(Math.max(30, filter.f * rate), t);
      if (filter.f1 !== undefined) f.frequency.exponentialRampToValueAtTime(Math.max(30, filter.f1 * rate), t + dur);
      node.connect(f);
      node = f;
    }
    const g = ctx.createGain();
    const v = Math.max(0.0002, vol * this.sfxVol);
    const atk = Math.min(dur * 0.6, attack);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    node.connect(g);
    this.routeNode(g, bus, this.sfxPan);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  private noise(
    dur: number,
    vol: number,
    f0: number,
    f1: number,
    type: BiquadFilterType = 'lowpass',
    delay = 0,
    opts: NoiseOpts & { filter2?: BiquadFilterType; f2?: number } = {},
  ): void {
    const ctx = this.ctx;
    const bus = this.sfxBus;
    if (!ctx || !bus || !this.noiseBuf || !this.brownBuf) return;
    const t = ctx.currentTime + this.sfxDelay + delay;
    const rate = this.sfxRate;
    const src = ctx.createBufferSource();
    src.buffer = opts.buffer === 'brown' ? this.brownBuf : this.noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = opts.q ?? 1;
    f.frequency.setValueAtTime(Math.max(30, f0 * rate), t);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, f1 * rate), t + dur);
    let node: AudioNode = src;
    node.connect(f);
    node = f;
    if (opts.filter2 && opts.f2) {
      const f2 = ctx.createBiquadFilter();
      f2.type = opts.filter2;
      f2.frequency.value = opts.f2 * rate;
      node.connect(f2);
      node = f2;
    }
    const g = ctx.createGain();
    const v = Math.max(0.0002, vol * this.sfxVol);
    const atk = Math.min(dur * 0.55, opts.attack ?? 0.012);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    node.connect(g);
    this.routeNode(g, bus, opts.pan ?? this.sfxPan);
    src.start(t);
    src.stop(t + dur + 0.04);
  }

  // ─────────────────────────── SFX ───────────────────────────

  play(name: SfxName, opts: SfxOpts = {}): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const gap = MIN_GAP[name] ?? 0.02;
    const last = this.lastPlayed[name];
    if (last !== undefined && now - last < gap) return;
    this.lastPlayed[name] = now;

    this.sfxVol = opts.vol ?? 1;
    this.sfxPan = opts.pan ?? 0;
    this.sfxDelay = opts.delay ?? 0;
    this.sfxVariant = opts.variant ?? 0;
    let rate = opts.rate ?? 1;
    const jitter = JITTER[name];
    if (jitter) rate *= 1 + (Math.random() * 2 - 1) * jitter;
    this.sfxRate = rate;
    const v = this.sfxVariant;

    switch (name) {
      // ── UI / предметы ──
      case 'ui':
        this.tone('sine', 760, 620, 0.055, 0.06);
        this.tone('triangle', 1420, 1320, 0.035, 0.026, 0.01);
        break;
      case 'uiOpen':
        this.noise(0.11, 0.045, 1700, 900, 'bandpass', 0, { q: 1.2 });
        this.tone('sine', 420, 660, 0.11, 0.05);
        break;
      case 'uiClose':
        this.noise(0.09, 0.04, 1500, 700, 'bandpass', 0, { q: 1.2 });
        this.tone('sine', 620, 380, 0.1, 0.05);
        break;
      case 'equip':
        this.noise(0.085, 0.13, 1850, 900, 'bandpass', 0, { q: 2 });
        this.tone('triangle', 520, 720, 0.08, 0.07);
        this.tone('square', 1600, 1250, 0.05, 0.028, 0.02);
        break;
      case 'shopBuy':
        this.tone('triangle', 780, 1180, 0.09, 0.07);
        this.tone('triangle', 1180, 1560, 0.09, 0.056, 0.06);
        this.noise(0.06, 0.035, 4200, 2800, 'highpass', 0.04);
        break;
      case 'shopSell':
        this.tone('triangle', 1180, 880, 0.09, 0.065);
        this.tone('triangle', 880, 660, 0.11, 0.05, 0.06);
        this.noise(0.05, 0.028, 3800, 2400, 'highpass', 0.04);
        break;
      case 'stash':
        this.noise(0.12, 0.1, 920, 380, 'bandpass', 0, { q: 1.6 });
        this.tone('sine', 300, 210, 0.11, 0.07);
        this.tone('triangle', 640, 520, 0.07, 0.03, 0.03);
        break;
      case 'pickup': {
        const base = [760, 760, 840, 980, 1040][Math.min(4, Math.max(0, v))];
        this.tone('sine', base, base * 1.5, 0.1, 0.1);
        this.tone('triangle', base * 1.5, base * 2, 0.1, 0.055, 0.045);
        this.tone('sine', base * 3, base * 3.2, 0.12, 0.022, 0.07);
        if (v >= 3) {
          this.tone('triangle', base * 2.5, base * 3, 0.35, 0.04, 0.09);
          this.noise(0.3, 0.022, 5200, 3600, 'highpass', 0.05);
        }
        break;
      }
      case 'gold':
        this.tone('square', 1180, 1560, 0.055, 0.045);
        this.tone('square', 1480, 1880, 0.065, 0.04, 0.055);
        this.noise(0.045, 0.026, 4600, 3600, 'highpass', 0.02);
        break;
      case 'dropLegendary':
        [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
          this.tone('triangle', f, f * 1.01, 0.7, 0.065, i * 0.07);
          this.tone('sine', f * 2, f * 2, 0.5, 0.025, i * 0.07 + 0.02);
        });
        this.tone('sine', 84, 44, 0.45, 0.13);
        this.noise(0.85, 0.032, 4200, 3000, 'highpass', 0.06, { attack: 0.2 });
        break;
      case 'deny':
        this.tone('square', 145, 105, 0.12, 0.1, 0, { type: 'lowpass', f: 700 });
        this.tone('square', 112, 82, 0.14, 0.085, 0.1, { type: 'lowpass', f: 600 });
        break;

      // ── Ближний бой / движение ──
      case 'swing':
        this.noise(0.17, 0.16, 1300, 280, 'bandpass', 0, { q: 1.1 });
        this.noise(0.11, 0.05, 480, 190, 'lowpass');
        break;
      case 'swingHeavy':
        this.noise(0.24, 0.22, 820, 170, 'bandpass', 0, { q: 0.9 });
        this.noise(0.16, 0.09, 260, 90, 'lowpass');
        this.tone('sine', 105, 55, 0.14, 0.1);
        break;
      case 'execute':
        this.noise(0.28, 0.24, 700, 150, 'bandpass', 0, { q: 0.8 });
        this.noise(0.2, 0.12, 240, 80, 'lowpass', 0.02);
        this.tone('sawtooth', 150, 42, 0.24, 0.16, 0.04, { type: 'lowpass', f: 500 });
        this.noise(0.1, 0.08, 3200, 1200, 'highpass', 0.05);
        break;
      case 'whirl':
        this.noise(0.34, 0.18, 1500, 260, 'bandpass', 0, { q: 1.4 });
        this.noise(0.22, 0.09, 600, 200, 'bandpass', 0.13, { q: 1.2 });
        this.tone('triangle', 280, 520, 0.2, 0.05, 0.05);
        break;
      case 'slam':
        this.noise(0.38, 0.32, 900, 90, 'lowpass', 0, { q: 0.8 });
        this.tone('sine', 112, 30, 0.38, 0.36);
        this.noise(0.18, 0.13, 2600, 800, 'highpass', 0.03);
        break;
      case 'dash':
        this.noise(0.22, 0.17, 2200, 400, 'bandpass', 0, { q: 1.2 });
        this.tone('sawtooth', 180, 420, 0.14, 0.055, 0, { type: 'lowpass', f: 900 });
        break;
      case 'evade':
        this.noise(0.17, 0.12, 1600, 380, 'bandpass', 0, { q: 1 });
        this.noise(0.12, 0.07, 520, 220, 'lowpass', 0.02);
        break;
      case 'blink':
        this.tone('sine', 1300, 180, 0.16, 0.11);
        this.tone('triangle', 650, 1900, 0.1, 0.05, 0.02);
        this.noise(0.16, 0.09, 3200, 700, 'bandpass', 0.03, { q: 2 });
        break;
      case 'hit':
        this.noise(0.11, 0.27, 750, 150, 'lowpass', 0, { q: 0.8 });
        this.tone('sine', 155, 52, 0.12, 0.22);
        this.noise(0.045, 0.075, 2500, 900, 'bandpass', 0, { q: 2 });
        break;
      case 'crit':
        this.tone('triangle', 880, 1520, 0.12, 0.12);
        this.noise(0.14, 0.24, 1750, 380, 'bandpass', 0, { q: 1.2 });
        this.tone('sine', 190, 55, 0.16, 0.26);
        this.tone('sine', 2100, 1400, 0.18, 0.045, 0.02);
        break;

      // ── Стрельба / магия ──
      case 'shoot':
        this.tone('sawtooth', 240, 90, 0.08, 0.08, 0, { type: 'lowpass', f: 1200 });
        this.noise(0.09, 0.17, 1900, 520, 'bandpass', 0, { q: 0.8 });
        this.noise(0.035, 0.08, 3600, 1800, 'highpass');
        break;
      case 'shotgun':
        this.noise(0.24, 0.28, 1400, 170, 'lowpass', 0, { q: 0.7 });
        this.tone('sine', 135, 42, 0.2, 0.28);
        this.noise(0.13, 0.13, 3200, 900, 'highpass', 0.02);
        this.noise(0.1, 0.09, 1800, 600, 'bandpass', 0.32, { q: 0.8 });
        break;
      case 'bolt':
        this.tone('sawtooth', 340, 95, 0.17, 0.1, 0, { type: 'bandpass', f: 700, q: 1.2 });
        this.tone('sine', 520, 240, 0.1, 0.05);
        this.noise(0.06, 0.04, 2200, 3000, 'highpass');
        break;
      case 'orb':
        this.tone('sine', 230, 108, 0.25, 0.1);
        this.tone('triangle', 455, 220, 0.21, 0.06, 0.02);
        this.noise(0.19, 0.05, 650, 280, 'bandpass', 0, { q: 2 });
        break;
      case 'wave':
        this.tone('triangle', 520, 880, 0.25, 0.095);
        this.tone('sine', 880, 440, 0.21, 0.05, 0.02);
        this.noise(0.2, 0.055, 1400, 3200, 'bandpass', 0, { q: 1.4 });
        break;
      case 'frost':
        this.noise(0.45, 0.15, 4200, 1400, 'bandpass', 0, { q: 2.2 });
        this.tone('sine', 1250, 780, 0.3, 0.065);
        this.tone('triangle', 1870, 1230, 0.25, 0.038, 0.03);
        this.tone('sine', 2400, 3200, 0.18, 0.032, 0.06);
        break;
      case 'explosion':
        this.noise(0.55, 0.47, 1000, 55, 'lowpass', 0, { q: 0.8 });
        this.noise(0.65, 0.28, 280, 45, 'lowpass', 0, { buffer: 'brown' });
        this.tone('sine', 135, 30, 0.55, 0.4);
        this.noise(0.18, 0.15, 2800, 900, 'highpass', 0.02);
        break;
      case 'nova':
        this.noise(0.34, 0.22, 900, 3000, 'bandpass', 0, { q: 1 });
        this.tone('sine', 240, 80, 0.35, 0.19);
        this.tone('triangle', 660, 1320, 0.28, 0.055, 0.03);
        break;
      case 'meteorWarn':
        this.tone('triangle', 700, 240, 0.7, 0.05, 0.02);
        this.tone('sawtooth', 62, 95, 0.8, 0.07, 0, { type: 'lowpass', f: 260 });
        this.noise(0.85, 0.07, 380, 950, 'bandpass', 0, { q: 1.6, attack: 0.3 });
        break;
      case 'meteorImpact':
        this.noise(0.65, 0.5, 1300, 50, 'lowpass', 0, { q: 0.7 });
        this.noise(0.75, 0.28, 260, 40, 'lowpass', 0, { buffer: 'brown' });
        this.tone('sine', 150, 28, 0.6, 0.42);
        this.tone('sawtooth', 190, 32, 0.36, 0.24, 0.02, { type: 'lowpass', f: 600 });
        this.noise(0.24, 0.16, 1800, 350, 'highpass', 0.03);
        break;
      case 'mineArm':
        for (let i = 0; i < 3; i++) this.tone('square', i === 2 ? 1320 : 880, i === 2 ? 1320 : 880, 0.06, 0.05, i * 0.11, { type: 'lowpass', f: 2600 });
        this.noise(0.06, 0.035, 1500, 900, 'bandpass', 0.02, { q: 3 });
        break;
      case 'mineBlast':
        this.noise(0.3, 0.34, 1900, 250, 'bandpass', 0, { q: 0.8 });
        this.tone('sawtooth', 300, 40, 0.26, 0.24, 0, { type: 'lowpass', f: 700 });
        this.tone('sine', 120, 34, 0.36, 0.28);
        this.noise(0.12, 0.16, 3200, 1100, 'highpass', 0.02);
        break;
      case 'rainWarn':
        this.tone('sine', 900, 1400, 0.22, 0.055);
        this.tone('sine', 1350, 1750, 0.18, 0.04, 0.1);
        this.noise(0.42, 0.075, 2400, 3600, 'highpass', 0, { attack: 0.15 });
        break;
      case 'rainBlast':
        this.noise(0.55, 0.36, 1100, 80, 'lowpass', 0, { q: 0.8 });
        this.tone('sine', 160, 45, 0.34, 0.24);
        for (let i = 0; i < 5; i++) {
          this.noise(0.11, 0.12, 950, 320, 'bandpass', 0.04 + i * 0.07, { q: 0.9 });
        }
        break;
      case 'bellWarn':
        this.tone('sine', 1320, 1310, 0.55, 0.06, 0, undefined, 0.01);
        this.tone('sine', 1980, 1960, 0.4, 0.032, 0.02);
        break;
      case 'bellToll':
        [1, 2.02, 2.74, 4.07, 5.4].forEach((m, i) => {
          const f = 196 * m;
          this.tone('sine', f, f * 0.998, [2.4, 1.8, 1.4, 1.0, 0.7][i], [0.19, 0.11, 0.075, 0.045, 0.028][i], 0, undefined, 0.014);
        });
        this.noise(0.07, 0.11, 2400, 900, 'bandpass', 0, { q: 1.5 });
        break;
      case 'buff':
        this.tone('triangle', 440, 660, 0.18, 0.07);
        this.tone('sine', 660, 990, 0.22, 0.055, 0.045);
        this.noise(0.2, 0.038, 800, 2400, 'bandpass', 0.02, { q: 1.2 });
        break;
      case 'shield':
        this.tone('sine', 220, 330, 0.3, 0.095);
        this.tone('triangle', 660, 1320, 0.35, 0.065, 0.03);
        this.noise(0.32, 0.075, 2400, 800, 'bandpass', 0, { q: 3 });
        this.tone('sine', 1320, 990, 0.4, 0.045, 0.09);
        break;
      case 'vanish':
        this.noise(0.3, 0.13, 1800, 300, 'bandpass', 0, { q: 1.5 });
        this.tone('sine', 720, 120, 0.26, 0.075);
        this.tone('triangle', 320, 1400, 0.16, 0.035, 0.05);
        break;
      case 'lightning':
        this.noise(0.25, 0.25, 5200, 1500, 'highpass');
        this.tone('sawtooth', 900, 220, 0.15, 0.075, 0, { type: 'bandpass', f: 1600, q: 1.5 });
        this.tone('sawtooth', 1400, 400, 0.09, 0.055, 0.055, { type: 'bandpass', f: 2200, q: 1.5 });
        break;
      case 'vortex':
        this.noise(0.5, 0.13, 180, 950, 'bandpass', 0, { q: 1.1, attack: 0.2 });
        this.tone('sine', 90, 185, 0.45, 0.085, 0, undefined, 0.16);
        this.tone('triangle', 180, 420, 0.3, 0.045, 0.08);
        break;
      case 'arcaneShot':
        this.tone('triangle', 880, 1760, 0.16, 0.065, 0, undefined, 0.02);
        this.tone('sine', 1760, 1320, 0.12, 0.04, 0.03);
        this.noise(0.14, 0.055, 2400, 900, 'bandpass', 0, { q: 2 });
        break;
      case 'plague':
        this.noise(0.25, 0.15, 420, 170, 'bandpass', 0, { q: 2, attack: 0.04 });
        this.tone('sawtooth', 160, 72, 0.28, 0.065, 0, { type: 'lowpass', f: 520 });
        this.noise(0.12, 0.05, 210, 95, 'lowpass', 0.04);
        break;
      case 'stomp':
        this.tone('sine', 92, 30, 0.5, 0.38);
        this.noise(0.35, 0.3, 220, 55, 'lowpass', 0, { q: 0.8 });
        this.noise(0.18, 0.11, 900, 200, 'bandpass', 0.02, { q: 1 });
        break;
      case 'shatter':
        this.noise(0.2, 0.21, 3200, 900, 'highpass');
        [2100, 2800, 3400].forEach((f, i) => this.tone('triangle', f, f * 0.9, 0.14, 0.04, i * 0.025));
        break;

      // ── Игрок ──
      case 'potion':
        this.tone('sine', 280, 620, 0.22, 0.105);
        this.tone('sine', 480, 940, 0.18, 0.075, 0.12);
        this.noise(0.16, 0.038, 500, 1400, 'bandpass', 0.02, { q: 2, attack: 0.05 });
        this.tone('sine', 165, 90, 0.13, 0.075, 0.25);
        break;
      case 'heal':
        this.tone('sine', 440, 660, 0.4, 0.075);
        this.tone('sine', 554, 830, 0.36, 0.055, 0.06);
        this.tone('triangle', 660, 990, 0.42, 0.045, 0.11);
        this.noise(0.42, 0.035, 2800, 4200, 'highpass', 0.05, { attack: 0.15 });
        break;
      case 'levelup':
        [261.63, 392, 523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
          this.tone(i < 2 ? 'triangle' : 'sine', f, f * 1.005, 0.42, 0.075, i * 0.09);
        });
        this.tone('sine', 65, 40, 0.55, 0.16, 0.05);
        this.noise(0.8, 0.04, 3600, 5200, 'highpass', 0.1, { attack: 0.3 });
        break;
      case 'quest':
        [392, 523.25, 659.25, 783.99].forEach((f, i) => this.tone('triangle', f, f * 1.02, 0.28, 0.085, i * 0.11));
        this.tone('sine', 1046.5, 1046.5, 0.5, 0.05, 0.44);
        this.noise(0.5, 0.03, 3200, 4600, 'highpass', 0.1, { attack: 0.2 });
        break;
      case 'questProgress':
        this.tone('triangle', 660, 660, 0.1, 0.05);
        this.tone('triangle', 880, 880, 0.16, 0.045, 0.08);
        break;
      case 'playerHurt':
        this.noise(0.14, 0.24, 900, 200, 'lowpass', 0, { q: 0.8 });
        this.tone('sawtooth', 220, 90, 0.14, 0.13, 0, { type: 'lowpass', f: 700 });
        this.tone('sine', 140, 60, 0.16, 0.12);
        break;
      case 'step':
        if (v === 1) {
          this.noise(0.075, 0.07, 380, 160, 'bandpass', 0, { q: 1.2 });
          this.tone('sine', 86, 52, 0.06, 0.06);
          this.noise(0.04, 0.018, 1800, 1000, 'bandpass', 0.01, { q: 2 });
        } else {
          this.noise(0.065, 0.055, 480, 220, 'bandpass', 0, { q: 1 });
          this.tone('sine', 98, 62, 0.05, 0.042);
          this.noise(0.035, 0.014, 1900, 1100, 'bandpass', 0.008, { q: 2 });
        }
        break;
      case 'stepHeavy':
        this.tone('sine', 72, 36, 0.16, 0.18);
        this.noise(0.14, 0.13, 350, 85, 'lowpass', 0, { q: 0.8 });
        this.noise(0.09, 0.045, 950, 320, 'bandpass', 0.01, { q: 2 });
        break;
      case 'death':
        this.tone('sawtooth', 260, 35, 0.9, 0.22, 0, { type: 'lowpass', f: 600 });
        this.tone('sine', 110, 28, 1.0, 0.19);
        this.noise(0.7, 0.25, 420, 55, 'lowpass');
        this.tone('sine', 196, 190, 1.4, 0.04, 0.15);
        break;

      // ── Враги ──
      case 'enemyDeath':
        if (v === 1) {
          this.tone('sawtooth', 540, 170, 0.2, 0.1, 0, { type: 'lowpass', f: 1200 });
          this.tone('triangle', 720, 230, 0.14, 0.06, 0.02);
          this.noise(0.16, 0.085, 1200, 380, 'bandpass', 0, { q: 1.5 });
        } else if (v === 2) {
          this.tone('sawtooth', 110, 35, 0.45, 0.2, 0, { type: 'lowpass', f: 420 });
          this.noise(0.4, 0.23, 500, 60, 'lowpass');
          this.tone('sine', 88, 34, 0.3, 0.2, 0.04);
        } else {
          this.tone('square', 190, 55, 0.2, 0.105, 0, { type: 'lowpass', f: 650 });
          this.noise(0.2, 0.16, 800, 120, 'lowpass');
          this.noise(0.12, 0.08, 1200, 300, 'bandpass', 0.02, { q: 1.5 });
          this.tone('sawtooth', 260, 90, 0.16, 0.05, 0.05, { type: 'lowpass', f: 600 });
        }
        break;
      case 'bossDeath':
        this.tone('sawtooth', 95, 26, 1.8, 0.28, 0, { type: 'lowpass', f: 420 });
        this.tone('sawtooth', 142, 42, 1.4, 0.16, 0.06, { type: 'lowpass', f: 520 });
        this.noise(1.6, 0.32, 620, 45, 'lowpass');
        this.tone('sine', 98, 92, 2.6, 0.07, 0.2);
        this.tone('sine', 196, 184, 1.9, 0.035, 0.22);
        this.tone('sine', 58, 28, 1.2, 0.3, 0.45);
        this.noise(0.9, 0.25, 900, 60, 'lowpass', 0.65);
        break;
      case 'enemyAlert':
        if (v === 1) {
          this.tone('sawtooth', 520, 190, 0.085, 0.1, 0, { type: 'lowpass', f: 1100 });
          this.tone('sawtooth', 430, 150, 0.11, 0.085, 0.11, { type: 'lowpass', f: 1000 });
          this.noise(0.12, 0.05, 700, 350, 'bandpass', 0.02, { q: 1.5 });
        } else if (v === 2) {
          this.tone('sawtooth', 98, 58, 0.55, 0.14, 0, { type: 'lowpass', f: 360 });
          this.noise(0.42, 0.075, 380, 160, 'lowpass', 0.02);
        } else {
          this.tone('sawtooth', 170, 96, 0.32, 0.085, 0, { type: 'lowpass', f: 520 });
          this.tone('sawtooth', 212, 122, 0.26, 0.05, 0.06, { type: 'lowpass', f: 640 });
          this.noise(0.25, 0.06, 620, 280, 'bandpass', 0, { q: 1.2 });
        }
        break;
      case 'enemyWindup':
        if (v === 1) {
          this.tone('sine', 520, 1500, 0.3, 0.05, 0, undefined, 0.18);
          this.noise(0.3, 0.035, 1800, 3200, 'bandpass', 0, { q: 2, attack: 0.18 });
        } else if (v === 2) {
          this.tone('sawtooth', 85, 185, 0.5, 0.085, 0, { type: 'lowpass', f: 500, f1: 1200 }, 0.12);
          this.tone('sine', 660, 660, 0.08, 0.045, 0.12);
          this.tone('sine', 660, 660, 0.08, 0.045, 0.28);
          this.noise(0.42, 0.045, 500, 1900, 'bandpass', 0, { q: 1.4, attack: 0.3 });
        } else {
          this.noise(0.24, 0.045, 520, 250, 'lowpass', 0, { attack: 0.12 });
          this.tone('sawtooth', 140, 96, 0.22, 0.038, 0, { type: 'lowpass', f: 420 }, 0.1);
        }
        break;
      case 'enemyShoot':
        if (v === 1) {
          this.tone('sawtooth', 260, 80, 0.18, 0.11, 0, { type: 'lowpass', f: 900 });
          this.noise(0.16, 0.12, 1400, 450, 'bandpass', 0, { q: 1 });
        } else {
          this.tone('sawtooth', 480, 160, 0.1, 0.075, 0, { type: 'lowpass', f: 1400 });
          this.noise(0.09, 0.1, 2000, 600, 'bandpass', 0, { q: 1.2 });
        }
        break;
      case 'roar':
        this.tone('sawtooth', 72, 44, 1.2, 0.27, 0, { type: 'lowpass', f: 420 });
        this.tone('sawtooth', 112, 60, 1.0, 0.16, 0.05, { type: 'lowpass', f: 520 });
        this.tone('sawtooth', 146, 76, 0.9, 0.075, 0.1, { type: 'lowpass', f: 640 });
        this.noise(1.0, 0.25, 320, 90, 'lowpass');
        this.noise(0.6, 0.085, 700, 300, 'bandpass', 0.08, { q: 1.2 });
        this.tone('sine', 58, 34, 1.1, 0.15);
        break;
      case 'bossPhase':
        this.tone('sawtooth', 60, 35, 0.9, 0.27, 0, { type: 'lowpass', f: 360 });
        this.tone('sawtooth', 140, 260, 0.55, 0.11, 0.06, { type: 'bandpass', f: 700, q: 1.4 });
        this.noise(0.7, 0.14, 450, 1900, 'bandpass', 0, { q: 1, attack: 0.25 });
        this.tone('sine', 48, 30, 1.0, 0.2, 0.15);
        break;
      case 'portal':
        this.tone('sawtooth', 80, 520, 0.9, 0.11, 0, { type: 'lowpass', f: 900, f1: 2400 });
        this.noise(0.9, 0.15, 300, 3200, 'bandpass', 0, { q: 1.1, attack: 0.15 });
        this.tone('sine', 55, 110, 1.3, 0.09, 0.05);
        break;
      case 'portalEnter':
        this.noise(1.1, 0.19, 200, 2000, 'bandpass', 0, { q: 0.9, attack: 0.5 });
        this.tone('sine', 90, 720, 0.95, 0.1, 0, undefined, 0.3);
        this.tone('triangle', 293.66, 587.33, 0.9, 0.05, 0.15, undefined, 0.35);
        this.tone('sine', 880, 1320, 0.5, 0.03, 0.45);
        break;
      default:
        this.tone('sine', 440, 440, 0.05, 0.04);
        break;
    }
  }
}
