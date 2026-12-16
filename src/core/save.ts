import type { CharacterData, SaveData } from '../types';

const SAVE_KEY = 'riftline_save_v1';
const SAVE_VERSION = 1;

export function loadSave(): SaveData | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as SaveData;
    if (!data || data.version !== SAVE_VERSION || !data.char) return null;
    return data;
  } catch {
    return null;
  }
}

export function writeSave(char: CharacterData): void {
  try {
    const data: SaveData = { version: SAVE_VERSION, char, savedAt: Date.now() };
    localStorage.setItem(SAVE_KEY, JSON.stringify(data));
  } catch {
    /* квота/приватный режим — просто не сохраняем */
  }
}

export function clearSave(): void {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {
    /* ignore */
  }
}

export function hasSave(): boolean {
  return loadSave() !== null;
}

export function newCharacterData(classId: CharacterData['classId'], name: string): CharacterData {
  return {
    name,
    classId,
    level: 1,
    xp: 0,
    gold: 0,
    inventory: new Array(60).fill(null),
    stash: new Array(24).fill(null),
    equipment: {},
    quests: { active: {}, completed: [] },
    riftDepth: 1,
    difficulty: 0,
    playTime: 0,
    kills: 0,
    deaths: 0,
    riftsClosed: 0,
    bestRiftDepth: 0,
  };
}
