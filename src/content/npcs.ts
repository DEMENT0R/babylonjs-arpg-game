import type { ClassPalette } from './classes';

export type NpcRole = 'quest' | 'vendor' | 'healer' | 'stash';

export interface NpcDef {
  id: string;
  name: string;
  title: string;
  role: NpcRole;
  cell: { x: number; z: number };
  icon: string;
  color: string;
  palette: ClassPalette;
  bodyStyle: 'heavy' | 'robed' | 'cloaked' | 'armored';
  vendorKind?: 'gear' | 'jewelry';
  greet: string[];
}

export const NPCS: NpcDef[] = [
  {
    id: 'marra',
    name: 'Координатор Марра',
    title: 'Хранительница Ковчега',
    role: 'quest',
    cell: { x: 13, z: 11 },
    icon: 'quest',
    color: '#ffd75e',
    palette: { body: '#26303d', bodyDark: '#121820', accent: '#ffd75e', skin: '#c9a58b', metal: '#8b98a8', eye: '#ffe9a8', cloak: '#203447' },
    bodyStyle: 'robed',
    greet: ['Ковчег держится на доверии. Не подведи.', 'Разломы не спят. И мы тоже.'],
  },
  {
    id: 'grom',
    name: 'Оружейник Гром',
    title: 'Торговец снаряжением',
    role: 'vendor',
    cell: { x: 12, z: 5 },
    icon: 'shop',
    color: '#ff8a3c',
    palette: { body: '#413730', bodyDark: '#231d19', accent: '#ff8a3c', skin: '#b98a66', metal: '#9aa0a6', eye: '#ffc36b', cloak: '#512a16' },
    bodyStyle: 'heavy',
    vendorKind: 'gear',
    greet: ['Хорошее железо — половина победы. Вторую половину докажешь сам.', 'Принёс хлам из Разлома? Скуплю.'],
  },
  {
    id: 'leila',
    name: 'Алхимик Лейла',
    title: 'Лекарь и ювелир',
    role: 'healer',
    cell: { x: 21, z: 5 },
    icon: 'heal',
    color: '#6cff9e',
    palette: { body: '#1d3a33', bodyDark: '#0f1f1c', accent: '#6cff9e', skin: '#c99f88', metal: '#7fa69b', eye: '#a8ffc8', cloak: '#17403a' },
    bodyStyle: 'robed',
    vendorKind: 'jewelry',
    greet: ['Раны затягиваются, если вовремя о них позаботиться.', 'Кольца и амулеты с Разлома? Покажи, что нашёл.'],
  },
  {
    id: 'echo',
    name: 'Эхо Ковчега',
    title: 'Хранитель реликвий',
    role: 'stash',
    cell: { x: 19, z: 13 },
    icon: 'bag',
    color: '#7fb6ff',
    palette: { body: '#2b3346', bodyDark: '#141927', accent: '#7fb6ff', skin: '#9fb0c9', metal: '#7f8ca8', eye: '#b9dcff', cloak: '#1b2c4a' },
    bodyStyle: 'cloaked',
    greet: ['Память Ковчега хранит всё, что ты пожелаешь оставить.', 'Реликвии ждут своего часа.'],
  },
];

export const NPC_MAP: Record<string, NpcDef> = Object.fromEntries(NPCS.map((n) => [n.id, n]));
