import type {
  BuffMods,
  CharacterData,
  EquipSlot,
  Item,
  ItemRarity,
  LabelEntry,
  MainStat,
  NumberKind,
  PanelName,
  Vec2,
} from '../types';
import { clamp, dist } from '../types';
import { AudioSys } from '../core/audio';
import { SettingsStore, type Quality } from '../core/settings';
import { clearSave, loadSave, newCharacterData, writeSave } from '../core/save';
import { makeSeed, Rng } from '../core/rng';
import { RenderScene } from '../engine/render';
import { InputManager, type InputAction } from '../engine/input';
import { ZoneView, createPortalVisual, type PortalVisual } from '../engine/zoneView';
import { generateHub, generateRift, type GenZone } from '../engine/zoneGen';
import { createCharacter, type CharacterModel } from '../engine/characters';
import { CELL_SIZE, type ThemeId, type ZoneTheme } from '../content/zones';
import { DEFAULT_SKIN_ID } from '../content/skins';
import { NPCS, NPC_MAP, type NpcDef } from '../content/npcs';
import type { ClassId } from '../types';
import { CLASSES } from '../content/classes';
import { DIFFICULTIES, getDifficulty } from '../content/difficulties';
import { bossForDepth, ENEMIES } from '../content/enemies';
import {
  ATTRIBUTE_POINTS_PER_LEVEL,
  attributePointsAvailable,
  attributePointsSpent,
  buyPriceFor,
  computeStats,
  equipSlotsForKind,
  sellPriceFor,
  skillPointsAvailable,
  skillPointsSpent,
  slotAccepts,
  xpToNext,
} from './stats';
import { compactItems, sortItems, type SortDir, type SortPreset } from './inventory';
import { getBase, makeStarterGear, rollItem, SLOT_LABELS, RARITY_INFO } from '../content/items';
import { SKILLS, skillsForClass, SKILL_EXTRA_RANK_MAX, skillExtraRank } from '../content/skills';
import { PASSIVE_MAP, passiveRank } from '../content/passives';
import { Player } from './player';
import { POTION_MAX_CHARGES, TOWN_PORTAL_CAST_TIME } from '../core/gameplay';
import { Enemy, type EnemySpawnOpts } from './enemy';
import { Combat } from './combat';
import { LootManager } from './loot';
import { QuestSystem } from './quests';
import { UI } from '../ui/ui';

export type GameState = 'boot' | 'title' | 'classSelect' | 'playing';

export interface RiftState {
  depth: number;
  difficulty: number;
  seed: number;
  quota: number;
  progress: number;
  guardianSpawned: boolean;
  guardianKilled: boolean;
  guardianUid: number | null;
  timer: number;
}

interface NpcRuntime {
  def: NpcDef;
  pos: Vec2;
  model: CharacterModel;
}

interface PortalRuntime {
  kind: 'rift' | 'exit';
  pos: Vec2;
  visual: PortalVisual;
}

type PendingInteract = { kind: 'npc'; id: string } | { kind: 'portal'; id: 'rift' | 'exit' } | { kind: 'drop'; id: number };

const MAX_LEVEL = 30;

// Центральный оркестратор: состояние игры, зоны, бой, прогрессия, панели и
// сохранение. Контент и системы подключаются через узкие публичные методы.
export class Game {
  readonly settings: SettingsStore;
  readonly render: RenderScene;
  readonly audio: AudioSys;
  readonly input: InputManager;
  readonly rng = new Rng(makeSeed());
  readonly combat: Combat;
  readonly loot: LootManager;
  readonly quests: QuestSystem;
  readonly ui: UI;

  state: GameState = 'boot';
  char: CharacterData | null = null;
  player: Player | null = null;
  zone!: GenZone;
  zoneView: ZoneView | null = null;
  enemies: Enemy[] = [];
  npcs: NpcRuntime[] = [];
  portalVisuals: PortalRuntime[] = [];
  activeBoss: Enemy | null = null;
  rift: RiftState | null = null;

  panel: PanelName | null = null;
  dialogueNpc: string | null = null;
  vendorNpc: string | null = null;
  vendorStocks: Record<string, Item[]> = {};
  time = 0;
  /** Канал портала в Ковчег (Diablo 3 town portal): 3 с, прерывается движением/уроном/навыком. */
  portalCast = 0;

  private subPanelReturn: PanelName | null = null;
  private uidCounter = 1;
  private saveTimer = 0;
  private lastNoResToast = -10;
  private clickAttackTarget: Enemy | null = null;
  private chasePending = false;
  private lastChasePath = -10;
  private lastHoldPoint: Vec2 | null = null;
  private pendingInteract: PendingInteract | null = null;
  private titleCenter: Vec2 = { x: 0, z: 0 };
  private disposed = false;

  constructor(canvas: HTMLCanvasElement, settings: SettingsStore) {
    this.settings = settings;
    this.render = new RenderScene(canvas, settings);
    this.audio = new AudioSys(settings);
    this.input = new InputManager(canvas, this.render, settings, document.getElementById('touch-layer')!);
    this.combat = new Combat(this);
    this.loot = new LootManager(this);
    this.quests = new QuestSystem(this);
    this.ui = new UI(this);

    this.input.onAction = (a) => this.handleAction(a);

    const unlock = () => this.audio.unlock();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    window.addEventListener('beforeunload', () => {
      if (this.char && this.state === 'playing') writeSave(this.char);
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.char && this.state === 'playing') writeSave(this.char);
    });

    settings.onChange(() => this.onSettingsChanged());
  }

  /** Асинхронная инициализация: загрузка индекса тем, активного скина и стартовой сцены. */
  async init(): Promise<void> {
    await this.render.skins.init();
    try {
      await this.render.skins.activate(this.settings.value.skin);
    } catch (err) {
      console.warn('[game] тема не активирована, используется встроенная', err);
      await this.render.skins.activate(DEFAULT_SKIN_ID);
    }
    if (this.disposed) return;
    if (this.settings.value.skin !== this.render.skins.activeId) this.settings.set('skin', this.render.skins.activeId);
    this.loadTitleBackdrop();
  }

  get fx() {
    return this.render.fx;
  }

  /** Разрешённая тема зоны с учётом активного скина. */
  zoneTheme(id: ThemeId): ZoneTheme {
    return this.render.skins.zoneTheme(id);
  }

  /** Тема для глубины Разлома с учётом активного скина. */
  themeForDepth(depth: number): ZoneTheme {
    return this.render.skins.themeForDepth(depth);
  }

  private skinSeq = 0;

  /** Переключает тему/скин на лету: догружает GLB, перекрашивает UI и пересобирает 3D-сцену. */
  async applySkin(id: string): Promise<void> {
    const seq = ++this.skinSeq;
    const known = this.render.skins.list().some((s) => s.id === id);
    const target = known ? id : DEFAULT_SKIN_ID;
    try {
      const manifest = await this.render.skins.activate(target);
      if (seq !== this.skinSeq || this.disposed) return;
      if (this.settings.value.skin !== manifest.id) this.settings.set('skin', manifest.id);
      this.rebuildSkinVisuals();
      this.ui.onSkinChanged();
      this.audio.play('ui');
      this.toast(`Тема: ${manifest.name}`, 'info');
    } catch (err) {
      console.warn('[game] не удалось применить тему', err);
      this.toast('Не удалось загрузить тему', 'warn');
    }
  }

  private rebuildSkinVisuals(): void {
    if (!this.zone) return;
    const { scene, assets } = this.render;
    const oldNpcs = this.npcs.map((n) => ({ def: n.def, pos: { ...n.pos } }));
    const oldPortals = this.portalVisuals.map((p) => ({ kind: p.kind, pos: { ...p.pos } }));
    for (const n of this.npcs) n.model.dispose();
    this.npcs = [];
    for (const pv of this.portalVisuals) pv.visual.dispose();
    this.portalVisuals = [];
    if (this.zoneView) {
      this.zoneView.dispose();
      this.zoneView = null;
    }

    const theme = this.zoneTheme(this.zone.theme);
    this.zone.name = theme.name;
    this.zone.subtitle = theme.subtitle;
    this.zoneView = new ZoneView(scene, assets, this.zone, theme, this.render.skins);
    this.render.registerShadowCaster(this.zoneView.root);
    this.render.applyTheme(theme);
    this.fx.setAmbient(theme);

    for (const n of oldNpcs) {
      const palette = this.render.skins.paletteForNpc(n.def.id, n.def.palette);
      const model = createCharacter(
        scene,
        assets,
        { style: n.def.bodyStyle, palette, weapon: 'none', scale: 1, softBlob: true, skinKey: `npc:${n.def.id}` },
        `npc_${n.def.id}`,
        this.render.skins,
      );
      model.setPosition(n.pos.x, n.pos.z);
      this.render.registerShadowCaster(model.root);
      this.npcs.push({ def: n.def, pos: n.pos, model });
    }
    for (const p of oldPortals) {
      const color = this.render.skins.portalColor(p.kind);
      const visual = createPortalVisual(scene, assets, p.pos.x, p.pos.z, color);
      this.render.registerShadowCaster(visual.root);
      this.portalVisuals.push({ kind: p.kind, pos: p.pos, visual });
    }
    this.player?.rebuildModel();
    for (const e of this.enemies) {
      if (!e.dead) e.rebuildModel();
    }
  }

  nextEntityId(): number {
    return this.uidCounter++;
  }

  // ─────────────────────────── Заголовок / новая игра ───────────────────────────

  loadTitleBackdrop(): void {
    this.state = 'title';
    this.panel = null;
    this.subPanelReturn = null;
    this.dialogueNpc = null;
    this.vendorNpc = null;
    this.rift = null;
    this.activeBoss = null;
    if (this.player) {
      this.player.dispose();
      this.player = null;
    }
    this.char = null;
    const gen = generateHub(this.zoneTheme('hub'));
    this.loadZone(gen);
    const portal = this.portalVisuals.find((p) => p.kind === 'rift');
    const center = portal ? portal.pos : gen.playerSpawn;
    // Смещаем точку обзора влево и чуть вглубь, чтобы портал стоял справа от логотипа.
    this.titleCenter = { x: center.x - 5.2, z: center.z + 0.6 };
    this.render.setCameraMode('orbit', this.titleCenter.x, this.titleCenter.z);
    this.render.snapCamera(this.titleCenter.x, this.titleCenter.z);
    this.audio.setMood('menu');
    this.ui.closePanel();
    this.ui.hideHUD();
    this.ui.showTitle();
  }

  backToTitle(): void {
    if (this.char && this.state === 'playing') writeSave(this.char);
    this.fx.clear();
    this.loadTitleBackdrop();
  }

  wipeSave(): void {
    clearSave();
    if (this.state === 'playing') this.state = 'title';
    this.fx.clear();
    this.loadTitleBackdrop();
  }

  openClassSelect(): void {
    if (this.state !== 'title') return;
    this.closePanel();
    this.state = 'classSelect';
    this.ui.showClassSelect();
    this.audio.play('ui');
  }

  continueGame(): boolean {
    const data = loadSave();
    if (!data) return false;
    this.char = data.char;
    this.char.inventory = this.char.inventory?.length === 60 ? this.char.inventory : padArray(this.char.inventory, 60);
    this.char.stash = this.char.stash?.length === 24 ? this.char.stash : padArray(this.char.stash, 24);
    this.char.quests = this.char.quests ?? { active: {}, completed: [] };
    if (!this.char.quests.active) this.char.quests.active = {};
    if (!this.char.quests.completed) this.char.quests.completed = [];
    this.quests.ensureStarted();
    this.beginSession();
    return true;
  }

  startNewGame(classId: ClassId, difficulty: number, name: string): void {
    const char = newCharacterData(classId, (name || '').trim().slice(0, 18) || 'Странник');
    char.difficulty = clamp(Math.round(difficulty), 0, DIFFICULTIES.length - 1);
    const rng = new Rng(makeSeed());
    const starter = makeStarterGear(rng, classId);
    char.equipment.weapon = starter[0];
    if (starter[1]) char.inventory[0] = starter[1];
    if (starter[2]) char.inventory[1] = starter[2];
    char.gold = 50;
    this.char = char;
    this.quests.initNewGame();
    this.beginSession();
  }

  private beginSession(): void {
    const char = this.char;
    if (!char) return;
    if (this.player) {
      this.player.dispose();
      this.player = null;
    }
    this.player = new Player(this, char);
    if (char.quests.active && Object.keys(char.quests.active).length === 0 && char.quests.completed.length === 0) {
      this.quests.start('q_first_rift');
    }
    this.enterHub();
    this.saveGame();
  }

  private enterHub(): void {
    const char = this.char;
    const p = this.player;
    if (!char || !p) return;
    const gen = generateHub(this.zoneTheme('hub'));
    this.loadZone(gen);
    this.rift = null;
    this.activeBoss = null;
    p.dead = false;
    p.facing = { x: 0, z: -1 };
    p.spawnAt(gen.playerSpawn);
    p.model.root.rotation.x = 0;
    p.model.root.rotation.y = 0;
    p.model.root.rotation.z = 0;
    p.model.root.position.y = 0;
    p.stats = computeStats(char);
    p.hp = p.stats.life;
    p.resource = p.stats.resourceMax;
    p.buffs = [];
    p.movePath = [];
    p.moveTarget = null;
    p.evadeCd = 0;
    p.potionCd = 0;
    p.refillPotions();
    p.cooldowns = {};
    p.slowUntil = 0;
    p.slowFactor = 1;
    p.evadeInvulnUntil = 0;
    this.render.setCameraMode('follow');
    this.render.snapCamera(gen.playerSpawn.x, gen.playerSpawn.z);
    this.refreshVendorStock();
    this.audio.setMood('hub');
    this.state = 'playing';
    this.panel = null;
    this.subPanelReturn = null;
    this.dialogueNpc = null;
    this.vendorNpc = null;
    this.ui.closePanel();
    this.ui.showHUD();
    this.ui.banner(gen.name.toUpperCase(), gen.subtitle, 'zone');
    this.ui.refreshQuests();
    this.ui.refreshQuestLog();
  }

  private loadZone(gen: GenZone): void {
    for (const e of this.enemies) e.cleanup();
    this.enemies = [];
    this.loot.clear();
    this.combat.reset();
    this.fx.clear();
    for (const n of this.npcs) n.model.dispose();
    this.npcs = [];
    for (const pv of this.portalVisuals) pv.visual.dispose();
    this.portalVisuals = [];
    if (this.zoneView) {
      this.zoneView.dispose();
      this.zoneView = null;
    }
    this.clickAttackTarget = null;
    this.pendingInteract = null;
    this.activeBoss = null;

    this.portalCast = 0;
    this.zone = gen;
    const theme = this.zoneTheme(gen.theme);
    this.zoneView = new ZoneView(this.render.scene, this.render.assets, gen, theme, this.render.skins);
    this.render.registerShadowCaster(this.zoneView.root);
    this.render.applyTheme(theme);
    this.fx.setAmbient(theme);

    for (const g of gen.npcs) {
      const def = NPC_MAP[g.npcId];
      if (!def) continue;
      const palette = this.render.skins.paletteForNpc(def.id, def.palette);
      const model = createCharacter(
        this.render.scene,
        this.render.assets,
        { style: def.bodyStyle, palette, weapon: 'none', scale: 1, softBlob: true, skinKey: `npc:${def.id}` },
        `npc_${def.id}`,
        this.render.skins,
      );
      model.setPosition(g.x, g.z);
      this.render.registerShadowCaster(model.root);
      this.npcs.push({ def, pos: { x: g.x, z: g.z }, model });
    }
    for (const sp of gen.portals) {
      const color = this.render.skins.portalColor(sp.kind);
      const visual = createPortalVisual(this.render.scene, this.render.assets, sp.x, sp.z, color);
      this.render.registerShadowCaster(visual.root);
      this.portalVisuals.push({ kind: sp.kind, pos: { x: sp.x, z: sp.z }, visual });
    }
  }

  // ─────────────────────────── Вход в Разлом ───────────────────────────

  enterRift(): void {
    const char = this.char;
    const p = this.player;
    if (!char || !p || p.dead) return;
    this.closePanel();
    if (this.player) this.player.movePath = [];
    const depth = Math.max(1, char.riftDepth);
    const seed = makeSeed();
    const gen = generateRift(depth, seed, this.themeForDepth(depth));
    this.loadZone(gen);
    p.pos = { ...gen.playerSpawn };
    p.model.setPosition(p.pos.x, p.pos.z);
    p.movePath = [];
    p.moveTarget = null;
    p.buffs = [];
    p.facing = { x: 0, z: -1 };
    p.dead = false;
    p.model.root.rotation.x = 0;
    p.model.root.position.y = 0;

    let totalProgress = 0;
    for (const sp of gen.spawns) {
      const e = this.spawnEnemy(sp.defId, { x: sp.x, z: sp.z }, { depth, elite: sp.elite });
      if (e) totalProgress += e.progress;
    }
    const quota = Math.max(6, Math.round(totalProgress * 0.62));
    this.rift = {
      depth,
      difficulty: char.difficulty,
      seed,
      quota,
      progress: 0,
      guardianSpawned: false,
      guardianKilled: false,
      guardianUid: null,
      timer: 0,
    };
    this.activeBoss = null;
    this.render.setCameraMode('follow');
    this.render.snapCamera(gen.playerSpawn.x, gen.playerSpawn.z);
    this.audio.setMood('rift');
    this.audio.play('portalEnter');
    this.state = 'playing';
    this.ui.showHUD();
    this.ui.banner(gen.name.toUpperCase(), `Глубина ${depth} · ${getDifficulty(char.difficulty).name}`, 'zone');
    this.ui.refreshQuests();
    this.saveSoon();
  }

  exitRift(): void {
    if (!this.rift) return;
    const char = this.char;
    if (char) {
      // Забираем оставшиеся предметы, если есть место в инвентаре.
      for (const d of [...this.loot.drops]) {
        if (d.kind === 'item' && char.inventory.includes(null)) this.loot.pickup(d);
      }
    }
    this.enterHub();
    this.audio.play('portalEnter');
    this.toast('Вы вернулись в Ковчег', 'info');
    this.saveGame();
  }

  respawn(): void {
    const p = this.player;
    if (!p) return;
    this.panel = null;
    this.enterHub();
    this.audio.play('heal');
    this.ui.banner('ВОЗРОЖДЕНИЕ', 'Ковчег принял вас в свои объятия', 'zone');
  }

  private spawnGuardian(): void {
    const rift = this.rift;
    const p = this.player;
    if (!rift || !p || this.zone.hub) return;
    const info = bossForDepth(rift.depth);
    const nav = this.zone.nav;
    let pos: Vec2 | null = null;
    for (let tries = 0; tries < 50 && !pos; tries++) {
      const a = this.rng.range(0, Math.PI * 2);
      const cand = { x: p.pos.x + Math.cos(a) * this.rng.range(6.5, 10.5), z: p.pos.z + Math.sin(a) * this.rng.range(6.5, 10.5) };
      const w = nav.nearestWalkableWorld(cand.x, cand.z, 4);
      if (w && dist(w, p.pos) > 4.5 && dist(w, p.pos) < 15) pos = w;
    }
    if (!pos) pos = nav.nearestWalkableWorld(p.pos.x + 7, p.pos.z, 9) ?? { ...p.pos };
    const boss = this.spawnEnemy(info.defId, pos, { depth: rift.depth, bossInfo: info, guardian: true });
    if (!boss) return;
    boss.aggro = true;
    this.activeBoss = boss;
    rift.guardianSpawned = true;
    rift.guardianUid = boss.uid;
    this.fx.portalBurst(pos, boss.def.palette.accent);
    this.audio.play('roar');
    this.audio.setMood('boss');
    this.render.addShake(10);
    this.ui.banner(boss.name.toUpperCase(), boss.title || 'Хранитель Разлома', 'boss');
  }

  private onGuardianKilled(enemy: Enemy): void {
    const rift = this.rift;
    const char = this.char;
    if (!rift || !char) return;
    rift.guardianKilled = true;
    rift.progress = rift.quota;
    const diff = getDifficulty(rift.difficulty);
    const bonusXp = Math.round((60 + 40 * rift.depth) * diff.xpMult);
    const bonusGold = Math.round((40 + 30 * rift.depth) * diff.goldMult);
    char.gold += bonusGold;
    char.riftsClosed += 1;
    char.riftDepth = Math.max(char.riftDepth, rift.depth + 1);
    char.bestRiftDepth = Math.max(char.bestRiftDepth, rift.depth);
    this.addXp(bonusXp);

    const nav = this.zone.nav;
    const exitPos = nav.nearestWalkableWorld(enemy.pos.x + 2.4, enemy.pos.z + 2.0, 7) ?? { ...enemy.pos };
    const exitColor = this.render.skins.portalColor('exit');
    const visual = createPortalVisual(this.render.scene, this.render.assets, exitPos.x, exitPos.z, exitColor);
    this.render.registerShadowCaster(visual.root);
    this.portalVisuals.push({ kind: 'exit', pos: exitPos, visual });
    this.fx.portalBurst(exitPos, exitColor);
    this.audio.play('portal');
    this.audio.setMood('hub');
    this.activeBoss = null;
    this.ui.banner('РАЗЛОМ ЗАКРЫТ', `${enemy.name} повержен · глубина ${rift.depth}`, 'quest');
    this.toast(`Награда за Разлом: +${bonusXp} опыта, +${bonusGold} золота`, 'good');
    this.quests.onRiftCleared(rift.depth);
    this.saveSoon();
  }

  // ─────────────────────────── Враг / урон / прогресс ───────────────────────────

  spawnEnemy(defId: string, pos: Vec2, opts: EnemySpawnOpts = {}): Enemy | null {
    if (!ENEMIES[defId]) return null;
    const e = new Enemy(this, defId, pos, opts);
    this.enemies.push(e);
    return e;
  }

  alertNearby(pos: Vec2, radius: number, source?: Enemy): void {
    for (const e of this.enemies) {
      if (e === source || e.dead || e.aggro) continue;
      if (dist(e.pos, pos) <= radius) e.aggro = true;
    }
  }

  onEnemyKilled(enemy: Enemy): void {
    const char = this.char;
    if (!char) return;
    char.kills++;
    this.quests.onEnemyKilled(enemy);
    this.player?.onEnemyKilled(enemy);
    this.addXp(enemy.xp);
    this.loot.onEnemyKilled(enemy);
    if (this.rift && !this.rift.guardianSpawned && enemy.progress > 0) {
      this.rift.progress = Math.min(this.rift.quota, this.rift.progress + enemy.progress);
      if (this.rift.progress >= this.rift.quota) this.spawnGuardian();
    }
    if (enemy === this.activeBoss) this.activeBoss = null;
    if (enemy.isGuardian && this.rift && !this.rift.guardianKilled) {
      this.onGuardianKilled(enemy);
    }
    this.saveSoon();
  }

  onPlayerDeath(): void {
    const char = this.char;
    const p = this.player;
    if (!char || !p) return;
    char.deaths++;
    this.audio.play('death');
    this.fx.deathBurst(p.pos, '#ff4455');
    this.render.addShake(9);
    this.clickAttackTarget = null;
    this.panel = 'death';
    this.ui.openPanel('death');
    this.saveSoon();
  }

  addXp(amount: number): void {
    const char = this.char;
    if (!char || amount <= 0) return;
    char.xp += amount;
    let levelsGained = 0;
    while (char.level < MAX_LEVEL && char.xp >= xpToNext(char.level)) {
      char.xp -= xpToNext(char.level);
      char.level++;
      levelsGained++;
    }
    if (char.level >= MAX_LEVEL) char.xp = 0;
    if (levelsGained > 0) {
      const p = this.player;
      if (p) {
        p.recomputeStats();
        p.hp = p.stats.life;
        p.resource = p.stats.resourceMax;
        p.refillPotions();
      }
      this.audio.play('levelup');
      this.ui.banner('НОВЫЙ УРОВЕНЬ', `Ур. ${char.level} · очки навыков и характеристик доступны`, 'level');
      const unlocked = skillsForClass(char.classId).filter((s) => s.unlockLevel === char.level);
      if (unlocked.length) this.toast(`Открыт навык: ${unlocked.map((s) => s.name).join(', ')}`, 'good');
      this.toast(
        `+${levelsGained} очк. навыков · +${levelsGained * ATTRIBUTE_POINTS_PER_LEVEL} характеристик — K / C`,
        'good',
      );
      this.refreshVendorStock();
      this.ui.refreshPanels();
      this.saveSoon();
    }
  }

  notifyNoResource(): void {
    if (this.time - this.lastNoResToast < 1.4) return;
    this.lastNoResToast = this.time;
    this.toast('Недостаточно ресурса', 'warn');
    this.audio.play('deny');
  }

  refreshVendorStock(): void {
    const char = this.char;
    if (!char || !this.player) return;
    const level = char.level;
    const diff = getDifficulty(char.difficulty);
    const ilvl = level + diff.ilvlBonus;
    const gearSlots: Item['slot'][] = ['weapon', 'offhand', 'head', 'shoulders', 'chest', 'wrists', 'gloves', 'waist', 'legs', 'boots'];
    const grom: Item[] = [];
    for (let i = 0; i < gearSlots.length; i++) {
      const slot = gearSlots[i];
      grom.push(
        rollItem(this.rng, {
          ilvl: ilvl + (i < 2 ? 1 : 0),
          classId: char.classId,
          slotKind: slot,
          rarity: i < 2 ? 'rare' : undefined,
          minRarity: i < 2 ? 'rare' : 'magic',
          magicFind: 20,
        }),
      );
    }
    const leila: Item[] = [];
    for (let i = 0; i < 6; i++) {
      leila.push(
        rollItem(this.rng, {
          ilvl: ilvl + (i < 1 ? 1 : 0),
          classId: char.classId,
          slotKind: i % 2 === 0 ? 'ring' : 'amulet',
          rarity: i === 0 ? 'rare' : undefined,
          minRarity: i === 0 ? 'rare' : 'magic',
          magicFind: 30,
        }),
      );
    }
    this.vendorStocks = { grom, leila };
  }

  // ─────────────────────────── Развитие персонажа ───────────────────────────

  allocateAttribute(stat: MainStat): boolean {
    const char = this.char;
    const p = this.player;
    if (!char || !p) return false;
    if (attributePointsAvailable(char) <= 0) {
      this.toast('Нет свободных очков характеристик', 'warn');
      this.audio.play('deny');
      return false;
    }
    if (!char.attributeAlloc) char.attributeAlloc = { might: 0, precision: 0, intellect: 0, vitality: 0 };
    char.attributeAlloc[stat] = Math.max(0, Math.floor(Number(char.attributeAlloc[stat]) || 0)) + 1;
    this.applyProgressionChange();
    return true;
  }

  resetAttributes(): boolean {
    const char = this.char;
    const p = this.player;
    if (!char || !p) return false;
    const spent = attributePointsSpent(char);
    if (spent <= 0) return false;
    char.attributeAlloc = { might: 0, precision: 0, intellect: 0, vitality: 0 };
    p.recomputeStats();
    p.hp = clamp(p.hp, 1, p.stats.life);
    this.toast(`Очки характеристик возвращены: ${spent}`, 'good');
    this.audio.play('ui');
    this.ui.refreshPanels();
    this.saveSoon();
    return true;
  }

  allocateSkillPoint(id: string): boolean {
    const char = this.char;
    const p = this.player;
    if (!char || !p) return false;
    if (skillPointsAvailable(char) <= 0) {
      this.toast('Нет свободных очков навыков', 'warn');
      this.audio.play('deny');
      return false;
    }
    const skill = SKILLS[id];
    if (skill) {
      if (skill.classId !== char.classId) return false;
      if (char.level < skill.unlockLevel) {
        this.toast(`Навык «${skill.name}» откроется на ${skill.unlockLevel}-м уровне`, 'warn');
        this.audio.play('deny');
        return false;
      }
      const cur = skillExtraRank(char, id);
      if (cur >= SKILL_EXTRA_RANK_MAX) return false;
      char.skillRanks[id] = cur + 1;
    } else {
      const node = PASSIVE_MAP[id];
      if (!node || node.classId !== char.classId) return false;
      if (char.level < node.unlockLevel) {
        this.toast(`Талант «${node.name}» откроется на ${node.unlockLevel}-м уровне`, 'warn');
        this.audio.play('deny');
        return false;
      }
      if (node.requires && passiveRank(char, node.requires) <= 0) {
        const req = PASSIVE_MAP[node.requires];
        this.toast(`Сначала откройте талант «${req?.name ?? 'предыдущий'}»`, 'warn');
        this.audio.play('deny');
        return false;
      }
      const cur = passiveRank(char, id);
      if (cur >= node.maxRank) return false;
      char.skillRanks[id] = cur + 1;
    }
    this.applyProgressionChange();
    return true;
  }

  resetSkills(): boolean {
    const char = this.char;
    const p = this.player;
    if (!char || !p) return false;
    const spent = skillPointsSpent(char);
    if (spent <= 0) return false;
    char.skillRanks = {};
    p.recomputeStats();
    p.hp = clamp(p.hp, 1, p.stats.life);
    this.toast(`Очки навыков возвращены: ${spent}`, 'good');
    this.audio.play('ui');
    this.ui.refreshPanels();
    this.saveSoon();
    return true;
  }

  private applyProgressionChange(): void {
    const p = this.player;
    if (!p) return;
    p.recomputeStats();
    p.hp = clamp(p.hp, 1, p.stats.life);
    this.audio.play('ui');
    this.ui.refreshPanels();
    this.saveSoon();
  }

  // ─────────────────────────── Ввод и действия ───────────────────────────

  private handleAction(a: InputAction): void {
    this.audio.unlock();
    if (this.state === 'title' || this.state === 'classSelect') {
      if (a === 'pause') {
        if (this.panel) this.closePanel();
        else if (this.state === 'classSelect') this.backToTitle();
      }
      return;
    }
    if (this.state !== 'playing') return;
    const p = this.player;
    if (!p) return;
    if (this.panel === 'death') return;
    if (a === 'pause') {
      if (this.panel) this.closePanel();
      else this.openPanel('pause');
      return;
    }
    if (this.panel) {
      const map: Partial<Record<InputAction, PanelName>> = {
        inventory: 'inventory',
        character: 'character',
        skills: 'skills',
        quests: 'quests',
        map: 'map',
      };
      const target = map[a];
      const switchable: PanelName[] = ['pause', 'inventory', 'character', 'skills', 'quests', 'map'];
      if (target && switchable.includes(this.panel)) {
        if (this.panel === target) this.closePanel();
        else this.openPanel(target);
      }
      return;
    }
    if (p.dead) return;
    switch (a) {
      case 'inventory':
        this.openPanel('inventory');
        break;
      case 'character':
        this.openPanel('character');
        break;
      case 'skills':
        this.openPanel('skills');
        break;
      case 'quests':
        this.openPanel('quests');
        break;
      case 'map':
        this.openPanel('map');
        break;
      case 'interact':
        this.interactNearest();
        break;
      case 'townPortal':
        this.beginTownPortal();
        break;
      case 'potion':
        p.usePotion();
        break;
      case 'evade':
        this.doEvade();
        break;
      case 'slot0':
        this.castSlot(0);
        break;
      case 'slot1':
        this.castSlot(1);
        break;
      case 'slot2':
        this.castSlot(2);
        break;
      case 'slot3':
        this.castSlot(3);
        break;
      case 'slot4':
        this.castSlot(4);
        break;
      case 'slot5':
        this.castSlot(5);
        break;
    }
  }

  private castSlot(slot: number, auto = false): void {
    const p = this.player;
    if (!p || p.dead || this.panel !== null || this.state !== 'playing') return;
    const input = this.input;
    let aim: Vec2 | null = null;
    if (!auto) {
      if (input.device === 'kb' && input.pointerWorld) {
        aim = input.pointerWorld;
      } else if (input.device === 'gamepad' && input.stickAim) {
        aim = { x: p.pos.x + input.stickAim.x * 10, z: p.pos.z + input.stickAim.z * 10 };
      }
    }
    if (!aim) {
      const e = this.combat.nearestEnemy(p.pos, 15);
      if (e) {
        aim = { x: e.pos.x, z: e.pos.z };
      } else {
        const d =
          input.stickAim ??
          (Math.hypot(input.moveX, input.moveZ) > 0.2 ? { x: input.moveX, z: input.moveZ } : p.facing);
        aim = { x: p.pos.x + d.x * 8, z: p.pos.z + d.z * 8 };
      }
    }
    p.tryCast(slot, aim);
  }

  castSlotFromUI(slot: number): void {
    this.castSlot(slot, true);
  }

  usePotionFromUI(): void {
    if (this.panel === null && this.player && !this.player.dead) this.player.usePotion();
  }

  doEvade(): void {
    const p = this.player;
    if (!p || p.dead || this.panel !== null) return;
    const input = this.input;
    let dir: Vec2 = p.facing;
    if (Math.hypot(input.moveX, input.moveZ) > 0.15) dir = { x: input.moveX, z: input.moveZ };
    else if (input.device === 'kb' && input.pointerWorld) {
      const dx = input.pointerWorld.x - p.pos.x;
      const dz = input.pointerWorld.z - p.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.5) dir = { x: dx / d, z: dz / d };
    }
    p.evade(dir);
  }

  evadeFromUI(): void {
    this.doEvade();
  }

  interactFromUI(): void {
    if (this.panel === null && this.state === 'playing') this.interactNearest();
  }

  townPortalFromUI(): void {
    if (this.panel === null && this.state === 'playing') this.beginTownPortal();
  }

  /** Начать 3-секундный канал портала в Ковчег (только внутри Разлома). */
  private beginTownPortal(): void {
    const p = this.player;
    if (!p || p.dead || this.state !== 'playing' || this.panel !== null) return;
    if (this.portalCast > 0) {
      this.interruptTownPortal();
      return;
    }
    if (!this.rift || this.zone.hub) {
      this.toast('Портал в Ковчег открывается только внутри Разлома', 'info');
      return;
    }
    this.portalCast = TOWN_PORTAL_CAST_TIME;
    p.movePath = [];
    p.moveTarget = null;
    this.clickAttackTarget = null;
    this.chasePending = false;
    this.audio.play('portal', { vol: 0.4, rate: 0.78 });
    this.toast(`Канал портала в Ковчег: не двигайтесь ${TOWN_PORTAL_CAST_TIME} с (T — отменить)`, 'info');
  }

  /** Прервать канал портала (урон, движение, навык, уклонение). */
  interruptTownPortal(silent = false): void {
    if (this.portalCast <= 0) return;
    this.portalCast = 0;
    if (!silent) {
      this.toast('Портал в Ковчег прерван', 'warn');
      this.audio.play('deny', { vol: 0.55, rate: 0.85 });
    }
  }

  private handleInput(): void {
    const p = this.player;
    if (!p || p.dead || this.panel !== null || this.state !== 'playing') return;
    const input = this.input;
    const press = input.consumeLmbPress();
    if (press) {
      const e = this.findEnemyAt(press);
      if (e) {
        this.clickAttackTarget = e;
        this.chasePending = true;
        this.lastChasePath = -10;
        this.lastHoldPoint = null;
        this.pendingInteract = null;
        p.movePath = [];
        p.moveTarget = null;
      } else {
        // Клик не по земле (NPC/портал/дроп) не должен превращаться в «удержание земли».
        this.lastHoldPoint = null;
        let acted = false;
        for (const n of this.npcs) {
          if (dist(press, n.pos) <= 2.0) {
            this.onLabelClickNpc(n.def.id);
            acted = true;
            break;
          }
        }
        if (!acted) {
          for (const pv of this.portalVisuals) {
            if (dist(press, pv.pos) <= 2.6) {
              this.onLabelClickPortal(pv.kind);
              acted = true;
              break;
            }
          }
        }
        if (!acted) {
          const nearDrop = this.loot.drops.find((d) => d.kind === 'item' && dist(press, d.pos) <= 1.8);
          if (nearDrop) {
            this.onLabelClickDrop(nearDrop.id);
            acted = true;
          }
        }
        if (!acted) {
          this.clickAttackTarget = null;
          this.pendingInteract = null;
          this.setMoveTarget(press);
          this.lastHoldPoint = { ...press };
        }
      }
    }
    const rpress = input.consumeRmbPress();
    if (rpress) {
      this.clickAttackTarget = null;
      p.tryCast(1, rpress);
    }
    if (input.lmbDown) {
      const t = this.clickAttackTarget;
      if (t) this.chaseOrAttack(t, true);
      else if (input.device === 'kb' && input.pointerWorld && this.lastHoldPoint) {
        if (dist(input.pointerWorld, this.lastHoldPoint) > 1.5) {
          this.setMoveTarget(input.pointerWorld);
          this.lastHoldPoint = { ...input.pointerWorld };
        }
      }
    } else if (this.chasePending && this.clickAttackTarget) {
      // Одиночный клик по далёкому врагу: дойти до дистанции удара и ударить один раз.
      this.chaseOrAttack(this.clickAttackTarget, false);
    }
    for (let slot = 1; slot < 6; slot++) {
      if (input.isSlotHeld(slot)) this.castSlot(slot);
    }
    if (input.isSlotHeld(0)) this.castSlot(0);
  }

  /**
   * Ведёт игрока к цели ЛКМ и бьёт основным навыком в радиусе действия
   * (Diablo 3: удержание ЛКМ на враге преследует его, а не бьёт воздух с дистанции).
   */
  private chaseOrAttack(t: Enemy, held: boolean): void {
    const p = this.player;
    if (!p) return;
    if (t.dead) {
      this.clickAttackTarget = null;
      this.chasePending = false;
      return;
    }
    const d = dist(p.pos, t.pos);
    if (d > 17) {
      this.clickAttackTarget = null;
      this.chasePending = false;
      return;
    }
    const basic = SKILLS[p.def.skillIds[0]];
    const melee = !!basic && basic.tags.includes('melee');
    const attackRange = melee ? 2.75 : 13;
    if (d > attackRange) {
      if (held || this.chasePending) {
        const destMoved = !p.moveTarget || dist(p.moveTarget, t.pos) > 1.4;
        if (this.time - this.lastChasePath > 0.2 && (p.movePath.length === 0 || destMoved)) {
          this.lastChasePath = this.time;
          const dest = this.zone.nav.nearestWalkableWorld(t.pos.x, t.pos.z, 4);
          if (dest) {
            const path = this.zone.nav.findPath(p.pos, dest);
            if (path.length > 0) {
              p.movePath = path;
              p.moveTarget = dest;
            }
          }
        }
      }
      return;
    }
    // В зоне удара: останавливаемся и бьём (одиночный клик — один раз).
    this.chasePending = false;
    if (p.movePath.length > 0) {
      p.movePath = [];
      p.moveTarget = null;
    }
    p.tryCast(0, { x: t.pos.x, z: t.pos.z }, true);
  }

  private findEnemyAt(point: Vec2): Enemy | null {
    let best: Enemy | null = null;
    let bestD = Infinity;
    const tol = this.input.device === 'touch' ? 2.3 : 1.95;
    for (const e of this.enemies) {
      if (e.dead) continue;
      const d = dist(e.pos, point);
      if (d <= e.radius + tol && d < bestD) {
        bestD = d;
        best = e;
      }
    }
    return best;
  }

  private setMoveTarget(point: Vec2): void {
    const p = this.player;
    if (!p) return;
    const nav = this.zone.nav;
    const dest = nav.nearestWalkableWorld(point.x, point.z, 6);
    if (!dest) return;
    const path = nav.findPath(p.pos, dest);
    if (path.length > 0) {
      p.movePath = path;
      p.moveTarget = dest;
    } else {
      p.movePath = [];
      p.moveTarget = null;
    }
  }

  private interactNearest(): void {
    const p = this.player;
    if (!p || p.dead) return;
    if (this.loot.pickupNearest(p.pos, 3.0)) return;
    let bestNpc: NpcRuntime | null = null;
    let bestD = 3.3;
    for (const n of this.npcs) {
      const d = dist(p.pos, n.pos);
      if (d <= bestD) {
        bestD = d;
        bestNpc = n;
      }
    }
    if (bestNpc) {
      this.interactNpc(bestNpc.def.id);
      return;
    }
    for (const pv of this.portalVisuals) {
      if (dist(p.pos, pv.pos) <= 3.5) {
        this.triggerPortal(pv.kind);
        return;
      }
    }
  }

  triggerPortal(kind: 'rift' | 'exit'): void {
    if (this.panel !== null) return;
    if (kind === 'rift') this.openPanel('portal');
    else this.exitRift();
  }

  interactNpc(npcId: string): void {
    const p = this.player;
    const npc = this.npcs.find((n) => n.def.id === npcId);
    if (!p || !npc) return;
    if (dist(p.pos, npc.pos) > 3.5) {
      this.setMoveTarget(npc.pos);
      this.pendingInteract = { kind: 'npc', id: npcId };
      return;
    }
    p.movePath = [];
    p.moveTarget = null;
    this.dialogueNpc = npcId;
    this.quests.onTalk(npcId);
    this.openPanel('dialogue');
    this.audio.play('ui');
  }

  onLabelClickNpc(npcId: string): void {
    if (this.panel !== null || this.state !== 'playing') return;
    const p = this.player;
    const npc = this.npcs.find((n) => n.def.id === npcId);
    if (!p || !npc) return;
    if (dist(p.pos, npc.pos) <= 3.5) {
      this.interactNpc(npcId);
    } else {
      this.clickAttackTarget = null;
      this.setMoveTarget(npc.pos);
      this.pendingInteract = { kind: 'npc', id: npcId };
    }
  }

  onLabelClickPortal(kind: 'rift' | 'exit'): void {
    if (this.panel !== null || this.state !== 'playing') return;
    const p = this.player;
    const portal = this.portalVisuals.find((pv) => pv.kind === kind);
    if (!p || !portal) return;
    if (dist(p.pos, portal.pos) <= 3.5) {
      this.triggerPortal(kind);
    } else {
      this.clickAttackTarget = null;
      this.setMoveTarget(portal.pos);
      this.pendingInteract = { kind: 'portal', id: kind };
    }
  }

  onLabelClickDrop(dropId: number): void {
    if (this.panel !== null || this.state !== 'playing') return;
    const p = this.player;
    if (!p) return;
    const drop = this.loot.drops.find((d) => d.id === dropId);
    if (!drop) return;
    if (dist(p.pos, drop.pos) <= 2.6) {
      this.loot.pickup(drop);
    } else {
      this.clickAttackTarget = null;
      this.setMoveTarget(drop.pos);
      this.pendingInteract = { kind: 'drop', id: dropId };
    }
  }

  // ─────────────────────────── Панели ───────────────────────────

  openPanel(name: PanelName): void {
    if (this.state === 'title' || this.state === 'classSelect') {
      if (name === 'settings' || name === 'controls' || name === 'about') {
        this.panel = name;
        this.ui.openPanel(name);
        this.audio.play('uiOpen');
      }
      return;
    }
    if (this.state !== 'playing') return;
    if (name === 'death') {
      this.panel = 'death';
      this.ui.openPanel('death');
      return;
    }
    if (this.player?.dead) return;
    if (name === 'dialogue' && !this.dialogueNpc) return;
    if (name === 'vendor' && !this.vendorNpc) return;
    const overlayPanel = name === 'settings' || name === 'controls' || name === 'about';
    if (overlayPanel && (this.panel === 'pause' || (this.panel === 'settings' && this.subPanelReturn === 'pause'))) {
      this.subPanelReturn = 'pause';
    } else if (!overlayPanel) {
      this.subPanelReturn = null;
    }
    this.input.lmbDown = false;
    this.input.rmbDown = false;
    this.input.consumeLmbPress();
    this.input.consumeRmbPress();
    this.panel = name;
    this.ui.openPanel(name);
    this.audio.play('uiOpen');
  }

  closePanel(): void {
    const cur = this.panel;
    if (!cur || cur === 'death') return;
    if (cur === 'dialogue') this.dialogueNpc = null;
    if (cur === 'vendor') this.vendorNpc = null;
    const overlayPanel = cur === 'settings' || cur === 'controls' || cur === 'about';
    if (overlayPanel && this.subPanelReturn) {
      this.panel = this.subPanelReturn;
      this.subPanelReturn = null;
      this.ui.openPanel(this.panel);
      this.audio.play('uiClose');
      return;
    }
    this.panel = null;
    this.ui.closePanel();
    this.audio.play('uiClose');
    if (this.state === 'playing') {
      this.ui.refreshQuests();
      this.saveSoon();
    }
  }

  dialogueAction(action: 'trade' | 'heal' | 'stash' | 'close'): void {
    const npcId = this.dialogueNpc;
    if (!npcId) return;
    if (action === 'close') {
      this.closePanel();
      return;
    }
    if (action === 'trade') {
      this.vendorNpc = npcId;
      this.dialogueNpc = null;
      this.panel = null;
      this.openPanel('vendor');
      return;
    }
    if (action === 'heal') {
      this.healAtNpc(npcId);
      this.ui.refreshPanel();
      return;
    }
    if (action === 'stash') {
      this.dialogueNpc = null;
      this.panel = null;
      this.openPanel('stash');
    }
  }

  /** Сдать задание текущему NPC в открытом диалоге. */
  turnInQuest(questId: string): void {
    const npcId = this.dialogueNpc;
    if (!npcId || this.state !== 'playing') return;
    if (this.quests.turnIn(questId, npcId)) {
      this.ui.refreshPanel();
      this.saveSoon();
    }
  }

  /** Взять задание у текущего NPC в открытом диалоге. */
  acceptQuest(questId: string): void {
    const npcId = this.dialogueNpc;
    if (!npcId || this.state !== 'playing') return;
    if (this.quests.accept(questId, npcId)) {
      this.ui.refreshPanel();
      this.saveSoon();
    }
  }

  healAtNpc(npcId: string): void {
    const p = this.player;
    if (!p) return;
    const npcName = NPC_MAP[npcId]?.name ?? 'Лекарь';
    const needHp = p.hp < p.stats.life - 0.5;
    const needPotions = p.potionCharges < POTION_MAX_CHARGES;
    if (!needHp && !needPotions) {
      this.toast('Здоровье и заряды зелья уже полны', 'info');
      return;
    }
    p.refillPotions();
    if (needHp) {
      p.hp = p.stats.life;
      p.buffs = p.buffs.filter((b) => !b.id.startsWith('debuff'));
      this.fx.heal(p.pos, '#7dffb0');
      this.audio.play('heal');
      this.toast(`${npcName} восстановила здоровье${needPotions ? ' и пополнила зелья' : ''}`, 'good');
    } else {
      this.fx.heal(p.pos, '#ff8a8a');
      this.audio.play('potion');
      this.toast(`${npcName} пополнила заряды зелья`, 'good');
    }
  }

  setDifficulty(d: number): void {
    const char = this.char;
    if (!char) return;
    char.difficulty = clamp(Math.round(d), 0, DIFFICULTIES.length - 1);
    this.audio.play('ui');
    this.ui.refreshPanel();
    this.saveSoon();
  }

  // ─────────────────────────── Инвентарь / экипировка / торговля ───────────────────────────

  equipItem(invIndex: number, forcedSlot?: EquipSlot): boolean {
    const char = this.char;
    const p = this.player;
    if (!char || !p) return false;
    const item = char.inventory[invIndex];
    if (!item) return false;
    let slot: EquipSlot;
    if (forcedSlot) {
      if (!slotAccepts(forcedSlot, item)) return false;
      slot = forcedSlot;
    } else {
      const slots = equipSlotsForKind(item.slot);
      if (slots.length === 1) slot = slots[0];
      else slot = !char.equipment.ring1 ? 'ring1' : !char.equipment.ring2 ? 'ring2' : 'ring1';
    }
    const old = char.equipment[slot] ?? null;
    char.equipment[slot] = item;
    char.inventory[invIndex] = old;
    p.recomputeStats();
    p.hp = clamp(p.hp, 1, p.stats.life);
    p.resource = Math.min(p.resource, p.stats.resourceMax);
    this.audio.play('equip');
    this.onInventoryChanged();
    return true;
  }

  unequipItem(slot: EquipSlot): boolean {
    const char = this.char;
    const p = this.player;
    if (!char || !p) return false;
    const item = char.equipment[slot];
    if (!item) return false;
    const idx = char.inventory.indexOf(null);
    if (idx < 0) {
      this.toast('Инвентарь полон', 'warn');
      this.audio.play('deny');
      return false;
    }
    char.inventory[idx] = item;
    delete char.equipment[slot];
    p.recomputeStats();
    p.hp = clamp(p.hp, 1, p.stats.life);
    this.audio.play('equip');
    this.onInventoryChanged();
    return true;
  }

  dropInventoryItem(invIndex: number): boolean {
    const char = this.char;
    const p = this.player;
    if (!char || !p) return false;
    const item = char.inventory[invIndex];
    if (!item) return false;
    if (item.locked) {
      this.toast('Предмет закреплён', 'warn');
      this.audio.play('deny');
      return false;
    }
    char.inventory[invIndex] = null;
    this.loot.dropItemFromInventory(item, p.pos);
    this.audio.play('ui');
    this.onInventoryChanged();
    return true;
  }

  moveToStash(invIndex: number): boolean {
    const char = this.char;
    if (!char) return false;
    const item = char.inventory[invIndex];
    if (!item) return false;
    const idx = char.stash.indexOf(null);
    if (idx < 0) {
      this.toast('Хранилище заполнено', 'warn');
      this.audio.play('deny');
      return false;
    }
    char.stash[idx] = item;
    char.inventory[invIndex] = null;
    this.audio.play('stash');
    this.onInventoryChanged();
    return true;
  }

  moveFromStash(stashIndex: number): boolean {
    const char = this.char;
    if (!char) return false;
    const item = char.stash[stashIndex];
    if (!item) return false;
    const idx = char.inventory.indexOf(null);
    if (idx < 0) {
      this.toast('Инвентарь полон', 'warn');
      this.audio.play('deny');
      return false;
    }
    char.inventory[idx] = item;
    char.stash[stashIndex] = null;
    this.audio.play('stash');
    this.onInventoryChanged();
    return true;
  }

  buyItem(npcId: string, stockIndex: number): boolean {
    const char = this.char;
    if (!char) return false;
    const stock = this.vendorStocks[npcId];
    if (!stock) return false;
    const item = stock[stockIndex];
    if (!item) return false;
    const price = buyPriceFor(item);
    if (char.gold < price) {
      this.toast('Недостаточно золота', 'warn');
      this.audio.play('deny');
      return false;
    }
    const idx = char.inventory.indexOf(null);
    if (idx < 0) {
      this.toast('Инвентарь полон', 'warn');
      this.audio.play('deny');
      return false;
    }
    char.gold -= price;
    stock.splice(stockIndex, 1);
    char.inventory[idx] = item;
    this.ui.markItemNew(item.uid);
    this.audio.play('shopBuy');
    this.onInventoryChanged();
    return true;
  }

  sellItem(invIndex: number, npcId: string): boolean {
    const char = this.char;
    if (!char) return false;
    const stock = this.vendorStocks[npcId];
    if (!stock) return false;
    const item = char.inventory[invIndex];
    if (!item) return false;
    if (item.locked) {
      this.toast('Предмет закреплён', 'warn');
      this.audio.play('deny');
      return false;
    }
    const price = sellPriceFor(item);
    char.inventory[invIndex] = null;
    char.gold += price;
    this.audio.play('shopSell');
    this.toast(`Продано: ${item.name} (+${price})`, 'info');
    this.onInventoryChanged();
    return true;
  }

  /** Сортирует сумку на месте; вызывающий сам перепривязывает выделение и зовёт onInventoryChanged. */
  sortInventory(preset: SortPreset, dir: SortDir): boolean {
    if (!this.char) return false;
    sortItems(this.char.inventory, preset, dir);
    return true;
  }

  compactInventory(): boolean {
    if (!this.char) return false;
    compactItems(this.char.inventory);
    return true;
  }

  sortStash(preset: SortPreset, dir: SortDir): boolean {
    if (!this.char) return false;
    sortItems(this.char.stash, preset, dir);
    return true;
  }

  compactStash(): boolean {
    if (!this.char) return false;
    compactItems(this.char.stash);
    return true;
  }

  toggleItemLock(kind: 'inv' | 'stash', index: number): boolean {
    const char = this.char;
    if (!char) return false;
    const item = (kind === 'stash' ? char.stash : char.inventory)[index];
    if (!item) return false;
    item.locked = !item.locked;
    this.audio.play('ui');
    this.onInventoryChanged();
    return true;
  }

  /** Массовая продажа незакреплённых предметов одной редкости (только обычные/магические/редкие). */
  sellJunk(npcId: string, rarity: 'common' | 'magic' | 'rare'): number {
    const char = this.char;
    if (!char || !this.vendorStocks[npcId]) return 0;
    let count = 0;
    let total = 0;
    for (let i = 0; i < char.inventory.length; i++) {
      const item = char.inventory[i];
      if (!item || item.locked || item.rarity !== rarity) continue;
      count++;
      total += sellPriceFor(item);
      char.inventory[i] = null;
    }
    if (count === 0) return 0;
    char.gold += total;
    this.audio.play('shopSell');
    this.toast(`Продано предметов: ${count} (+${total})`, 'info');
    this.onInventoryChanged();
    return count;
  }

  onInventoryChanged(): void {
    this.saveSoon();
    this.ui.refreshPanels();
  }

  onGoldOrInventoryChanged(): void {
    this.saveSoon();
    this.ui.refreshPanels();
  }

  saveSoon(): void {
    if (this.saveTimer <= 0) this.saveTimer = 0.7;
  }

  saveGame(): void {
    if (this.char && this.state === 'playing') writeSave(this.char);
  }

  private onSettingsChanged(): void {
    this.ui.onSettingsChanged();
    const wanted = this.settings.value.skin;
    if (wanted && wanted !== this.render.skins.activeId) void this.applySkin(wanted);
  }

  // ─────────────────────────── HUD-данные ───────────────────────────

  showNumber(pos: Vec2, y: number, text: string, kind: NumberKind): void {
    const s = this.render.worldToScreen(pos.x, y, pos.z);
    if (!s.visible) return;
    this.ui.spawnDamageNumber(s.x, s.y, text, kind);
  }

  toast(text: string, kind: 'info' | 'good' | 'warn' | 'quest' = 'info'): void {
    this.ui.toast(text, kind);
  }

  banner(title: string, subtitle: string, kind: 'zone' | 'boss' | 'quest' | 'level' = 'zone'): void {
    this.ui.banner(title, subtitle, kind);
  }

  collectLabels(): LabelEntry[] {
    const out: LabelEntry[] = [];
    if (this.state !== 'playing' || !this.player) return out;
    const p = this.player;

    for (const n of this.npcs) {
      out.push({
        id: `npc_${n.def.id}`,
        x: n.pos.x,
        z: n.pos.z,
        y: 2.55,
        text: n.def.name,
        cls: `label-npc${n.def.role === 'quest' ? ' npc-quest' : ''}`,
        badge: this.quests.badgeForNpc(n.def.id),
        onClick: () => this.onLabelClickNpc(n.def.id),
      });
    }

    for (const pv of this.portalVisuals) {
      out.push({
        id: `portal_${pv.kind}`,
        x: pv.pos.x,
        z: pv.pos.z,
        y: 3.55,
        text: pv.kind === 'rift' ? 'Портал Разлома' : 'Выход в Ковчег',
        cls: `label-portal${pv.kind === 'exit' ? ' portal-exit' : ''}`,
        onClick: () => this.onLabelClickPortal(pv.kind),
      });
    }

    for (const d of this.loot.drops) {
      if (d.kind === 'item' && d.item) {
        out.push({
          id: `drop_${d.id}`,
          x: d.pos.x,
          z: d.pos.z,
          y: 1.4,
          text: d.item.name,
          cls: `label-loot rarity-${d.item.rarity}`,
          onClick: () => this.onLabelClickDrop(d.id),
        });
      }
    }

    for (const e of this.enemies) {
      if (e.dead || !e.elite || e.isBoss) continue;
      if (dist(e.pos, p.pos) > 26) continue;
      out.push({
        id: `enemy_${e.uid}`,
        x: e.pos.x,
        z: e.pos.z,
        y: 2.2 * e.scale + 0.5,
        text: e.name,
        cls: 'label-elite',
        bar: { frac: clamp(e.hp / e.maxHp, 0, 1), color: e.affixes[0]?.color ?? '#ffd24a' },
      });
    }
    return out;
  }

  // ─────────────────────────── Игровой цикл ───────────────────────────

  frame(dt: number): void {
    if (this.disposed) return;
    this.input.update();
    const active = this.state === 'playing' && this.panel === null;
    const p = this.player;

    if (this.state === 'playing' && this.panel === null && p && !p.dead) {
      const danger =
        !!this.activeBoss && !this.activeBoss.dead
          ? true
          : this.enemies.some((e) => !e.dead && e.aggro && dist(e.pos, p.pos) < 16);
      this.audio.setCombat(danger);
      this.audio.setLowHealth(p.hp / Math.max(1, p.stats.life) < 0.3);
    } else {
      this.audio.setCombat(false);
      this.audio.setLowHealth(false);
    }

    if (active && p) {
      this.handleInput();
      if (p && !p.dead) this.updateWorld(dt);
    } else if (this.state === 'playing' && this.panel !== null) {
      // Пауза: только визуальная полировка.
      this.tickVisuals(dt);
    } else if (this.state !== 'playing') {
      this.tickVisuals(dt);
    }

    // Камера.
    if (this.state === 'playing' && p) {
      this.render.updateCamera(dt, p.pos.x, p.pos.z, 0, 0);
    } else {
      this.render.updateCamera(dt, 0, 0);
    }

    if (this.state === 'playing' && p) {
      this.ui.updateHUD(dt, active);
      this.fx.setAmbientCenter(p.pos);
    } else {
      this.fx.setAmbientCenter(this.titleCenter);
    }
  }

  private tickVisuals(dt: number): void {
    if (this.zoneView) this.zoneView.update(dt);
    for (const pv of this.portalVisuals) pv.visual.update(dt);
    for (const n of this.npcs) n.model.update(dt);
  }

  private updateWorld(dt: number): void {
    const p = this.player;
    const char = this.char;
    if (!p || !char) return;

    this.time += dt;
    this.tickVisuals(dt);
    char.playTime += dt;
    if (this.rift) this.rift.timer += dt;

    p.update(dt);
    this.combat.update(dt);
    this.fx.update(dt);

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      e.update(dt);
      if (e.removeMe) {
        if (e === this.clickAttackTarget) this.clickAttackTarget = null;
        if (e === this.activeBoss) this.activeBoss = null;
        e.cleanup();
        this.enemies.splice(i, 1);
      }
    }
    this.loot.update(dt);

    // Канал портала в Ковчег (Diablo 3): движение прерывает, по завершении — выход из Разлома.
    if (this.portalCast > 0) {
      if (p.model.moving > 0.12) {
        this.interruptTownPortal();
      } else {
        this.portalCast -= dt;
        if (this.portalCast <= 0) {
          this.portalCast = 0;
          this.exitRift();
          this.toast('Портал в Ковчег перенёс вас в убежище', 'info');
          return;
        }
      }
    }

    if (this.pendingInteract) {
      const pi = this.pendingInteract;
      if (pi.kind === 'npc') {
        const npc = this.npcs.find((n) => n.def.id === pi.id);
        if (!npc) this.pendingInteract = null;
        else if (dist(p.pos, npc.pos) <= 3.4) {
          this.pendingInteract = null;
          p.movePath = [];
          p.moveTarget = null;
          this.interactNpc(npc.def.id);
        }
      } else if (pi.kind === 'portal') {
        const portal = this.portalVisuals.find((pv) => pv.kind === pi.id);
        if (!portal) this.pendingInteract = null;
        else if (dist(p.pos, portal.pos) <= 3.4) {
          this.pendingInteract = null;
          p.movePath = [];
          p.moveTarget = null;
          this.triggerPortal(portal.kind);
        }
      } else if (pi.kind === 'drop') {
        const drop = this.loot.drops.find((d) => d.id === pi.id);
        if (!drop) this.pendingInteract = null;
        else if (dist(p.pos, drop.pos) <= 2.2) {
          this.pendingInteract = null;
          this.loot.pickup(drop);
        }
      }
    }

    if (this.saveTimer > 0) {
      this.saveTimer -= dt;
      if (this.saveTimer <= 0) this.saveGame();
    }
  }

  dispose(): void {
    this.disposed = true;
    this.player?.dispose();
    for (const e of this.enemies) e.cleanup();
    this.loot.dispose();
    this.combat.reset();
    this.zoneView?.dispose();
    for (const n of this.npcs) n.model.dispose();
    for (const pv of this.portalVisuals) pv.visual.dispose();
    this.input.dispose();
    this.ui.dispose();
    this.render.dispose();
  }
}

function padArray<T>(arr: (T | null)[] | undefined, size: number): (T | null)[] {
  const out: (T | null)[] = new Array(size).fill(null);
  if (arr) for (let i = 0; i < Math.min(size, arr.length); i++) out[i] = arr[i] ?? null;
  return out;
}
