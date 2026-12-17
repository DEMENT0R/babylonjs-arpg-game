import type { ClassId, StatKey } from '../types';

export type PassiveBranchId = 'assault' | 'guard' | 'craft';

export interface PassiveBranchDef {
  id: PassiveBranchId;
  name: string;
  subtitle: string;
}

export interface PassiveNodeDef {
  id: string;
  classId: ClassId;
  branch: PassiveBranchId;
  tier: 1 | 2 | 3;
  name: string;
  icon: string;
  description: string;
  unlockLevel: number;
  requires?: string;
  maxRank: number;
  /** Эффект за один ранг; применяется в computeStats. */
  effects: Partial<Record<StatKey, number>>;
}

export const PASSIVE_BRANCHES: PassiveBranchDef[] = [
  { id: 'assault', name: 'Натиск', subtitle: 'Урон и криты' },
  { id: 'guard', name: 'Стойкость', subtitle: 'Здоровье и защита' },
  { id: 'craft', name: 'Мастерство', subtitle: 'Ресурс и добыча' },
];

const BRANCH_TIER_EFFECTS: Record<PassiveBranchId, { tier: 1 | 2 | 3; effects: Partial<Record<StatKey, number>>; maxRank: number; unlockLevel: number }[]> = {
  assault: [
    { tier: 1, effects: { skillDamage: 4 }, maxRank: 3, unlockLevel: 2 },
    { tier: 2, effects: { critChance: 1.5, critDamage: 6 }, maxRank: 3, unlockLevel: 8 },
    { tier: 3, effects: { attackSpeed: 3, cooldownReduction: 2 }, maxRank: 2, unlockLevel: 14 },
  ],
  guard: [
    { tier: 1, effects: { life: 22 }, maxRank: 3, unlockLevel: 2 },
    { tier: 2, effects: { armor: 10, allResist: 4 }, maxRank: 3, unlockLevel: 8 },
    { tier: 3, effects: { life: 40, lifeOnHit: 2 }, maxRank: 2, unlockLevel: 14 },
  ],
  craft: [
    { tier: 1, effects: { resourceMax: 10, resourceRegen: 0.5 }, maxRank: 3, unlockLevel: 3 },
    { tier: 2, effects: { moveSpeed: 1.5, pickupRadius: 0.5 }, maxRank: 3, unlockLevel: 9 },
    { tier: 3, effects: { magicFind: 8, goldFind: 12 }, maxRank: 2, unlockLevel: 16 },
  ],
};

const BRANCH_ICONS: Record<PassiveBranchId, [string, string, string]> = {
  assault: ['strike', 'orb', 'whirlwind'],
  guard: ['shield', 'shieldFull', 'heal'],
  craft: ['bolt', 'roll', 'star'],
};

const CLASS_NAMES: Record<ClassId, Record<PassiveBranchId, [string, string, string]>> = {
  breacher: {
    assault: ['Разгон ярости', 'Дробитель брони', 'Бешеный натиск'],
    guard: ['Толстая кожа', 'Стена щитов', 'Живучий как сталь'],
    craft: ['Боевой ритм', 'Разгон', 'Мародёр Разлома'],
  },
  netrunner: {
    assault: ['Перегрузка сети', 'Фокус разряда', 'Каскад плазмы'],
    guard: ['Энергетическая броня', 'Барьер Ковчега', 'Резервный контур'],
    craft: ['Поток данных', 'Перемещение в сети', 'Сборщик сигналов'],
  },
  operative: {
    assault: ['Точный прицел', 'Смертельный выстрел', 'Серия выстрелов'],
    guard: ['Полевая аптечка', 'Теневой доспех', 'Второе дыхание'],
    craft: ['Экономия патронов', 'Скольжение', 'Охотник за сокровищами'],
  },
  warden: {
    assault: ['Крепкая стойка', 'Удар света', 'Сокрушительный дух'],
    guard: ['Внутренний свет', 'Защита ордена', 'Несгибаемая вера'],
    craft: ['Дыхание потока', 'Порыв ветра', 'Хранитель реликвий'],
  },
};

const STAT_EFFECT_TEXT: Partial<Record<StatKey, (v: number) => string>> = {
  skillDamage: (v) => `+${v}% к урону навыков`,
  critChance: (v) => `+${v}% к шансу критического удара`,
  critDamage: (v) => `+${v}% к урону от критического удара`,
  attackSpeed: (v) => `+${v}% к скорости атаки`,
  cooldownReduction: (v) => `+${v}% к сокращению отката`,
  life: (v) => `+${v} к здоровью`,
  armor: (v) => `+${v} к броне`,
  allResist: (v) => `+${v} к сопротивлениям`,
  lifeOnHit: (v) => `+${v} к здоровью за удар`,
  resourceMax: (v) => `+${v} к максимуму ресурса`,
  resourceRegen: (v) => `+${v}/с к восстановлению ресурса`,
  moveSpeed: (v) => `+${v}% к скорости передвижения`,
  pickupRadius: (v) => `+${v} м к радиусу подбора`,
  magicFind: (v) => `+${v}% к находке магии`,
  goldFind: (v) => `+${v}% к добыче золота`,
};

function describeEffects(effects: Partial<Record<StatKey, number>>): string {
  return Object.entries(effects)
    .map(([stat, val]) => STAT_EFFECT_TEXT[stat as StatKey]?.(val ?? 0) ?? `+${val} ${stat}`)
    .join(' · ');
}

function buildNodes(classId: ClassId): PassiveNodeDef[] {
  const out: PassiveNodeDef[] = [];
  for (const branch of PASSIVE_BRANCHES) {
    const names = CLASS_NAMES[classId][branch.id];
    const tiers = BRANCH_TIER_EFFECTS[branch.id];
    let prevId: string | undefined;
    for (const t of tiers) {
      const id = `${classId}_${branch.id}_${t.tier}`;
      out.push({
        id,
        classId,
        branch: branch.id,
        tier: t.tier,
        name: names[t.tier - 1],
        icon: BRANCH_ICONS[branch.id][t.tier - 1],
        description: `${describeEffects(t.effects)} за ранг.`,
        unlockLevel: t.unlockLevel,
        requires: prevId,
        maxRank: t.maxRank,
        effects: t.effects,
      });
      prevId = id;
    }
  }
  return out;
}

const NODES: PassiveNodeDef[] = (['breacher', 'netrunner', 'operative', 'warden'] as ClassId[]).flatMap(buildNodes);

export const PASSIVE_MAP: Record<string, PassiveNodeDef> = Object.fromEntries(NODES.map((n) => [n.id, n]));

const BY_CLASS: Record<ClassId, PassiveNodeDef[]> = {
  breacher: NODES.filter((n) => n.classId === 'breacher'),
  netrunner: NODES.filter((n) => n.classId === 'netrunner'),
  operative: NODES.filter((n) => n.classId === 'operative'),
  warden: NODES.filter((n) => n.classId === 'warden'),
};

export function passivesForClass(classId: ClassId): PassiveNodeDef[] {
  return BY_CLASS[classId];
}

export function passiveRank(char: { skillRanks?: Record<string, number> }, id: string): number {
  const node = PASSIVE_MAP[id];
  if (!node) return 0;
  const raw = char.skillRanks?.[id] ?? 0;
  return Math.max(0, Math.min(node.maxRank, Math.floor(Number(raw) || 0)));
}
