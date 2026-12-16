export interface DifficultyDef {
  id: number;
  name: string;
  hpMult: number;
  dmgMult: number;
  xpMult: number;
  goldMult: number;
  mf: number;
  ilvlBonus: number;
  color: string;
}

// Аналог сложностей Diablo 3: Норма → Кошмар → Ад → Тормент I–III.
export const DIFFICULTIES: DifficultyDef[] = [
  { id: 0, name: 'Норма', hpMult: 1, dmgMult: 1, xpMult: 1, goldMult: 1, mf: 0, ilvlBonus: 0, color: '#cfc7b4' },
  { id: 1, name: 'Кошмар', hpMult: 2, dmgMult: 1.5, xpMult: 1.4, goldMult: 1.3, mf: 15, ilvlBonus: 1, color: '#6fb3ff' },
  { id: 2, name: 'Ад', hpMult: 4.2, dmgMult: 2.2, xpMult: 2, goldMult: 1.7, mf: 30, ilvlBonus: 2, color: '#ffb347' },
  { id: 3, name: 'Тормент I', hpMult: 7.5, dmgMult: 3, xpMult: 2.8, goldMult: 2.2, mf: 50, ilvlBonus: 3, color: '#ff6b5e' },
  { id: 4, name: 'Тормент II', hpMult: 12, dmgMult: 4, xpMult: 3.8, goldMult: 2.8, mf: 75, ilvlBonus: 4, color: '#d06bff' },
  { id: 5, name: 'Тормент III', hpMult: 20, dmgMult: 5.5, xpMult: 5, goldMult: 3.5, mf: 100, ilvlBonus: 5, color: '#ff4d9e' },
];

export function getDifficulty(id: number): DifficultyDef {
  return DIFFICULTIES[Math.max(0, Math.min(DIFFICULTIES.length - 1, Math.floor(id)))];
}
