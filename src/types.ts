// Общие типы игры. Модуль не импортирует runtime-зависимости, чтобы его могли
// безопасно использовать и данные, и движок, и UI.

export interface Vec2 {
  x: number;
  z: number;
}

export const vec2 = (x = 0, z = 0): Vec2 => ({ x, z });

export function dist2(a: Vec2, b: Vec2): number {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return dx * dx + dz * dz;
}

export function dist(a: Vec2, b: Vec2): number {
  return Math.sqrt(dist2(a, b));
}

export function len2(v: Vec2): number {
  return Math.sqrt(v.x * v.x + v.z * v.z);
}

export function norm2(v: Vec2): Vec2 {
  const l = len2(v);
  if (l < 1e-6) return { x: 0, z: 1 };
  return { x: v.x / l, z: v.z / l };
}

export function add2(a: Vec2, b: Vec2, s = 1): Vec2 {
  return { x: a.x + b.x * s, z: a.z + b.z * s };
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export type ClassId = 'breacher' | 'netrunner' | 'operative' | 'warden';

export type MainStat = 'might' | 'precision' | 'intellect' | 'vitality';

export type StatKey =
  | 'might'
  | 'precision'
  | 'intellect'
  | 'vitality'
  | 'life'
  | 'armor'
  | 'critChance'
  | 'critDamage'
  | 'attackSpeed'
  | 'moveSpeed'
  | 'cooldownReduction'
  | 'resourceMax'
  | 'resourceRegen'
  | 'skillDamage'
  | 'pickupRadius'
  | 'magicFind'
  | 'lifeOnHit'
  | 'allResist'
  | 'goldFind';

export type ItemRarity = 'common' | 'magic' | 'rare' | 'legendary' | 'set';

export type ItemSlotKind =
  | 'weapon'
  | 'offhand'
  | 'head'
  | 'shoulders'
  | 'chest'
  | 'wrists'
  | 'gloves'
  | 'waist'
  | 'legs'
  | 'boots'
  | 'ring'
  | 'amulet';

export type EquipSlot =
  | 'weapon'
  | 'offhand'
  | 'head'
  | 'shoulders'
  | 'chest'
  | 'wrists'
  | 'gloves'
  | 'waist'
  | 'legs'
  | 'boots'
  | 'ring1'
  | 'ring2'
  | 'amulet';

export interface AffixRoll {
  stat: StatKey;
  value: number;
  /** Для оружия — локальный урон, для брони — локальная броня. */
  local?: 'weapon' | 'armor';
}

export interface LegendaryPowerRef {
  id: string;
  name: string;
  text: string;
  flavor: string;
}

export interface Item {
  uid: string;
  baseId: string;
  name: string;
  typeName: string;
  slot: ItemSlotKind;
  rarity: ItemRarity;
  icon: string;
  ilvl: number;
  weapon?: { min: number; max: number; speed: number };
  armor?: number;
  affixes: AffixRoll[];
  legendary?: LegendaryPowerRef;
  setId?: string;
  setName?: string;
  flavor?: string;
  sellPrice: number;
  /** Закреплённый предмет нельзя продать или выбросить. */
  locked?: boolean;
}

export interface QuestProgressState {
  active: Record<string, number[]>;
  completed: string[];
}

export interface CharacterData {
  name: string;
  classId: ClassId;
  level: number;
  xp: number;
  gold: number;
  inventory: (Item | null)[];
  stash: (Item | null)[];
  equipment: Partial<Record<EquipSlot, Item>>;
  quests: QuestProgressState;
  riftDepth: number;
  difficulty: number;
  playTime: number;
  kills: number;
  deaths: number;
  riftsClosed: number;
  bestRiftDepth: number;
  /** Очки, вложенные в характеристики сверх базового роста уровня. */
  attributeAlloc: Record<MainStat, number>;
  /** Вложенные очки навыков: ключ — id активного навыка или пассивного узла. */
  skillRanks: Record<string, number>;
}

export interface SaveData {
  version: number;
  char: CharacterData;
  savedAt: number;
}

export interface SpecialMods {
  critNova?: boolean;
  lifeSteal?: number;
  thorns?: number;
  evadeCdMult?: number;
  potionBonus?: number;
  potionCdReduce?: number;
  autoGlobe?: boolean;
  globeBonus?: number;
  killHeal?: number;
  eliteDamage?: number;
  meleeDamage?: number;
  goldMult?: number;
  aoeDamage?: number;
}

export interface DerivedStats {
  level: number;
  classId: ClassId;
  mainStat: MainStat;
  mainStatValue: number;
  attributes: Record<MainStat, number>;
  /** Множитель урона от основной характеристики: 1 + main/100. */
  damageMult: number;
  life: number;
  armor: number;
  allResist: number;
  armorReduction: number;
  resistReduction: number;
  weaponMin: number;
  weaponMax: number;
  weaponAvg: number;
  weaponSpeed: number;
  attackSpeed: number;
  critChance: number;
  critDamage: number;
  moveSpeed: number;
  resourceMax: number;
  resourceRegen: number;
  cooldownReduction: number;
  skillDamage: number;
  pickupRadius: number;
  magicFind: number;
  lifeOnHit: number;
  goldFind: number;
  special: SpecialMods;
  setBonuses: { setName: string; pieces: number; active: { pieces: number; text: string; active: boolean }[] }[];
}

export interface BuffMods {
  id: string;
  name: string;
  icon: string;
  duration: number;
  damageMult?: number;
  armorMult?: number;
  attackSpeedMult?: number;
  moveSpeedMult?: number;
  invulnerable?: boolean;
  absorb?: number;
  resourceRegenMult?: number;
  critChanceAdd?: number;
}

export type PanelName =
  | 'inventory'
  | 'character'
  | 'skills'
  | 'quests'
  | 'map'
  | 'pause'
  | 'settings'
  | 'controls'
  | 'about'
  | 'dialogue'
  | 'vendor'
  | 'stash'
  | 'portal'
  | 'death';

export type NumberKind = 'hit' | 'crit' | 'player' | 'heal' | 'info' | 'gold';

export interface LabelEntry {
  id: string;
  x: number;
  z: number;
  y: number;
  text: string;
  cls: string;
  badge?: string;
  bar?: { frac: number; color: string };
  onClick?: () => void;
}

export interface ActiveBuff extends BuffMods {
  remaining: number;
  absorbLeft?: number;
}
