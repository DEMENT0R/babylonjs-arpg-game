import type { ItemRarity } from '../types';

export type QuestObjectiveKind = 'talk' | 'kill' | 'killElite' | 'rift' | 'riftDepth' | 'boss';

export interface QuestObjectiveDef {
  id: string;
  kind: QuestObjectiveKind;
  text: string;
  target: number;
  match?: string;
}

export interface QuestDef {
  id: string;
  title: string;
  summary: string;
  giver: string;
  requires?: string;
  objectives: QuestObjectiveDef[];
  rewards: { xp: number; gold: number; item?: ItemRarity };
  intro: string;
  progressLine: string;
  done: string;
}

export const QUESTS: QuestDef[] = [
  {
    id: 'q_first_rift',
    title: 'Первый разлом',
    summary: 'Координатор Марра ждёт вас в Ковчеге. Поговорите с ней и закройте Разлом через портал в южном зале.',
    giver: 'marra',
    objectives: [
      { id: 'talk', kind: 'talk', match: 'marra', text: 'Поговорить с координатором Маррой', target: 1 },
      { id: 'rift', kind: 'rift', text: 'Закрыть Разлом (победить Хранителя)', target: 1 },
    ],
    rewards: { xp: 180, gold: 120, item: 'magic' },
    intro: 'Ты прибыл вовремя. Разлом в Секторе 7 растёт с каждым часом. Портал в южном зале ведёт в его отражение. Войди, зачисти его и убей Хранителя — иначе город не доживёт до рассвета.',
    progressLine: 'Портал в южном зале ждёт. Внутри Разлома убей Хранителя, когда шкала прогресса заполнится.',
    done: 'Ты закрыл первый Разлом. Отличная работа — но Бездна не отступает, она лишь отступает на шаг.',
  },
  {
    id: 'q_hounds',
    title: 'Контракт: Гончие',
    summary: 'Гончие Разлома терзают окраины. Уничтожьте 8 гончих в Разломах.',
    giver: 'marra',
    requires: 'q_first_rift',
    objectives: [{ id: 'hounds', kind: 'kill', match: 'hound', text: 'Уничтожить гончих Разлома', target: 8 }],
    rewards: { xp: 220, gold: 150, item: 'magic' },
    intro: 'Гончие — быстрые твари, они первыми просачиваются в город. Прореди их поголовье в Разломе.',
    progressLine: 'Гончих можно встретить на любой глубине. Они быстры — не дай им окружить себя.',
    done: 'Стая заметно поредела. Городские патрули смогут перевести дух.',
  },
  {
    id: 'q_elites',
    title: 'Осколки Бездны',
    summary: 'Элитные твари несут в себе осколки силы Разлома. Убейте 3 элитных врагов.',
    giver: 'marra',
    requires: 'q_hounds',
    objectives: [{ id: 'elites', kind: 'killElite', text: 'Убить элитных врагов', target: 3 }],
    rewards: { xp: 380, gold: 260, item: 'rare' },
    intro: 'В каждом Разломе есть твари, отмеченные аурой Бездны. Убей трёх — и мы поймём, как устроена их иерархия.',
    progressLine: 'Элитных врагов видно по ауре и метке над головой. Они опаснее обычных.',
    done: 'Осколки собраны. Бездна выдала часть своих секретов.',
  },
  {
    id: 'q_depth',
    title: 'Глубже во тьму',
    summary: 'Спуститесь глубже: закройте Разлом на глубине 2 или выше.',
    giver: 'marra',
    requires: 'q_elites',
    objectives: [{ id: 'depth', kind: 'riftDepth', match: '2', text: 'Закрыть Разлом на глубине 2+', target: 1 }],
    rewards: { xp: 550, gold: 400, item: 'rare' },
    intro: 'Каждый закрытый Разлом открывает путь на следующую глубину. Дважды закрой Разлом — и посмотри, что ждёт тебя глубже.',
    progressLine: 'Глубина Разлома растёт после каждого закрытого Разлома. Войдите в портал и завершите забег.',
    done: 'Ты заглянул глубже, чем кто-либо из Ковчега за последний месяц.',
  },
  {
    id: 'q_architect',
    title: 'Архитектор Разлома',
    summary: 'На глубине 4 обитает сам Архитектор Разлома. Убейте его.',
    giver: 'marra',
    requires: 'q_depth',
    objectives: [{ id: 'architect', kind: 'boss', match: 'architect', text: 'Убить Архитектора Разлома', target: 1 }],
    rewards: { xp: 1200, gold: 900, item: 'legendary' },
    intro: 'В глубине Ядра Разлома сидит тот, кто строит эти лабиринты — Архитектор. Убей его, и Разлом ослепнет.',
    progressLine: 'Архитектор ждёт на глубине 4 (каждой четвёртой). Закалитесь и возьмите лучшие вещи.',
    done: 'Архитектор пал. Ядро Разлома на миг затихло — но его лабиринты всё ещё дышат. Тормент ждёт смелых.',
  },
];

export const QUEST_MAP: Record<string, QuestDef> = Object.fromEntries(QUESTS.map((q) => [q.id, q]));
export const FIRST_QUEST_ID = 'q_first_rift';
