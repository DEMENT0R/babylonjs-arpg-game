import type { Game } from './game';
import type { Enemy } from './enemy';
import { FIRST_QUEST_ID, QUESTS, QUEST_MAP, type QuestDef, type QuestObjectiveDef } from '../content/quests';
import { rollItem } from '../content/items';
import { getDifficulty } from '../content/difficulties';

export interface ActiveQuestView {
  def: QuestDef;
  progress: number[];
  done: boolean[];
}

// Квесты: цепочка заданий, отслеживание целей по событиям, автоматические
// награды и запуск следующих заданий. Новые квесты добавляются в content/quests.ts.
export class QuestSystem {
  private readonly game: Game;
  private lastXpToast = -10;

  constructor(game: Game) {
    this.game = game;
  }

  /** Гарантирует, что у персонажа есть активная цепочка заданий (для старых сейвов). */
  ensureStarted(): void {
    const char = this.game.char;
    if (!char) return;
    if (Object.keys(char.quests.active).length === 0 && char.quests.completed.length === 0) {
      this.start(FIRST_QUEST_ID);
    }
  }

  initNewGame(): void {
    this.start(FIRST_QUEST_ID);
  }

  private get active(): Record<string, number[]> {
    return this.game.char ? this.game.char.quests.active : {};
  }

  private get completed(): string[] {
    return this.game.char ? this.game.char.quests.completed : [];
  }

  start(questId: string): void {
    const char = this.game.char;
    const def = QUEST_MAP[questId];
    if (!char || !def) return;
    if (char.quests.active[questId] || char.quests.completed.includes(questId)) return;
    char.quests.active[questId] = def.objectives.map(() => 0);
    this.game.ui.refreshQuests();
    this.game.ui.refreshQuestLog();
    this.game.toast(`Новое задание: ${def.title}`, 'quest');
    this.game.audio.play('quest');
  }

  views(): ActiveQuestView[] {
    const out: ActiveQuestView[] = [];
    for (const id of Object.keys(this.active)) {
      const def = QUEST_MAP[id];
      if (!def) continue;
      const progress = this.active[id];
      out.push({
        def,
        progress,
        done: def.objectives.map((o, i) => (progress[i] ?? 0) >= o.target),
      });
    }
    return out;
  }

  isCompleted(id: string): boolean {
    return this.completed.includes(id);
  }

  private advance(def: QuestDef, objIndex: number, amount = 1): void {
    const cur = this.active[def.id];
    if (!cur) return;
    const obj = def.objectives[objIndex];
    if (!obj) return;
    const before = cur[objIndex] ?? 0;
    if (before < obj.target) cur[objIndex] = Math.min(obj.target, before + amount);
    const stillActive = def.id in this.active;
    if (stillActive && def.objectives.every((o, i) => (cur[i] ?? 0) >= o.target)) {
      this.complete(def);
    } else {
      this.game.audio.play('questProgress');
      this.game.ui.refreshQuests();
      this.game.ui.refreshQuestLog();
    }
  }

  private objectiveMatches(obj: QuestObjectiveDef, kind: QuestObjectiveDef['kind'], data: { enemy?: Enemy; depth?: number; npcId?: string }): boolean {
    if (obj.kind !== kind) return false;
    if (kind === 'talk') return obj.match === data.npcId;
    if (kind === 'killElite') return !!data.enemy?.elite;
    if (kind === 'kill') {
      const e = data.enemy;
      if (!e) return false;
      if (obj.match === 'any' || !obj.match) return true;
      return e.def.id === obj.match || e.def.tags.includes(obj.match);
    }
    if (kind === 'boss') {
      const e = data.enemy;
      if (!e || !e.isBoss) return false;
      return !obj.match || obj.match === '*' || e.def.id === obj.match;
    }
    if (kind === 'rift') return true;
    if (kind === 'riftDepth') {
      const need = parseInt(obj.match ?? '1', 10) || 1;
      return (data.depth ?? 0) >= need;
    }
    return false;
  }

  private process(kind: QuestObjectiveDef['kind'], data: { enemy?: Enemy; depth?: number; npcId?: string }): void {
    const ids = Object.keys(this.active);
    for (const id of ids) {
      const def = QUEST_MAP[id];
      if (!def || !this.active[id]) continue;
      for (let i = 0; i < def.objectives.length; i++) {
        if (!this.active[id]) break;
        const obj = def.objectives[i];
        if (this.objectiveMatches(obj, kind, data)) {
          this.advance(def, i, 1);
        }
      }
    }
  }

  onTalk(npcId: string): void {
    this.process('talk', { npcId });
  }

  onEnemyKilled(enemy: Enemy): void {
    if (!this.game.char) return;
    this.process('kill', { enemy });
    this.process('killElite', { enemy });
    this.process('boss', { enemy });
  }

  onRiftCleared(depth: number): void {
    this.process('rift', { depth });
    this.process('riftDepth', { depth });
  }

  private complete(def: QuestDef): void {
    const char = this.game.char;
    if (!char) return;
    if (char.quests.completed.includes(def.id)) return;
    delete char.quests.active[def.id];
    char.quests.completed.push(def.id);

    const rewards = def.rewards;
    char.gold += rewards.gold;
    this.game.addXp(rewards.xp);
    let itemName = '';
    if (rewards.item && this.game.player) {
      const diff = getDifficulty(char.difficulty);
      const item = rollItem(this.game.rng, {
        ilvl: this.game.player.data.level + diff.ilvlBonus + 1,
        classId: char.classId,
        minRarity: rewards.item,
      });
      const slot = char.inventory.indexOf(null);
      if (slot >= 0) {
        char.inventory[slot] = item;
        this.game.ui.markItemNew(item.uid);
        this.game.onInventoryChanged();
      } else {
        this.game.loot.spawnItem(item, this.game.player.pos, true);
      }
      itemName = item.name;
    }
    this.game.audio.play('quest');
    this.game.ui.banner('ЗАДАНИЕ ВЫПОЛНЕНО', def.title, 'quest');
    const rewardBits = [`+${rewards.xp} опыта`, `+${rewards.gold} золота`];
    if (rewards.item) rewardBits.push(`награда: ${itemName}`);
    this.game.toast(`Награда: ${rewardBits.join(' · ')}`, 'good');
    this.game.onGoldOrInventoryChanged();

    // Запуск следующих заданий цепочки.
    const next = QUESTS.filter((q) => q.requires === def.id && !char.quests.completed.includes(q.id) && !char.quests.active[q.id]);
    for (const q of next) this.start(q.id);

    this.game.ui.refreshQuests();
    this.game.ui.refreshQuestLog();
    this.game.saveSoon();
  }
}
