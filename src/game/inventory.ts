import type { CharacterData, DerivedStats, EquipSlot, Item, ItemRarity, ItemSlotKind } from '../types';
import { computeStats } from './stats';

export type SortPreset = 'rarity' | 'type' | 'ilvl' | 'power' | 'price';
export type SortDir = 'asc' | 'desc';

export const SORT_PRESETS: { id: SortPreset; label: string }[] = [
  { id: 'rarity', label: 'По редкости' },
  { id: 'type', label: 'По типу' },
  { id: 'ilvl', label: 'По уровню' },
  { id: 'power', label: 'По силе' },
  { id: 'price', label: 'По цене' },
];

export const RARITY_ORDER: ItemRarity[] = ['common', 'magic', 'rare', 'legendary', 'set'];

const RARITY_RANK: Record<ItemRarity, number> = { common: 0, magic: 1, rare: 2, legendary: 3, set: 4 };

const SLOT_ORDER: Record<ItemSlotKind, number> = {
  weapon: 0,
  offhand: 1,
  head: 2,
  shoulders: 3,
  chest: 4,
  wrists: 5,
  gloves: 6,
  waist: 7,
  legs: 8,
  boots: 9,
  ring: 10,
  amulet: 11,
};

export function itemPower(item: Item): number {
  if (item.weapon) return ((item.weapon.min + item.weapon.max) / 2) * item.weapon.speed;
  return item.armor ?? 0;
}

function cmpNum(a: number, b: number): number {
  return a - b;
}

function cmpStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareItems(a: Item, b: Item, preset: SortPreset): number {
  switch (preset) {
    case 'rarity':
      return (
        cmpNum(RARITY_RANK[a.rarity], RARITY_RANK[b.rarity]) ||
        cmpNum(SLOT_ORDER[a.slot], SLOT_ORDER[b.slot]) ||
        cmpNum(a.ilvl, b.ilvl) ||
        cmpStr(a.name, b.name) ||
        cmpStr(a.uid, b.uid)
      );
    case 'type':
      return (
        cmpNum(SLOT_ORDER[a.slot], SLOT_ORDER[b.slot]) ||
        cmpNum(RARITY_RANK[a.rarity], RARITY_RANK[b.rarity]) ||
        cmpNum(a.ilvl, b.ilvl) ||
        cmpStr(a.name, b.name) ||
        cmpStr(a.uid, b.uid)
      );
    case 'ilvl':
      return (
        cmpNum(a.ilvl, b.ilvl) ||
        cmpNum(RARITY_RANK[a.rarity], RARITY_RANK[b.rarity]) ||
        cmpStr(a.name, b.name) ||
        cmpStr(a.uid, b.uid)
      );
    case 'power':
      return (
        cmpNum(SLOT_ORDER[a.slot], SLOT_ORDER[b.slot]) ||
        cmpNum(itemPower(a), itemPower(b)) ||
        cmpNum(RARITY_RANK[a.rarity], RARITY_RANK[b.rarity]) ||
        cmpNum(a.ilvl, b.ilvl) ||
        cmpStr(a.uid, b.uid)
      );
    case 'price':
      return (
        cmpNum(a.sellPrice, b.sellPrice) ||
        cmpNum(a.ilvl, b.ilvl) ||
        cmpStr(a.name, b.name) ||
        cmpStr(a.uid, b.uid)
      );
  }
}

function rewrite(items: (Item | null)[], list: Item[]): void {
  for (let i = 0; i < items.length; i++) items[i] = i < list.length ? list[i]! : null;
}

/** Переставляет предметы на месте; пустые ячейки уходят в конец. */
export function sortItems(items: (Item | null)[], preset: SortPreset, dir: SortDir): void {
  const list = items.filter((it): it is Item => it !== null);
  const sign = dir === 'desc' ? -1 : 1;
  list.sort((a, b) => sign * compareItems(a, b, preset));
  rewrite(items, list);
}

/** Убирает пустоты, сохраняя текущий порядок. */
export function compactItems(items: (Item | null)[]): void {
  rewrite(items, items.filter((it): it is Item => it !== null));
}

/** Грубая оценка сборки для стрелок «сильнее/слабее надетого» на ячейках. */
export function buildScore(s: DerivedStats): number {
  const dps = s.weaponAvg * s.weaponSpeed * s.damageMult;
  const crit = 1 + s.critChance * s.critDamage;
  const offense = dps * crit * (1 + s.skillDamage / 100);
  const ehp = s.life / Math.max(0.2, 1 - s.armorReduction * 0.8) / Math.max(0.2, 1 - s.resistReduction * 0.8);
  return offense + ehp * 0.12;
}

export function upgradeHint(char: CharacterData, item: Item, baseScore: number): 'up' | 'down' | null {
  const slots: EquipSlot[] = item.slot === 'ring' ? ['ring1', 'ring2'] : [item.slot as EquipSlot];
  let best = -Infinity;
  for (const slot of slots) {
    const score = buildScore(computeStats(char, { slot, item }));
    if (score > best) best = score;
  }
  const delta = best - baseScore;
  if (Math.abs(delta) < Math.max(0.01, Math.abs(baseScore) * 0.002)) return null;
  return delta > 0 ? 'up' : 'down';
}
