import type {
  CharacterData,
  DerivedStats,
  EquipSlot,
  Item,
  ItemSlotKind,
  MainStat,
  SpecialMods,
  StatKey,
} from '../types';
import { CLASSES } from '../content/classes';
import { findLegendary, findSet, getBase } from '../content/items';
import { passiveRank, passivesForClass } from '../content/passives';

export const INVENTORY_SIZE = 60;
export const STASH_SIZE = 24;

/** Очки характеристик за каждый новый уровень (со 2-го). */
export const ATTRIBUTE_POINTS_PER_LEVEL = 2;
/** Очки навыков за уровень (включая 1-й). */
export const SKILL_POINTS_PER_LEVEL = 1;

export const MAIN_STATS: MainStat[] = ['might', 'precision', 'intellect', 'vitality'];

/** Вторичный эффект вложенных очков характеристики (основная даёт ещё +1% урона). */
export const ATTR_SECONDARY_EFFECTS: Record<MainStat, { key: StatKey; perPoint: number; text: string }> = {
  might: { key: 'armor', perPoint: 2, text: '+2 брони' },
  precision: { key: 'critChance', perPoint: 0.15, text: '+0.15% шанса крита' },
  intellect: { key: 'allResist', perPoint: 2, text: '+2 сопротивлений' },
  vitality: { key: 'life', perPoint: 8, text: '+8 здоровья' },
};

function safePoints(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
}

export function attributePointsTotal(level: number): number {
  return Math.max(0, level - 1) * ATTRIBUTE_POINTS_PER_LEVEL;
}

export function attributePointsSpent(char: CharacterData): number {
  const alloc = char.attributeAlloc;
  if (!alloc) return 0;
  return MAIN_STATS.reduce((sum, k) => sum + safePoints(alloc[k]), 0);
}

export function attributePointsAvailable(char: CharacterData): number {
  return Math.max(0, attributePointsTotal(char.level) - attributePointsSpent(char));
}

export function skillPointsTotal(level: number): number {
  return Math.max(0, level) * SKILL_POINTS_PER_LEVEL;
}

export function skillPointsSpent(char: CharacterData): number {
  const ranks = char.skillRanks;
  if (!ranks) return 0;
  let sum = 0;
  for (const v of Object.values(ranks)) sum += safePoints(v);
  return sum;
}

export function skillPointsAvailable(char: CharacterData): number {
  return Math.max(0, skillPointsTotal(char.level) - skillPointsSpent(char));
}

export function xpToNext(level: number): number {
  return Math.round(80 + 55 * Math.pow(level, 1.5));
}

export function equipSlotsForKind(kind: ItemSlotKind): EquipSlot[] {
  if (kind === 'ring') return ['ring1', 'ring2'];
  return [kind];
}

function emptyStats(): Record<StatKey, number> {
  return {
    might: 0,
    precision: 0,
    intellect: 0,
    vitality: 0,
    life: 0,
    armor: 0,
    critChance: 0,
    critDamage: 0,
    attackSpeed: 0,
    moveSpeed: 0,
    cooldownReduction: 0,
    resourceMax: 0,
    resourceRegen: 0,
    skillDamage: 0,
    pickupRadius: 0,
    magicFind: 0,
    lifeOnHit: 0,
    allResist: 0,
    goldFind: 0,
  };
}

export function computeStats(data: CharacterData, override?: { slot?: EquipSlot; item?: Item | null }): DerivedStats {
  const def = CLASSES[data.classId];
  const totals = emptyStats();
  const special: SpecialMods = {};

  const baseStat = 10 + Math.floor((data.level - 1) * 0.7);
  totals.might = baseStat;
  totals.precision = baseStat;
  totals.intellect = baseStat;
  totals.vitality = baseStat;

  let weaponMin = 4 + (data.level - 1) * 0.7;
  let weaponMax = 7 + (data.level - 1) * 1.1;
  let weaponSpeed = 1.2;

  const equipment: Partial<Record<EquipSlot, Item | null>> = { ...data.equipment };
  if (override && override.slot) equipment[override.slot] = override.item ?? null;

  const installed: Item[] = [];
  for (const slot of Object.keys(equipment) as EquipSlot[]) {
    const it = equipment[slot];
    if (it) installed.push(it);
  }

  const setCounts = new Map<string, number>();

  for (const it of installed) {
    if (it.weapon) {
      weaponMin = it.weapon.min;
      weaponMax = it.weapon.max;
      weaponSpeed = it.weapon.speed;
    }
    if (it.armor) totals.armor += it.armor;
    for (const af of it.affixes) totals[af.stat] += af.value;
    if (it.legendary) {
      const legend = findLegendary(it.legendary.id);
      if (legend) {
        for (const [key, val] of Object.entries(legend.mods) as [keyof SpecialMods, number | boolean][]) {
          if (typeof val === 'boolean') {
            (special[key] as boolean | undefined) = (special[key] as boolean | undefined) || val;
          } else if (key === 'evadeCdMult') {
            special.evadeCdMult = (special.evadeCdMult ?? 1) * val;
          } else {
            (special[key] as number | undefined) = (special[key] as number | undefined ?? 0) + val;
          }
        }
      }
    }
    if (it.setId) setCounts.set(it.setId, (setCounts.get(it.setId) ?? 0) + 1);
  }

  const setBonuses: DerivedStats['setBonuses'] = [];
  for (const [setId, count] of setCounts) {
    const set = findSet(setId);
    if (!set) continue;
    setBonuses.push({
      setName: set.name,
      pieces: count,
      active: set.bonuses.map((b) => {
        const active = count >= b.pieces;
        if (active) {
          for (const [k, v] of Object.entries(b.mods) as [StatKey, number][]) {
            totals[k] += v;
          }
        }
        return { pieces: b.pieces, text: b.text, active };
      }),
    });
  }

  // Вложенные очки характеристик: основная растёт как обычно, остальные дают вторичный бонус.
  const alloc = data.attributeAlloc;
  const allocMight = safePoints(alloc?.might);
  const allocPrecision = safePoints(alloc?.precision);
  const allocIntellect = safePoints(alloc?.intellect);
  const allocVitality = safePoints(alloc?.vitality);
  totals.might += allocMight;
  totals.precision += allocPrecision;
  totals.intellect += allocIntellect;
  totals.vitality += allocVitality;
  totals.armor += allocMight * ATTR_SECONDARY_EFFECTS.might.perPoint;
  totals.critChance += allocPrecision * ATTR_SECONDARY_EFFECTS.precision.perPoint;
  totals.allResist += allocIntellect * ATTR_SECONDARY_EFFECTS.intellect.perPoint;
  // Живучесть уже умножается на 8 в формуле здоровья ниже.

  // Пассивные таланты дерева навыков.
  for (const node of passivesForClass(data.classId)) {
    const rank = passiveRank(data, node.id);
    if (rank <= 0) continue;
    for (const [key, value] of Object.entries(node.effects) as [StatKey, number][]) {
      totals[key] += (value ?? 0) * rank;
    }
  }

  const level = data.level;
  const mainValue = totals[def.mainStat];
  const life = Math.round(def.baseLife + def.lifePerLevel * (level - 1) + totals.vitality * 8 + totals.life);
  const armor = Math.max(0, totals.armor);
  const allResist = Math.max(0, totals.allResist);
  const armorReduction = Math.min(0.75, armor / (armor + 50 * level + 100));
  const resistReduction = Math.min(0.75, allResist / (allResist + 50 * level + 100));

  return {
    level,
    classId: data.classId,
    mainStat: def.mainStat,
    mainStatValue: mainValue,
    attributes: {
      might: totals.might,
      precision: totals.precision,
      intellect: totals.intellect,
      vitality: totals.vitality,
    },
    damageMult: 1 + mainValue * 0.01,
    life,
    armor,
    allResist,
    armorReduction,
    resistReduction,
    weaponMin,
    weaponMax,
    weaponAvg: (weaponMin + weaponMax) / 2,
    weaponSpeed,
    attackSpeed: Math.min(2.6, 1 + totals.attackSpeed / 100),
    critChance: Math.min(0.75, def.baseCrit + totals.critChance / 100),
    critDamage: Math.min(5, def.baseCritDamage + totals.critDamage / 100),
    moveSpeed: def.baseMoveSpeed * (1 + Math.min(40, totals.moveSpeed) / 100),
    resourceMax: 100 + totals.resourceMax,
    resourceRegen: def.resourceRegen + totals.resourceRegen,
    cooldownReduction: Math.min(0.5, totals.cooldownReduction / 100),
    skillDamage: totals.skillDamage,
    pickupRadius: 2.2 + totals.pickupRadius,
    magicFind: totals.magicFind,
    lifeOnHit: totals.lifeOnHit,
    goldFind: totals.goldFind,
    special,
    setBonuses,
  };
}

export function slotAccepts(slot: EquipSlot, item: Item): boolean {
  if (item.slot === 'ring') return slot === 'ring1' || slot === 'ring2';
  return slot === item.slot;
}

export function sellPriceFor(item: Item): number {
  return Math.max(1, item.sellPrice);
}

export function buyPriceFor(item: Item): number {
  return Math.max(5, Math.round(item.sellPrice * 4.5));
}

export function describeBaseForCompare(item: Item): string {
  return getBase(item.baseId).name;
}
