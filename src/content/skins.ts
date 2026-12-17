import type { ClassId } from '../types';
import type { ClassPalette } from './classes';
import type { PropKind, ThemeId, ZoneTheme } from './zones';
import type { CharacterStyle } from '../engine/characters';

export type SkinSource = 'procedural' | 'models';

export type CharacterAnimationKey = 'idle' | 'walk' | 'attack' | 'cast';

export interface SkinMaterialRule {
  /** Новый базовый цвет (hex). */
  color?: string;
  /** Цвет свечения (hex). */
  emissive?: string;
  emissiveStrength?: number;
  metallic?: number;
  roughness?: number;
}

export interface SkinModelRef {
  /** Имя модели из секции `models` этого же манифеста. */
  model?: string;
  /** Путь к GLB относительно каталога темы. Если не задан — берётся из `model`. */
  url?: string;
  scale?: number;
  yOffset?: number;
  rotationY?: number;
  /** Переопределение клипов для персонажей: idle/walk/attack/cast. */
  animations?: Partial<Record<CharacterAnimationKey, string>>;
  /** Переопределение материалов по точному имени материала в GLB. */
  materials?: Record<string, SkinMaterialRule>;
}

export type ZoneThemeOverride = Partial<Omit<ZoneTheme, 'id'>>;

export interface SkinManifest {
  id: string;
  name: string;
  description: string;
  version: string;
  author?: string;
  source: SkinSource;
  preview?: { accent: string; background: string };
  ui?: {
    /** CSS-переменные, применяемые на :root при активной теме. */
    vars?: Record<string, string>;
    titleKicker?: string;
    titleDescription?: string;
    documentTitle?: string;
  };
  palettes?: {
    classes?: Partial<Record<ClassId, Partial<ClassPalette>>>;
    enemies?: Record<string, Partial<ClassPalette>>;
    npcs?: Record<string, Partial<ClassPalette>>;
  };
  zones?: Partial<Record<ThemeId, ZoneThemeOverride>>;
  portalColors?: { rift?: string; exit?: string };
  /** Переиспользуемые описания моделей (на них ссылаются characters/props через `model`). */
  models?: Record<string, SkinModelRef>;
  characters?: {
    classes?: Partial<Record<ClassId, SkinModelRef>>;
    enemies?: Record<string, SkinModelRef>;
    npcs?: Record<string, SkinModelRef>;
    styles?: Partial<Record<CharacterStyle, SkinModelRef>>;
  };
  props?: Partial<Record<PropKind, SkinModelRef>>;
}

export interface SkinRuntimeInfo {
  id: string;
  name: string;
  description: string;
  version: string;
  author?: string;
  source: SkinSource;
  preview: { accent: string; background: string };
  modelCount: number;
  loaded: boolean;
}

export const DEFAULT_SKIN_ID = 'neon';

/**
 * Встроенная тема по умолчанию: все текущие процедурные 3D-объекты игры.
 * Она не требует внешних файлов и всегда доступна как fallback.
 */
export const BUILTIN_NEON_SKIN: SkinManifest = {
  id: 'neon',
  name: 'Неон-Сити',
  description: 'Исходная процедурная графика игры: неоновые кварталы, синтетические материалы и составные модели.',
  version: '1.0.0',
  author: 'Разлом',
  source: 'procedural',
  preview: { accent: '#35c8ff', background: '#0b1020' },
  ui: {
    vars: {
      '--skin-accent': '#35c8ff',
      '--skin-accent-2': '#ff4d9a',
    },
    titleKicker: 'НЕОН-СИТИ · СЕКТОР 7',
  },
  palettes: {},
  zones: {},
  portalColors: { rift: '#b56bff', exit: '#5cffb0' },
  models: {},
  characters: {},
  props: {},
};

export const ANIMATION_KEYS: CharacterAnimationKey[] = ['idle', 'walk', 'attack', 'cast'];

/** Ищет модель по ключу вида `class:breacher`, `enemy:hound`, `npc:marra`. */
export function resolveCharacterRef(manifest: SkinManifest, key: string | undefined, style: CharacterStyle): { ref?: SkinModelRef; logicalKey: string } {
  const chars = manifest.characters;
  if (key) {
    const sep = key.indexOf(':');
    const group = sep >= 0 ? key.slice(0, sep) : '';
    const id = sep >= 0 ? key.slice(sep + 1) : key;
    if (group === 'class') {
      const ref = chars?.classes?.[id as ClassId];
      if (ref) return { ref, logicalKey: key };
    } else if (group === 'enemy') {
      const ref = chars?.enemies?.[id];
      if (ref) return { ref, logicalKey: key };
    } else if (group === 'npc') {
      const ref = chars?.npcs?.[id];
      if (ref) return { ref, logicalKey: key };
    }
  }
  const styleRef = chars?.styles?.[style];
  return { ref: styleRef, logicalKey: styleRef ? `style:${style}` : key ?? `style:${style}` };
}

export function mergeModelRef(base: SkinModelRef | undefined, override: SkinModelRef): SkinModelRef {
  if (!base) return { ...override };
  return {
    ...base,
    ...override,
    animations: { ...(base.animations ?? {}), ...(override.animations ?? {}) },
    materials: { ...(base.materials ?? {}), ...(override.materials ?? {}) },
  };
}

export function countManifestModels(manifest: SkinManifest): number {
  const urls = new Set<string>();
  for (const m of Object.values(manifest.models ?? {})) if (m.url) urls.add(m.url);
  for (const m of Object.values(manifest.characters?.classes ?? {})) if (m.url) urls.add(m.url);
  for (const m of Object.values(manifest.characters?.enemies ?? {})) if (m.url) urls.add(m.url);
  for (const m of Object.values(manifest.characters?.npcs ?? {})) if (m.url) urls.add(m.url);
  for (const m of Object.values(manifest.characters?.styles ?? {})) if (m.url) urls.add(m.url);
  for (const m of Object.values(manifest.props ?? {})) if (m.url) urls.add(m.url);
  return urls.size;
}
