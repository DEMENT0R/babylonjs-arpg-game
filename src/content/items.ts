import type {
  AffixRoll,
  ClassId,
  Item,
  ItemRarity,
  ItemSlotKind,
  SpecialMods,
  StatKey,
} from '../types';
import type { Rng } from '../core/rng';
import { CLASSES } from './classes';

export interface WeaponBaseStats {
  min: number;
  max: number;
  speed: number;
}

export interface ItemBase {
  id: string;
  name: string;
  slot: ItemSlotKind;
  icon: string;
  weapon?: WeaponBaseStats;
  armor?: number;
  price: number;
}

export const ITEM_BASES: Record<string, ItemBase> = {
  w_hammer: { id: 'w_hammer', name: 'Кувалда «Голиаф»', slot: 'weapon', icon: 'hammer', weapon: { min: 7, max: 12, speed: 1.05 }, price: 12 },
  w_blade: { id: 'w_blade', name: 'Плазменный клинок', slot: 'weapon', icon: 'blade', weapon: { min: 5, max: 9, speed: 1.28 }, price: 12 },
  w_rifle: { id: 'w_rifle', name: 'Тактическая винтовка', slot: 'weapon', icon: 'shot', weapon: { min: 4, max: 7, speed: 1.38 }, price: 12 },
  w_focus: { id: 'w_focus', name: 'Фокус-модуль', slot: 'weapon', icon: 'orb', weapon: { min: 5, max: 9, speed: 1.22 }, price: 12 },
  w_gauntlets: { id: 'w_gauntlets', name: 'Боевые рукавицы', slot: 'weapon', icon: 'strike', weapon: { min: 4, max: 7, speed: 1.42 }, price: 12 },
  a_helm: { id: 'a_helm', name: 'Тактический шлем', slot: 'head', icon: 'helm', armor: 14, price: 7 },
  a_hood: { id: 'a_hood', name: 'Капюшон', slot: 'head', icon: 'helm', armor: 10, price: 6 },
  a_mask: { id: 'a_mask', name: 'Маска-респиратор', slot: 'head', icon: 'helm', armor: 12, price: 7 },
  a_vest: { id: 'a_vest', name: 'Бронежилет', slot: 'chest', icon: 'chest', armor: 28, price: 12 },
  a_coat: { id: 'a_coat', name: 'Бронепальто', slot: 'chest', icon: 'chest', armor: 22, price: 11 },
  a_robe: { id: 'a_robe', name: 'Техно-мантия', slot: 'chest', icon: 'chest', armor: 16, price: 10 },
  a_shoulders: { id: 'a_shoulders', name: 'Тактические наплечники', slot: 'shoulders', icon: 'shoulders', armor: 8, price: 6 },
  a_mantle: { id: 'a_mantle', name: 'Тканевые наплечники', slot: 'shoulders', icon: 'shoulders', armor: 6, price: 5 },
  a_bracers: { id: 'a_bracers', name: 'Наручи', slot: 'wrists', icon: 'wrists', armor: 6, price: 5 },
  a_wristtech: { id: 'a_wristtech', name: 'Энергонаручи', slot: 'wrists', icon: 'wrists', armor: 5, price: 5 },
  a_belt: { id: 'a_belt', name: 'Штурмовой пояс', slot: 'waist', icon: 'waist', armor: 7, price: 6 },
  a_sash: { id: 'a_sash', name: 'Техно-пояс', slot: 'waist', icon: 'waist', armor: 5, price: 5 },
  a_legs: { id: 'a_legs', name: 'Тактические штаны', slot: 'legs', icon: 'legs', armor: 12, price: 8 },
  a_platedlegs: { id: 'a_platedlegs', name: 'Бронированные поножи', slot: 'legs', icon: 'legs', armor: 15, price: 9 },
  o_shield: { id: 'o_shield', name: 'Тактический щит', slot: 'offhand', icon: 'shield', armor: 14, price: 8 },
  o_relic: { id: 'o_relic', name: 'Реликварий', slot: 'offhand', icon: 'rune', armor: 5, price: 8 },
  o_core: { id: 'o_core', name: 'Энергоядро', slot: 'offhand', icon: 'orb', armor: 4, price: 8 },
  o_tome: { id: 'o_tome', name: 'Технофолиант', slot: 'offhand', icon: 'book', armor: 4, price: 8 },
  a_wraps: { id: 'a_wraps', name: 'Боевые обмотки', slot: 'gloves', icon: 'gloves', armor: 7, price: 5 },
  a_gloves: { id: 'a_gloves', name: 'Боевые перчатки', slot: 'gloves', icon: 'gloves', armor: 8, price: 5 },
  a_boots: { id: 'a_boots', name: 'Штурмовые ботинки', slot: 'boots', icon: 'boots', armor: 9, price: 5 },
  a_greaves: { id: 'a_greaves', name: 'Бронированные ботинки', slot: 'boots', icon: 'boots', armor: 10, price: 5 },
  j_ring: { id: 'j_ring', name: 'Кольцо', slot: 'ring', icon: 'ring', price: 8 },
  j_amulet: { id: 'j_amulet', name: 'Амулет', slot: 'amulet', icon: 'amulet', price: 9 },
};

export const RARITY_INFO: Record<ItemRarity, { label: string; color: string }> = {
  common: { label: 'Обычный', color: '#e6e0d2' },
  magic: { label: 'Магический', color: '#7591ff' },
  rare: { label: 'Редкий', color: '#ffd24a' },
  legendary: { label: 'Легендарный', color: '#ff8a2a' },
  set: { label: 'Комплектный', color: '#44d98a' },
};

export const SLOT_LABELS: Record<ItemSlotKind, string> = {
  weapon: 'Оружие',
  offhand: 'Левая рука',
  head: 'Голова',
  shoulders: 'Плечи',
  chest: 'Торс',
  wrists: 'Запястья',
  gloves: 'Кисти рук',
  waist: 'Пояс',
  legs: 'Ноги',
  boots: 'Ступни',
  ring: 'Палец',
  amulet: 'Шея',
};

export const EQUIP_SLOT_LABELS: Record<string, string> = {
  weapon: 'Оружие',
  offhand: 'Левая рука',
  head: 'Голова',
  shoulders: 'Плечи',
  chest: 'Торс',
  wrists: 'Запястья',
  gloves: 'Кисти рук',
  waist: 'Пояс',
  legs: 'Ноги',
  boots: 'Ступни',
  ring1: 'Кольцо I',
  ring2: 'Кольцо II',
  amulet: 'Шея',
};

interface AffixDef {
  stat: StatKey;
  /** Родительный падеж для названия магического предмета: «Ботинки скорости». */
  suffix: string;
  min: number;
  max: number;
  perIlvl: number;
  pct?: boolean;
  weight: number;
  allowed?: ItemSlotKind[];
}

const ARMOR_SLOTS: ItemSlotKind[] = ['head', 'shoulders', 'chest', 'wrists', 'gloves', 'waist', 'legs', 'boots', 'offhand'];
const JEWELRY: ItemSlotKind[] = ['ring', 'amulet'];
const JEWEL_OR_ARMOR: ItemSlotKind[] = [...ARMOR_SLOTS, 'ring', 'amulet'];

const AFFIX_DEFS: AffixDef[] = [
  { stat: 'might', suffix: 'силы', min: 2, max: 4, perIlvl: 0.55, weight: 9 },
  { stat: 'precision', suffix: 'ловкости', min: 2, max: 4, perIlvl: 0.55, weight: 9 },
  { stat: 'intellect', suffix: 'интеллекта', min: 2, max: 4, perIlvl: 0.55, weight: 9 },
  { stat: 'vitality', suffix: 'живучести', min: 2, max: 4, perIlvl: 0.55, weight: 9 },
  { stat: 'life', suffix: 'жизни', min: 12, max: 24, perIlvl: 7, weight: 9, allowed: JEWEL_OR_ARMOR },
  { stat: 'armor', suffix: 'защиты', min: 6, max: 12, perIlvl: 4, weight: 7, allowed: JEWEL_OR_ARMOR },
  { stat: 'critChance', suffix: 'точности', min: 1, max: 2.4, perIlvl: 0.05, weight: 5, pct: true, allowed: ['weapon', 'head', 'wrists', 'gloves', ...JEWELRY] },
  { stat: 'critDamage', suffix: 'сокрушения', min: 8, max: 16, perIlvl: 0.45, weight: 5, pct: true, allowed: ['weapon', 'gloves', ...JEWELRY] },
  { stat: 'attackSpeed', suffix: 'скорости', min: 2, max: 4, perIlvl: 0.06, weight: 5, pct: true, allowed: ['weapon', 'gloves', ...JEWELRY] },
  { stat: 'moveSpeed', suffix: 'стремительности', min: 3, max: 5, perIlvl: 0.05, weight: 4, pct: true, allowed: ['boots', ...JEWELRY] },
  { stat: 'cooldownReduction', suffix: 'перезарядки', min: 2, max: 4, perIlvl: 0.06, weight: 4, pct: true, allowed: ['head', 'shoulders', 'gloves', 'offhand', ...JEWELRY] },
  { stat: 'resourceMax', suffix: 'запаса', min: 6, max: 12, perIlvl: 0.4, weight: 4, allowed: ['weapon', 'head', 'offhand', ...JEWELRY] },
  { stat: 'resourceRegen', suffix: 'восполнения', min: 0.8, max: 1.6, perIlvl: 0.06, weight: 4, allowed: ['weapon', 'head', 'offhand', ...JEWELRY] },
  { stat: 'skillDamage', suffix: 'мастерства', min: 4, max: 8, perIlvl: 0.25, weight: 5, pct: true, allowed: ['weapon', 'shoulders', 'chest', 'gloves', 'offhand', ...JEWELRY] },
  { stat: 'pickupRadius', suffix: 'сбора', min: 1, max: 2.5, perIlvl: 0.04, weight: 2, allowed: ['boots', ...JEWELRY] },
  { stat: 'magicFind', suffix: 'удачи', min: 6, max: 14, perIlvl: 0.35, weight: 2, pct: true, allowed: ['head', ...JEWELRY] },
  { stat: 'lifeOnHit', suffix: 'исцеления', min: 1, max: 3, perIlvl: 0.3, weight: 3, allowed: ['weapon', ...JEWELRY] },
  { stat: 'allResist', suffix: 'стойкости', min: 3, max: 7, perIlvl: 0.3, weight: 5, allowed: JEWEL_OR_ARMOR },
  { stat: 'goldFind', suffix: 'наживы', min: 10, max: 22, perIlvl: 0.4, weight: 2, pct: true, allowed: ['boots', ...JEWELRY] },
];

const RARE_NAMES = [
  'Кровавый Клык',
  'Тень Разлома',
  'Гроза Сектора',
  'Пепельный Завет',
  'Полночный Шёпот',
  'Железная Клятва',
  'Багровый Рассвет',
  'Шёпот Бездны',
  'Разбитый Обелиск',
  'Лунный Осколок',
  'Последний Довод',
  'Тихий Гром',
  'Плач Сирены',
  'Венец Тлена',
  'Осколок Ночи',
  'Зов Пустоты',
  'Ярость Ковчега',
  'Немой Свидетель',
  'Ржавый Псалом',
  'Свет в Тумане',
  'Коготь Змея',
  'Печать Изгоя',
  'Голос Глубин',
  'Тлеющая Заря',
];

export interface LegendaryDef {
  id: string;
  name: string;
  baseId: string;
  powerName: string;
  powerText: string;
  flavor: string;
  mods: SpecialMods;
}

export const LEGENDARY_DEFS: LegendaryDef[] = [
  {
    id: 'leg_fang',
    name: 'Клык Бездны',
    baseId: 'w_blade',
    powerName: 'Кровавый пир',
    powerText: '3% нанесённого урона возвращается как здоровье.',
    flavor: 'Он помнит вкус каждого, кто держал его в руках.',
    mods: { lifeSteal: 3 },
  },
  {
    id: 'leg_hammer',
    name: 'Молот Судного Дня',
    baseId: 'w_hammer',
    powerName: 'Раскат грома',
    powerText: 'Навыки ближнего боя наносят на 25% больше урона.',
    flavor: 'Говорят, его выковали из обломка первого Разлома.',
    mods: { meleeDamage: 25 },
  },
  {
    id: 'leg_core',
    name: 'Ядро Разлома',
    baseId: 'j_amulet',
    powerName: 'Цепная реакция',
    powerText: 'Критические удары вызывают разряд по области (100% урона оружием).',
    flavor: 'Осколок пустоты, застывший на груди. Он всё ещё голоден.',
    mods: { critNova: true },
  },
  {
    id: 'leg_boots',
    name: 'Поступь Ветра',
    baseId: 'a_boots',
    powerName: 'Лёгкий шаг',
    powerText: 'Уклонение восстанавливается на 30% быстрее.',
    flavor: 'Шаги не слышны даже владельцу.',
    mods: { evadeCdMult: 0.7 },
  },
  {
    id: 'leg_heart',
    name: 'Сердце Ковчега',
    baseId: 'a_vest',
    powerName: 'Живительный эликсир',
    powerText: 'Зелье дополнительно восстанавливает 20% здоровья (до 60%), а откат между применениями сокращается до 1 с.',
    flavor: 'Внутри брони всё ещё бьётся тёплый свет.',
    mods: { potionBonus: 0.2, potionCdReduce: 3 },
  },
  {
    id: 'leg_ring',
    name: 'Перстень Пожирателя',
    baseId: 'j_ring',
    powerName: 'Голод',
    powerText: 'Сферы здоровья притягиваются в радиусе 12 м и лечат на 25% сильнее.',
    flavor: 'Кольцо никогда не наедается досыта.',
    mods: { autoGlobe: true, globeBonus: 0.25 },
  },
  {
    id: 'leg_gauntlets',
    name: 'Рукавицы Жнеца',
    baseId: 'a_gloves',
    powerName: 'Жатва',
    powerText: 'Убийство врага восстанавливает 4% здоровья.',
    flavor: 'Каждая смерть оставляет на них тонкий след.',
    mods: { killHeal: 4 },
  },
  {
    id: 'leg_helm',
    name: 'Взор Оракула',
    baseId: 'a_helm',
    powerName: 'Прозрение',
    powerText: '+25% урона по элитным врагам и боссам.',
    flavor: 'Видит не то, что есть, а то, что будет.',
    mods: { eliteDamage: 25 },
  },
  {
    id: 'leg_mantle',
    name: 'Панцирь Возмездия',
    baseId: 'a_coat',
    powerName: 'Возмездие',
    powerText: 'Возвращает атакующим 25% полученного урона.',
    flavor: 'Каждый удар по нему — сделка с расплатой.',
    mods: { thorns: 25 },
  },
  {
    id: 'leg_purse',
    name: 'Кошель Скупца',
    baseId: 'j_ring',
    powerName: 'Золотая жила',
    powerText: '+50% к добываемому золоту.',
    flavor: 'Внутри звенит то, что ещё не потеряно.',
    mods: { goldMult: 0.5 },
  },
  {
    id: 'leg_shoulders',
    name: 'Оплечья Расплаты',
    baseId: 'a_shoulders',
    powerName: 'Ответный удар',
    powerText: 'Возвращает атакующим 20% полученного урона.',
    flavor: 'Каждый удар по ним возвращается вдвое громче.',
    mods: { thorns: 20 },
  },
  {
    id: 'leg_wrists',
    name: 'Оковы Потока',
    baseId: 'a_bracers',
    powerName: 'Кровавый контур',
    powerText: '2% нанесённого урона возвращается как здоровье.',
    flavor: 'Ток крови в них не замирает даже в мёртвой тишине.',
    mods: { lifeSteal: 2 },
  },
  {
    id: 'leg_waist',
    name: 'Пояс Расплаты',
    baseId: 'a_belt',
    powerName: 'Шипы Возмездия',
    powerText: 'Возвращает атакующим 15% полученного урона.',
    flavor: 'Затянут так туго, что каждый удар отдаётся эхом.',
    mods: { thorns: 15 },
  },
  {
    id: 'leg_legs',
    name: 'Поножи Странника',
    baseId: 'a_platedlegs',
    powerName: 'Поступь бури',
    powerText: 'Навыки с уроном по области наносят на 15% больше урона.',
    flavor: 'Они прошли все глубины и ни разу не коснулись земли.',
    mods: { aoeDamage: 15 },
  },
  {
    id: 'leg_offhand',
    name: 'Эгида Ковчега',
    baseId: 'o_shield',
    powerName: 'Гроза Разлома',
    powerText: '+20% урона по элитным врагам и боссам.',
    flavor: 'На щите всё ещё видны следы когтей Архитектора.',
    mods: { eliteDamage: 20 },
  },
  {
    id: 'leg_hood',
    name: 'Капюшон Пустоты',
    baseId: 'a_hood',
    powerName: 'Искажение',
    powerText: 'Навыки с уроном по области наносят на 20% больше урона.',
    flavor: 'Под ним нет лица — только тишина.',
    mods: { aoeDamage: 20 },
  },
];

export interface SetPieceDef {
  baseId: string;
  name: string;
}

export interface SetDef {
  id: string;
  name: string;
  pieces: SetPieceDef[];
  bonuses: { pieces: number; text: string; mods: Partial<Record<StatKey, number>> }[];
}

export const SET_DEFS: SetDef[] = [
  {
    id: 'set_oblivion',
    name: 'Облачение Забвения',
    pieces: [
      { baseId: 'a_hood', name: 'Капюшон Забвения' },
      { baseId: 'a_mantle', name: 'Наплечники Забвения' },
      { baseId: 'a_robe', name: 'Мантия Забвения' },
      { baseId: 'a_gloves', name: 'Перчатки Забвения' },
      { baseId: 'a_legs', name: 'Штаны Забвения' },
      { baseId: 'a_boots', name: 'Сапоги Забвения' },
    ],
    bonuses: [
      { pieces: 2, text: '+12% к скорости атаки', mods: { attackSpeed: 12 } },
      { pieces: 3, text: '+20% к урону навыков', mods: { skillDamage: 20 } },
      { pieces: 4, text: '+15% к шансу критического удара', mods: { critChance: 15 } },
    ],
  },
  {
    id: 'set_bastion',
    name: 'Бастион Ковчега',
    pieces: [
      { baseId: 'a_helm', name: 'Шлем Бастиона' },
      { baseId: 'a_shoulders', name: 'Наплечники Бастиона' },
      { baseId: 'a_vest', name: 'Броня Бастиона' },
      { baseId: 'a_gloves', name: 'Рукавицы Бастиона' },
      { baseId: 'a_platedlegs', name: 'Поножи Бастиона' },
      { baseId: 'a_boots', name: 'Ботинки Бастиона' },
    ],
    bonuses: [
      { pieces: 2, text: '+250 к здоровью, +150 к броне', mods: { life: 250, armor: 150 } },
      { pieces: 3, text: '+40 ко всем сопротивлениям, +15% к урону навыков', mods: { allResist: 40, skillDamage: 15 } },
      { pieces: 4, text: '+30% к урону навыков, +100 к броне', mods: { skillDamage: 30, armor: 100 } },
    ],
  },
];

export function findSet(id: string | undefined): SetDef | undefined {
  return id ? SET_DEFS.find((s) => s.id === id) : undefined;
}

export function findLegendary(id: string | undefined): LegendaryDef | undefined {
  return id ? LEGENDARY_DEFS.find((l) => l.id === id) : undefined;
}

export function getBase(id: string): ItemBase {
  return ITEM_BASES[id] ?? ITEM_BASES.w_blade;
}

export function weaponScale(ilvl: number): number {
  return 1 + 0.16 * Math.max(0, ilvl - 1);
}

export function armorScale(ilvl: number): number {
  return 1 + 0.24 * Math.max(0, ilvl - 1);
}

function affixValue(def: AffixDef, ilvl: number, rng: Rng): number {
  const raw = rng.range(def.min, def.max) + def.perIlvl * Math.max(0, ilvl - 1);
  if (def.pct) return Math.round(raw * 10) / 10;
  if (def.stat === 'resourceRegen') return Math.round(raw * 10) / 10;
  return Math.max(1, Math.round(raw));
}

function rollAffixes(rng: Rng, ilvl: number, slot: ItemSlotKind, count: number): AffixRoll[] {
  const pool = AFFIX_DEFS.filter((d) => !d.allowed || d.allowed.includes(slot));
  const chosen: AffixDef[] = [];
  const used = new Set<StatKey>();
  let guard = 0;
  while (chosen.length < count && guard++ < 80) {
    const total = pool.reduce((sum, d) => sum + (used.has(d.stat) ? 0 : d.weight), 0);
    if (total <= 0) break;
    let r = rng.next() * total;
    for (const d of pool) {
      if (used.has(d.stat)) continue;
      r -= d.weight;
      if (r <= 0) {
        chosen.push(d);
        used.add(d.stat);
        break;
      }
    }
  }
  return chosen.map((d) => ({ stat: d.stat, value: affixValue(d, ilvl, rng) }));
}

const RARITY_PRICE: Record<ItemRarity, number> = { common: 1, magic: 2.4, rare: 5, legendary: 16, set: 12 };

function finishItem(
  rng: Rng,
  base: ItemBase,
  ilvl: number,
  rarity: ItemRarity,
  affixes: AffixRoll[],
  name: string,
  extra: Partial<Item> = {},
): Item {
  const item: Item = {
    uid: `it_${Math.floor(rng.next() * 0xffffffff).toString(36)}${Date.now().toString(36).slice(-4)}${Math.floor(rng.next() * 1296).toString(36)}`,
    baseId: base.id,
    name,
    typeName: base.name,
    slot: base.slot,
    rarity,
    icon: base.icon,
    ilvl,
    affixes,
    sellPrice: Math.max(
      1,
      Math.round((base.price + ilvl * 1.5) * RARITY_PRICE[rarity] + affixes.length * 2 + (base.weapon ? ilvl : 0)),
    ),
    ...extra,
  };
  if (base.weapon) {
    const s = weaponScale(ilvl);
    item.weapon = {
      min: Math.max(1, Math.round(base.weapon.min * s)),
      max: Math.max(2, Math.round(base.weapon.max * s)),
      speed: base.weapon.speed,
    };
  }
  if (base.armor) {
    item.armor = Math.max(1, Math.round(base.armor * armorScale(ilvl)));
  }
  return item;
}

export interface RollOptions {
  ilvl: number;
  classId: ClassId;
  slotKind?: ItemSlotKind;
  rarity?: ItemRarity;
  minRarity?: ItemRarity;
  magicFind?: number;
}

const RARITY_TIER: Record<ItemRarity, number> = { common: 0, magic: 1, rare: 2, legendary: 3, set: 3 };

export function rollItem(rng: Rng, opts: RollOptions): Item {
  const ilvl = Math.max(1, Math.min(99, Math.round(opts.ilvl)));
  const mf = Math.max(0, opts.magicFind ?? 0);
  let rarity = opts.rarity;

  if (!rarity) {
    const weights: { value: ItemRarity; weight: number }[] = [
      { value: 'common', weight: 10 },
      { value: 'magic', weight: 46 },
      { value: 'rare', weight: 29 * (1 + mf / 250) },
      { value: 'legendary', weight: 8 * (1 + mf / 120) },
      { value: 'set', weight: 5 * (1 + mf / 120) },
    ];
    if (opts.minRarity) {
      const min = RARITY_TIER[opts.minRarity];
      for (const w of weights) if (RARITY_TIER[w.value] < min) w.weight = 0;
      if (opts.minRarity === 'legendary') weights.find((w) => w.value === 'set')!.weight *= 0.7;
    }
    rarity = rng.weighted(weights);
  } else if (opts.minRarity && RARITY_TIER[rarity] < RARITY_TIER[opts.minRarity]) {
    rarity = opts.minRarity;
  }

  if (rarity === 'legendary') {
    const pool = LEGENDARY_DEFS.filter((l) => !opts.slotKind || getBase(l.baseId).slot === opts.slotKind);
    if (!pool.length && opts.slotKind) {
      // Для запрошенного слота нет легендарки — не подменяем предмет чужого слота.
      rarity = 'rare';
    } else {
      const def = rng.pick(pool.length ? pool : LEGENDARY_DEFS);
      const base = getBase(def.baseId);
      const item = finishItem(rng, base, ilvl, 'legendary', rollAffixes(rng, ilvl, base.slot, 4), def.name, {
        legendary: { id: def.id, name: def.powerName, text: def.powerText, flavor: def.flavor },
        flavor: def.flavor,
      });
      return item;
    }
  }

  if (rarity === 'set') {
    const sets = SET_DEFS.map((s) => ({
      set: s,
      pieces: s.pieces.filter((p) => !opts.slotKind || getBase(p.baseId).slot === opts.slotKind),
    })).filter((s) => s.pieces.length > 0);
    if (sets.length > 0) {
      const pick = rng.pick(sets);
      const piece = rng.pick(pick.pieces);
      const base = getBase(piece.baseId);
      return finishItem(rng, base, ilvl, 'set', rollAffixes(rng, ilvl, base.slot, 3), piece.name, {
        setId: pick.set.id,
        setName: pick.set.name,
        flavor: `Часть комплекта «${pick.set.name}».`,
      });
    }
    rarity = 'rare';
  }

  const bases = Object.values(ITEM_BASES).filter((b) => !opts.slotKind || b.slot === opts.slotKind);
  const base = rng.pick(bases.length ? bases : Object.values(ITEM_BASES));

  if (rarity === 'common') {
    return finishItem(rng, base, ilvl, 'common', [], base.name);
  }
  if (rarity === 'magic') {
    const count = rng.chance(0.35) ? 1 : 2;
    const affixes = rollAffixes(rng, ilvl, base.slot, count);
    const first = affixes[0]?.stat;
    const suffix = first ? AFFIX_DEFS.find((d) => d.stat === first)?.suffix : undefined;
    const name = suffix ? `${base.name} ${suffix}` : base.name;
    return finishItem(rng, base, ilvl, 'magic', affixes, name);
  }
  const count = rng.chance(0.6) ? 4 : 3;
  const affixes = rollAffixes(rng, ilvl, base.slot, count);
  return finishItem(rng, base, ilvl, 'rare', affixes, rng.pick(RARE_NAMES));
}

export function makeStarterWeapon(rng: Rng, classId: ClassId): Item {
  const base = getBase(CLASSES[classId].startingWeaponBase);
  return finishItem(rng, base, 1, 'common', [], base.name);
}

export function makeStarterGear(rng: Rng, classId: ClassId): Item[] {
  const items: Item[] = [makeStarterWeapon(rng, classId)];
  const armorBaseId = classId === 'netrunner' ? 'a_robe' : classId === 'operative' ? 'a_coat' : classId === 'warden' ? 'a_wraps' : 'a_vest';
  items.push(rollItem(rng, { ilvl: 1, classId, slotKind: getBase(armorBaseId).slot, rarity: 'magic' }));
  items.push(rollItem(rng, { ilvl: 1, classId, rarity: 'magic' }));
  return items;
}

export function formatValue(v: number): string {
  if (Math.abs(v - Math.round(v)) < 0.05) return String(Math.round(v));
  return v.toFixed(1).replace('.', ',');
}

export function statText(stat: StatKey, value: number): string {
  const v = formatValue(value);
  switch (stat) {
    case 'might':
      return `+${v} к силе`;
    case 'precision':
      return `+${v} к ловкости`;
    case 'intellect':
      return `+${v} к интеллекту`;
    case 'vitality':
      return `+${v} к живучести`;
    case 'life':
      return `+${v} к здоровью`;
    case 'armor':
      return `+${v} к броне`;
    case 'critChance':
      return `+${v}% к шансу критического удара`;
    case 'critDamage':
      return `+${v}% к урону от критического удара`;
    case 'attackSpeed':
      return `+${v}% к скорости атаки`;
    case 'moveSpeed':
      return `+${v}% к скорости передвижения`;
    case 'cooldownReduction':
      return `+${v}% к сокращению отката`;
    case 'resourceMax':
      return `+${v} к максимуму ресурса`;
    case 'resourceRegen':
      return `+${v} к восстановлению ресурса в сек.`;
    case 'skillDamage':
      return `+${v}% к урону навыков`;
    case 'pickupRadius':
      return `+${v} м к радиусу подбора`;
    case 'magicFind':
      return `+${v}% к находке магии`;
    case 'lifeOnHit':
      return `+${v} к здоровью за удар`;
    case 'allResist':
      return `+${v} ко всем сопротивлениям`;
    case 'goldFind':
      return `+${v}% к добыче золота`;
  }
}

export function itemPrimaryStat(item: Item, mainStat?: string): string {
  if (item.weapon) {
    const dps = ((item.weapon.min + item.weapon.max) / 2) * item.weapon.speed;
    return `${item.weapon.min}–${item.weapon.max} урона · ${item.weapon.speed.toFixed(2)} атак/с · ${dps.toFixed(1)} DPS`;
  }
  if (item.armor) return `${item.armor} брони`;
  if (mainStat === 'ring') return 'Кольцо';
  return 'Аксессуар';
}
