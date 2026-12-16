import type { ClassPalette } from './classes';

export type EnemyModel = 'humanoid' | 'hound' | 'cultist' | 'brute' | 'boss' | 'minion';

export interface EnemyDef {
  id: string;
  name: string;
  archetype: 'melee' | 'fast' | 'ranged' | 'brute' | 'boss' | 'minion';
  hp: number;
  damage: number;
  speed: number;
  radius: number;
  attackRange: number;
  attackCooldown: number;
  windup: number;
  xp: number;
  goldMin: number;
  goldMax: number;
  progress: number;
  model: EnemyModel;
  palette: ClassPalette;
  scale: number;
  eliteEligible: boolean;
  boss?: boolean;
  ranged?: { speed: number; range: number; count: number; spreadDeg: number };
  aoe?: { radius: number; delay: number };
  summon?: { enemyId: string; count: number };
  tags: string[];
}

export const ENEMIES: Record<string, EnemyDef> = {
  corrupted: {
    id: 'corrupted',
    name: 'Порченный',
    archetype: 'melee',
    hp: 46,
    damage: 13,
    speed: 3.6,
    radius: 0.55,
    attackRange: 1.9,
    attackCooldown: 1.35,
    windup: 0.42,
    xp: 14,
    goldMin: 2,
    goldMax: 6,
    progress: 1,
    model: 'humanoid',
    palette: { body: '#4b5a46', bodyDark: '#263026', accent: '#c6ff4a', skin: '#7d8a6f', metal: '#5f6b5c', eye: '#d4ff3a', cloak: '#3a2b2b' },
    scale: 1,
    eliteEligible: true,
    tags: ['corrupted', 'humanoid'],
  },
  hound: {
    id: 'hound',
    name: 'Гончая Разлома',
    archetype: 'fast',
    hp: 32,
    damage: 11,
    speed: 6,
    radius: 0.55,
    attackRange: 1.9,
    attackCooldown: 1.2,
    windup: 0.32,
    xp: 12,
    goldMin: 2,
    goldMax: 5,
    progress: 1,
    model: 'hound',
    palette: { body: '#3a2b3c', bodyDark: '#1d151e', accent: '#ff4d7a', skin: '#5a445c', metal: '#80708a', eye: '#ff3d6e' },
    scale: 1,
    eliteEligible: true,
    tags: ['hound', 'beast'],
  },
  gunner: {
    id: 'gunner',
    name: 'Стрелок культа',
    archetype: 'ranged',
    hp: 40,
    damage: 15,
    speed: 3,
    radius: 0.55,
    attackRange: 9.5,
    attackCooldown: 1.8,
    windup: 0.55,
    xp: 16,
    goldMin: 3,
    goldMax: 7,
    progress: 1,
    model: 'cultist',
    palette: { body: '#4a1f2b', bodyDark: '#251018', accent: '#ff9f43', skin: '#b5957d', metal: '#6f6a78', eye: '#ffbe5c', cloak: '#5e1c2e' },
    scale: 1,
    eliteEligible: true,
    ranged: { speed: 17, range: 13, count: 1, spreadDeg: 0 },
    tags: ['cultist', 'humanoid'],
  },
  brute: {
    id: 'brute',
    name: 'Щитоносец',
    archetype: 'brute',
    hp: 120,
    damage: 24,
    speed: 2.4,
    radius: 0.85,
    attackRange: 2.3,
    attackCooldown: 2.2,
    windup: 0.65,
    xp: 32,
    goldMin: 8,
    goldMax: 16,
    progress: 2,
    model: 'brute',
    palette: { body: '#4a4438', bodyDark: '#26221c', accent: '#ffb347', skin: '#8d8776', metal: '#9aa3a8', eye: '#ffcf6b' },
    scale: 1.2,
    eliteEligible: true,
    aoe: { radius: 3.2, delay: 0.75 },
    tags: ['brute', 'humanoid'],
  },
  guardian: {
    id: 'guardian',
    name: 'Хранитель Разлома',
    archetype: 'boss',
    hp: 520,
    damage: 26,
    speed: 3.1,
    radius: 1.2,
    attackRange: 2.9,
    attackCooldown: 1.9,
    windup: 0.75,
    xp: 180,
    goldMin: 60,
    goldMax: 120,
    progress: 0,
    model: 'boss',
    palette: { body: '#3b1e3f', bodyDark: '#1d0e20', accent: '#c56bff', skin: '#6b4a70', metal: '#8f7aa8', eye: '#e0aaff', cloak: '#4a1650' },
    scale: 1.65,
    eliteEligible: false,
    boss: true,
    ranged: { speed: 15, range: 16, count: 7, spreadDeg: 60 },
    aoe: { radius: 4.4, delay: 0.85 },
    summon: { enemyId: 'spawnling', count: 2 },
    tags: ['boss', 'demon'],
  },
  architect: {
    id: 'architect',
    name: 'Архитектор Разлома',
    archetype: 'boss',
    hp: 1100,
    damage: 34,
    speed: 3.3,
    radius: 1.35,
    attackRange: 3.0,
    attackCooldown: 1.7,
    windup: 0.7,
    xp: 420,
    goldMin: 140,
    goldMax: 240,
    progress: 0,
    model: 'boss',
    palette: { body: '#2a2030', bodyDark: '#120d17', accent: '#ff5a2a', skin: '#5a4a5a', metal: '#a8906a', eye: '#ffb347', cloak: '#3a1414' },
    scale: 1.9,
    eliteEligible: false,
    boss: true,
    ranged: { speed: 16, range: 18, count: 9, spreadDeg: 75 },
    aoe: { radius: 5, delay: 0.8 },
    summon: { enemyId: 'spawnling', count: 3 },
    tags: ['boss', 'demon', 'architect'],
  },
  spawnling: {
    id: 'spawnling',
    name: 'Отродье',
    archetype: 'minion',
    hp: 22,
    damage: 8,
    speed: 5.2,
    radius: 0.45,
    attackRange: 1.6,
    attackCooldown: 1.1,
    windup: 0.3,
    xp: 4,
    goldMin: 0,
    goldMax: 1,
    progress: 0,
    model: 'minion',
    palette: { body: '#5a2a2a', bodyDark: '#2a1212', accent: '#ff7a3c', skin: '#7a3a34', metal: '#6a4a44', eye: '#ffb347' },
    scale: 0.72,
    eliteEligible: false,
    tags: ['demon', 'minion'],
  },
};

export interface EliteAffixDef {
  id: 'fast' | 'electrified' | 'vampiric' | 'chilling' | 'vortex' | 'arcane' | 'plagued';
  name: string;
  color: string;
  desc: string;
}

export const ELITE_AFFIXES: EliteAffixDef[] = [
  { id: 'fast', name: 'Стремительный', color: '#ffd24a', desc: '+35% к скорости передвижения и атаки' },
  { id: 'electrified', name: 'Электризованный', color: '#7fd8ff', desc: 'Периодически бьёт разрядом по цели' },
  { id: 'vampiric', name: 'Вампирический', color: '#ff5d7a', desc: 'Восстанавливает здоровье от нанесённого урона' },
  { id: 'chilling', name: 'Леденящий', color: '#9fe8ff', desc: 'Замедляет цель при попадании' },
  { id: 'vortex', name: 'Вихревой', color: '#9db4ff', desc: 'Периодически притягивает цель к себе' },
  { id: 'arcane', name: 'Колдовской', color: '#c77dff', desc: 'Обстреливает веером волшебных снарядов' },
  { id: 'plagued', name: 'Чумной', color: '#8fef5a', desc: 'Поджигает землю под целью ядовитым разрывом' },
];

export interface BossInfo {
  defId: string;
  name: string;
  title: string;
}

export function bossForDepth(depth: number): BossInfo {
  if (depth > 0 && depth % 4 === 0) {
    return { defId: 'architect', name: 'Архитектор Разлома', title: 'Владыка Ядра' };
  }
  const names = ['Хранитель Разлома', 'Порождение Бездны', 'Голодный Осколок'];
  return {
    defId: 'guardian',
    name: depth >= 3 ? names[1] : names[0],
    title: `Хранитель глубины ${depth}`,
  };
}
