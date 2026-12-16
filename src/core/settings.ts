export type Quality = 'low' | 'medium' | 'high';

export interface Settings {
  masterVolume: number;
  musicVolume: number;
  sfxVolume: number;
  quality: Quality;
  screenShake: boolean;
  damageNumbers: boolean;
  showFps: boolean;
  touchControls: 'auto' | 'on' | 'off';
}

const KEY = 'riftline_settings_v1';

export const DEFAULT_SETTINGS: Settings = {
  masterVolume: 0.8,
  musicVolume: 0.55,
  sfxVolume: 0.8,
  quality: 'high',
  screenShake: true,
  damageNumbers: true,
  showFps: false,
  touchControls: 'auto',
};

export class SettingsStore {
  value: Settings = { ...DEFAULT_SETTINGS };
  private listeners = new Set<() => void>();

  constructor() {
    this.load();
  }

  load(): void {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<Settings>;
        if (parsed && typeof parsed === 'object') {
          this.value = { ...DEFAULT_SETTINGS, ...parsed };
        }
      }
    } catch {
      /* localStorage может быть недоступен */
    }
    this.value.masterVolume = clamp01(this.value.masterVolume);
    this.value.musicVolume = clamp01(this.value.musicVolume);
    this.value.sfxVolume = clamp01(this.value.sfxVolume);
  }

  save(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.value));
    } catch {
      /* ignore */
    }
  }

  set<K extends keyof Settings>(key: K, value: Settings[K]): void {
    this.value[key] = value;
    this.save();
    for (const fn of this.listeners) fn();
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}

function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
}
