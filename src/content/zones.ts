export type ThemeId = 'hub' | 'streets' | 'metro' | 'rooftop' | 'core';

export type PropKind =
  | 'car'
  | 'streetlight'
  | 'sign'
  | 'crate'
  | 'barrel'
  | 'dumpster'
  | 'pillar'
  | 'obelisk'
  | 'server'
  | 'vending'
  | 'barrier'
  | 'statue'
  | 'pipes';

export interface ZoneTheme {
  id: ThemeId;
  name: string;
  subtitle: string;
  ambient: string;
  fogColor: string;
  fogDensity: number;
  hemiColor: string;
  hemiGround: string;
  hemiIntensity: number;
  dirColor: string;
  dirDir: [number, number, number];
  dirIntensity: number;
  floorColors: [string, string, string];
  wallColors: [string, string];
  accentColors: string[];
  neonTexts: string[];
  propMix: PropKind[];
  ambientParticles: 'embers' | 'dust' | 'sparks';
  enemyPool: string[];
  eliteChance: number;
  wallHeight: number;
}

export const THEMES: Record<ThemeId, ZoneTheme> = {
  hub: {
    id: 'hub',
    name: 'Ковчег',
    subtitle: 'Убежище под городом',
    ambient: '#10141d',
    fogColor: '#060a12',
    fogDensity: 0.007,
    hemiColor: '#5b7bb0',
    hemiGround: '#0a0e17',
    hemiIntensity: 0.66,
    dirColor: '#ffc08a',
    dirDir: [-0.35, -1, 0.45],
    dirIntensity: 1.25,
    floorColors: ['#1a1f2b', '#151924', '#2b3549'],
    wallColors: ['#1b2231', '#303e57'],
    accentColors: ['#35c8ff', '#ff4d9a', '#ffd75e'],
    neonTexts: ['КОВЧЕГ', 'НЕОН-СИТИ', 'РАЗЛОМ', 'ОБЕЛИСК', '24/7', 'СЕКТОР 7'],
    propMix: ['server', 'crate', 'barrel', 'vending', 'pillar', 'sign', 'pipes', 'streetlight', 'dumpster'],
    ambientParticles: 'dust',
    enemyPool: [],
    eliteChance: 0,
    wallHeight: 4.2,
  },
  streets: {
    id: 'streets',
    name: 'Неоновые кварталы',
    subtitle: 'Сектор 7 · улицы',
    ambient: '#0f1320',
    fogColor: '#070912',
    fogDensity: 0.0085,
    hemiColor: '#5a6fb8',
    hemiGround: '#0a0c12',
    hemiIntensity: 0.6,
    dirColor: '#ffb06a',
    dirDir: [-0.4, -1, 0.3],
    dirIntensity: 1.25,
    floorColors: ['#14171e', '#0f1218', '#252c3a'],
    wallColors: ['#171b25', '#2b3348'],
    accentColors: ['#ff4d9a', '#35c8ff', '#ffb347', '#9b6bff'],
    neonTexts: ['БАР «БЕЗДНА»', 'ОТЕЛЬ «РАЗЛОМ»', 'НЕОН', 'СИНТ-КЛИНИКА', 'ОБЕЛИСК', '24/7', 'МЕТРО', 'ЛОМБАРД'],
    propMix: ['car', 'streetlight', 'sign', 'dumpster', 'crate', 'barrel', 'vending', 'barrier', 'pipes'],
    ambientParticles: 'dust',
    enemyPool: ['corrupted', 'corrupted', 'corrupted', 'hound', 'hound', 'gunner'],
    eliteChance: 0.12,
    wallHeight: 4.6,
  },
  metro: {
    id: 'metro',
    name: 'Станция «Бездна»',
    subtitle: 'Заброшенное метро',
    ambient: '#0d1412',
    fogColor: '#050b09',
    fogDensity: 0.0095,
    hemiColor: '#5fa890',
    hemiGround: '#070c0a',
    hemiIntensity: 0.6,
    dirColor: '#b7ffd6',
    dirDir: [0.35, -1, -0.25],
    dirIntensity: 1.2,
    floorColors: ['#151b19', '#101513', '#24332d'],
    wallColors: ['#19201d', '#2e3d36'],
    accentColors: ['#6cff9e', '#35c8ff', '#ffd24a'],
    neonTexts: ['СТАНЦИЯ «БЕЗДНА»', 'ВЫХОД', 'НЕ САДИТЕСЬ', 'ПОЕЗД НЕ ХОДИТ', 'СЕКТОР 7'],
    propMix: ['pillar', 'barrier', 'sign', 'crate', 'dumpster', 'vending', 'pipes', 'streetlight', 'barrel'],
    ambientParticles: 'dust',
    enemyPool: ['corrupted', 'corrupted', 'hound', 'hound', 'gunner', 'brute'],
    eliteChance: 0.15,
    wallHeight: 4.0,
  },
  rooftop: {
    id: 'rooftop',
    name: 'Крыши Обелиска',
    subtitle: 'Башня корпорации',
    ambient: '#101620',
    fogColor: '#060a12',
    fogDensity: 0.0085,
    hemiColor: '#6e8fd6',
    hemiGround: '#0a0e16',
    hemiIntensity: 0.62,
    dirColor: '#ff9d5c',
    dirDir: [0.4, -1, 0.35],
    dirIntensity: 1.25,
    floorColors: ['#141922', '#10131a', '#29344a'],
    wallColors: ['#1a2130', '#394864'],
    accentColors: ['#7fb6ff', '#ff8a3c', '#c56bff'],
    neonTexts: ['ОБЕЛИСК', 'HELIX CORP', 'НЕ ВХОДИТЬ', 'СЕКТОР 7', 'ТОП-СЕКРЕТНО'],
    propMix: ['server', 'vending', 'sign', 'barrier', 'pipes', 'pillar', 'obelisk', 'streetlight', 'crate'],
    ambientParticles: 'dust',
    enemyPool: ['hound', 'hound', 'gunner', 'gunner', 'brute', 'corrupted'],
    eliteChance: 0.18,
    wallHeight: 4.4,
  },
  core: {
    id: 'core',
    name: 'Ядро Разлома',
    subtitle: 'Сердце Бездны',
    ambient: '#180d10',
    fogColor: '#0c0406',
    fogDensity: 0.011,
    hemiColor: '#b06a70',
    hemiGround: '#120608',
    hemiIntensity: 0.62,
    dirColor: '#ff9a6a',
    dirDir: [-0.3, -1, -0.35],
    dirIntensity: 1.25,
    floorColors: ['#1c1114', '#140c0e', '#40201f'],
    wallColors: ['#241419', '#4e2529'],
    accentColors: ['#ff4a2a', '#ffb347', '#c56bff'],
    neonTexts: ['ЯДРО', 'БЕЗДНА', 'БЕГИ', 'РАЗЛОМ', 'ПУСТОТА'],
    propMix: ['obelisk', 'statue', 'pillar', 'sign', 'crate', 'barrel'],
    ambientParticles: 'embers',
    enemyPool: ['corrupted', 'hound', 'gunner', 'brute', 'brute'],
    eliteChance: 0.22,
    wallHeight: 4.8,
  },
};

const DEPTH_CYCLE: ThemeId[] = ['streets', 'metro', 'rooftop', 'core'];

export function themeIdForDepth(depth: number): ThemeId {
  return DEPTH_CYCLE[(Math.max(1, depth) - 1) % DEPTH_CYCLE.length];
}

export function themeForDepth(depth: number): ZoneTheme {
  return THEMES[themeIdForDepth(depth)];
}

export interface HubLayout {
  width: number;
  height: number;
  rooms: { x1: number; z1: number; x2: number; z2: number }[];
  playerSpawn: { x: number; z: number };
  portal: { x: number; z: number };
}

export const HUB_LAYOUT: HubLayout = {
  width: 32,
  height: 26,
  rooms: [
    { x1: 8, z1: 7, x2: 25, z2: 18 },
    { x1: 10, z1: 4, x2: 14, z2: 7 },
    { x1: 19, z1: 4, x2: 23, z2: 7 },
    { x1: 14, z1: 18, x2: 18, z2: 22 },
  ],
  playerSpawn: { x: 16, z: 13 },
  portal: { x: 16, z: 20 },
};

export const CELL_SIZE = 3.2;
