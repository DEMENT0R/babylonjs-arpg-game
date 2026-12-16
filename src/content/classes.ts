import type { ClassId, MainStat } from '../types';

export interface ClassPalette {
  body: string;
  bodyDark: string;
  accent: string;
  skin: string;
  metal: string;
  eye: string;
  cloak?: string;
}

export interface ClassDef {
  id: ClassId;
  name: string;
  title: string;
  role: string;
  description: string;
  mainStat: MainStat;
  resourceName: string;
  resourceColor: string;
  resourceRegen: number;
  resourceGain: number;
  baseLife: number;
  lifePerLevel: number;
  baseMoveSpeed: number;
  baseCrit: number;
  baseCritDamage: number;
  palette: ClassPalette;
  bodyStyle: 'heavy' | 'robed' | 'cloaked' | 'armored';
  startingWeaponBase: string;
  weaponColor: string;
  basicSfx: 'swing' | 'shoot' | 'bolt';
  skillIds: string[];
}

export const MAIN_STAT_NAMES: Record<MainStat, string> = {
  might: 'Сила',
  precision: 'Ловкость',
  intellect: 'Интеллект',
  vitality: 'Живучесть',
};

export const CLASSES: Record<ClassId, ClassDef> = {
  breacher: {
    id: 'breacher',
    name: 'Штурмовик',
    title: 'Молот Ковчега',
    role: 'Ближний бой · страж',
    description:
      'Ветеран городского спецназа, переживший первый Разлом. Копит Ярость в схватке и обрушивает её на врагов сокрушительными ударами. Крепкий орешек передней линии.',
    mainStat: 'might',
    resourceName: 'Ярость',
    resourceColor: '#e0512f',
    resourceRegen: 0,
    resourceGain: 10,
    baseLife: 280,
    lifePerLevel: 26,
    baseMoveSpeed: 6.6,
    baseCrit: 0.05,
    baseCritDamage: 0.5,
    palette: { body: '#4a5568', bodyDark: '#262b36', accent: '#ff7a1a', skin: '#c99a78', metal: '#a7b2c2', eye: '#ffb36b', cloak: '#5a2018' },
    bodyStyle: 'heavy',
    startingWeaponBase: 'w_hammer',
    weaponColor: '#ff8a3c',
    basicSfx: 'swing',
    skillIds: ['br_cleave', 'br_charge', 'br_slam', 'br_whirl', 'br_cry', 'br_execute'],
  },
  netrunner: {
    id: 'netrunner',
    name: 'Техномант',
    title: 'Плетущий сеть',
    role: 'Дальний бой · стихии',
    description:
      'Хакер, научившийся переписывать законы реальности через Разлом. Черпает Энергию из сети и сжигает врагов плазмой, льдом и метеорами. Хрупок, но смертоносен на дистанции.',
    mainStat: 'intellect',
    resourceName: 'Энергия',
    resourceColor: '#3fb7ff',
    resourceRegen: 7,
    resourceGain: 6,
    baseLife: 180,
    lifePerLevel: 18,
    baseMoveSpeed: 6.6,
    baseCrit: 0.05,
    baseCritDamage: 0.5,
    palette: { body: '#273d5f', bodyDark: '#111b2d', accent: '#35c8ff', skin: '#d3b39a', metal: '#93a9c9', eye: '#8fe6ff', cloak: '#16344f' },
    bodyStyle: 'robed',
    startingWeaponBase: 'w_focus',
    weaponColor: '#59dcff',
    basicSfx: 'bolt',
    skillIds: ['nr_arc', 'nr_orb', 'nr_blink', 'nr_frost', 'nr_meteor', 'nr_shield'],
  },
  operative: {
    id: 'operative',
    name: 'Тень',
    title: 'Клинок Обелиска',
    role: 'Дальний бой · точность',
    description:
      'Бывшая сотрудница корпоративной службы безопасности, охотящаяся на демонов с винтовкой и хитростью. Копит Фокус, осыпает врагов снарядами и уходит в тень раньше, чем её заметят.',
    mainStat: 'precision',
    resourceName: 'Фокус',
    resourceColor: '#ff4d9a',
    resourceRegen: 7,
    resourceGain: 6,
    baseLife: 200,
    lifePerLevel: 19,
    baseMoveSpeed: 6.8,
    baseCrit: 0.05,
    baseCritDamage: 0.5,
    palette: { body: '#40314f', bodyDark: '#1c1526', accent: '#ff3d81', skin: '#c9a58b', metal: '#9186a2', eye: '#ff9cc2', cloak: '#3d1d31' },
    bodyStyle: 'cloaked',
    startingWeaponBase: 'w_rifle',
    weaponColor: '#ff5c9e',
    basicSfx: 'shoot',
    skillIds: ['op_shot', 'op_fan', 'op_roll', 'op_mine', 'op_rain', 'op_vanish'],
  },
  warden: {
    id: 'warden',
    name: 'Страж',
    title: 'Дух города',
    role: 'Ближний бой · поддержка',
    description:
      'Адепт забытого ордена, соединивший древние практики с уличной техникой. Быстрые серии ударов, волны света и целительная энергия делают его гибким бойцом любого строя.',
    mainStat: 'precision',
    resourceName: 'Дух',
    resourceColor: '#ffd75e',
    resourceRegen: 8,
    resourceGain: 8,
    baseLife: 245,
    lifePerLevel: 22,
    baseMoveSpeed: 6.7,
    baseCrit: 0.05,
    baseCritDamage: 0.5,
    palette: { body: '#ded5c4', bodyDark: '#7d6f58', accent: '#ffd75e', skin: '#d2ad8f', metal: '#b9c2ce', eye: '#fff0b3', cloak: '#8a6a22' },
    bodyStyle: 'armored',
    startingWeaponBase: 'w_gauntlets',
    weaponColor: '#ffd75e',
    basicSfx: 'swing',
    skillIds: ['wd_strike', 'wd_wave', 'wd_spin', 'wd_heal', 'wd_bell', 'wd_serenity'],
  },
};

export const CLASS_LIST: ClassDef[] = [CLASSES.breacher, CLASSES.netrunner, CLASSES.operative, CLASSES.warden];
