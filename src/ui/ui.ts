import { CLASSES, CLASS_LIST, MAIN_STAT_NAMES, type ClassDef } from '../content/classes';
import type { CharacterData, ClassId, EquipSlot, Item, ItemRarity, ItemSlotKind, LabelEntry, NumberKind, PanelName } from '../types';
import type { SortDir, SortPreset } from '../game/inventory';
import { clamp } from '../types';
import type { Game } from '../game/game';
import { xpToNext, attributePointsAvailable, skillPointsAvailable } from '../game/stats';
import { DIFFICULTIES } from '../content/difficulties';
import { SKILLS, skillsForClass, skillExtraRank, skillEffectiveCooldown, skillEffectiveCost, skillEffectiveGain } from '../content/skills';
import { GAME_INFO } from '../content/changelog';
import { NPC_MAP } from '../content/npcs';
import { iconSvg } from '../content/icons';
import { loadSave } from '../core/save';
import {
  POTION_BASE_CD,
  POTION_BASE_HEAL,
  POTION_KILLS_PER_CHARGE,
  POTION_MAX_CHARGES,
  TOWN_PORTAL_CAST_TIME,
} from '../core/gameplay';
import { drawZoneMap } from './minimap';
import { mountPanel } from './panels';

export type Selection =
  | { kind: 'inv'; index: number }
  | { kind: 'equip'; slot: EquipSlot }
  | { kind: 'vendor'; index: number }
  | { kind: 'stash'; index: number };

interface LabelDom {
  el: HTMLDivElement;
  textEl: HTMLSpanElement;
  badgeEl: HTMLSpanElement;
  barEl: HTMLSpanElement;
  barFillEl: HTMLElement;
  entry: LabelEntry;
  lastCls: string;
  lastText: string;
  lastBadge: string;
}

interface SkillSlotDom {
  el: HTMLButtonElement;
  skillId: string;
  slot: number;
  keyEl: HTMLElement;
  keySig: string;
}

const KEY_LABELS: Record<string, string[]> = {
  kb: ['ЛКМ', 'ПКМ', '1', '2', '3', '4'],
  gamepad: ['RT', 'LT', 'X', 'Y', 'RB', 'LB'],
  touch: ['', '', '', '', '', ''],
};

export class UI {
  readonly game: Game;
  selection: Selection | null = null;
  panelName: PanelName | null = null;
  panelEl: HTMLElement | null = null;
  sortPreset: SortPreset = 'rarity';
  sortDir: SortDir = 'desc';
  filterSlot: ItemSlotKind | 'all' = 'all';
  filterRarity: ItemRarity | 'all' = 'all';
  readonly newItems = new Set<string>();
  private panelHost: HTMLElement | null = null;

  private readonly hud: HTMLElement;
  private readonly screens: HTMLElement;
  private readonly labelsRoot: HTMLElement;
  private readonly dmgLayer: HTMLElement;
  private readonly tooltip: HTMLElement;
  private readonly fade: HTMLElement;

  private el: Record<string, HTMLElement> = {};
  private skillSlots: SkillSlotDom[] = [];
  private builtClass: ClassId | null = null;
  private lastDevice = '';
  private cache = new Map<string, string>();
  private labelMap = new Map<string, LabelDom>();
  private dmgPool: HTMLDivElement[] = [];
  private dmgIdx = 0;
  private buffSig = '';
  private bannerTimer = 0;
  private minimapAccum = 0;
  private zoneSig = '';
  private questSig = '';
  private touchActive = false;
  private forcedTouch = false;
  private titleVisible = false;
  private toastCount = 0;

  // Состояние экрана выбора класса.
  private csClass: ClassId = 'breacher';
  private csDiff = 0;

  constructor(game: Game) {
    this.game = game;
    this.hud = document.getElementById('hud')!;
    this.screens = document.getElementById('screens')!;
    this.labelsRoot = document.getElementById('world-labels')!;
    this.dmgLayer = document.getElementById('dmg-layer')!;
    this.tooltip = document.getElementById('tooltip')!;
    this.fade = document.getElementById('fade')!;
    this.buildHud();
    this.fade.style.opacity = '0';
  }

  private byId<T extends HTMLElement = HTMLElement>(id: string): T {
    const e = document.getElementById(id);
    if (!e) throw new Error(`UI element #${id} not found`);
    return e as T;
  }

  private buildHud(): void {
    this.hud.innerHTML = `
      <div class="hud-top-left">
        <div id="quest-tracker" class="quest-tracker"></div>
      </div>
      <div class="hud-top-right">
        <div class="zone-info"><span id="zone-name">Ковчег</span><span id="zone-sub"></span></div>
        <div class="minimap-frame"><canvas id="minimap" width="196" height="150"></canvas></div>
        <div id="fps-label" class="fps-label"></div>
      </div>
      <div id="boss-bar" class="boss-bar hidden">
        <div class="boss-title-row"><span id="boss-name"></span><span id="boss-sub"></span></div>
        <div class="bar boss-track"><div id="boss-fill" class="bar-fill boss-fill"></div></div>
      </div>
      <div id="rift-bar" class="rift-bar hidden">
        <div class="rift-info"><span id="rift-depth"></span><span id="rift-timer"></span></div>
        <div class="bar rift-track"><div id="rift-fill" class="bar-fill rift-fill"></div></div>
      </div>
      <div id="cast-bar" class="cast-bar hidden">
        <div class="cast-info"><span id="cast-title">Портал в Ковчег</span><span id="cast-time"></span></div>
        <div class="bar cast-track"><div id="cast-fill" class="bar-fill cast-fill"></div></div>
        <div class="cast-sub">Не двигайтесь и не получайте урон · T / кнопка — отменить</div>
      </div>
      <div id="banner" class="banner hidden"><div id="banner-title" class="banner-title"></div><div id="banner-sub" class="banner-sub"></div></div>
      <div id="interact-hint" class="interact-hint hidden"></div>
      <div class="hud-bottom">
        <div class="orb-col left">
          <div class="orb orb-life" id="orb-life">
            <div class="orb-fill" id="life-fill"></div>
            <div class="orb-gloss"></div>
            <div class="orb-text" id="life-text">0 / 0</div>
            <div class="orb-name">Здоровье</div>
          </div>
        </div>
        <div class="hud-center">
          <div id="buff-row" class="buff-row"></div>
          <div id="skillbar" class="skillbar"></div>
          <div class="utility-row">
            <button id="btn-evade" class="util-btn" title="Уклонение (Space / B / LB)"><span class="util-ico">${iconSvg('roll')}</span><span class="util-key" id="evade-key">Space</span><span class="util-cd" id="evade-cd"></span></button>
            <button id="btn-potion" class="util-btn potion" title="Зелье (Q): 3 заряда, лечит 40% здоровья; заряды восстанавливаются за убийства и у лекаря"><span class="util-ico">${iconSvg('potion')}</span><span class="util-key" id="potion-key">Q</span><span class="potion-charges" id="potion-charges"></span><span class="util-cd" id="potion-cd"></span><i class="potion-recharge" id="potion-recharge"></i></button>
            <button id="btn-portal" class="util-btn hidden" title="Портал в Ковчег (T / R3): канал 3 с, прерывается движением, уроном или навыком; T — отменить"><span class="util-ico">${iconSvg('portal')}</span><span class="util-key">T</span><span class="util-cd" id="portal-cd"></span></button>
            <button id="btn-interact" class="util-btn touch-extra" title="Взаимодействие (E / A)"><span class="util-ico">${iconSvg('talk')}</span><span class="util-key">E</span></button>
          </div>
          <div class="xp-bar"><div id="xp-fill" class="xp-fill"></div><span id="level-text">Ур. 1</span><span class="xp-label">Опыт</span></div>
        </div>
        <div class="orb-col right">
          <div class="orb orb-res" id="orb-res">
            <div class="orb-fill" id="res-fill"></div>
            <div class="orb-gloss"></div>
            <div class="orb-text" id="res-text">0 / 0</div>
            <div class="orb-name" id="res-name">Ресурс</div>
          </div>
        </div>
        <div class="hud-side">
          <div class="hud-menu">
            <button class="hud-menu-btn" data-panel="character" title="Персонаж (C)">${iconSvg('helm')}<span>Персонаж</span><kbd>C</kbd><span class="menu-badge hidden" id="character-badge"></span></button>
            <button class="hud-menu-btn" data-panel="inventory" title="Инвентарь (I)">${iconSvg('bag')}<span>Инвентарь</span><kbd>I</kbd></button>
            <button class="hud-menu-btn" data-panel="skills" title="Навыки (K)">${iconSvg('book')}<span>Навыки</span><kbd>K</kbd><span class="menu-badge hidden" id="skills-badge"></span></button>
            <button class="hud-menu-btn" data-panel="quests" title="Задания (J)">${iconSvg('quest')}<span>Задания</span><kbd>J</kbd></button>
            <button class="hud-menu-btn" data-panel="map" title="Карта (M)">${iconSvg('map')}<span>Карта</span><kbd>M</kbd></button>
          </div>
        </div>
      </div>
    `;
    for (const id of [
      'quest-tracker', 'zone-name', 'zone-sub', 'minimap', 'fps-label', 'boss-bar', 'boss-name', 'boss-sub', 'boss-fill',
      'rift-bar', 'rift-depth', 'rift-timer', 'rift-fill', 'cast-bar', 'cast-title', 'cast-time', 'cast-fill',
      'banner', 'banner-title', 'banner-sub', 'interact-hint',
      'toast-stack', 'orb-life', 'life-fill', 'life-text', 'orb-res', 'res-fill', 'res-text', 'res-name', 'buff-row',
      'skillbar', 'btn-evade', 'btn-potion', 'btn-portal', 'btn-interact', 'evade-cd', 'potion-cd', 'portal-cd', 'evade-key', 'potion-key',
      'potion-charges', 'potion-recharge', 'character-badge', 'skills-badge',
      'xp-fill', 'level-text',
    ]) {
      this.el[id] = this.byId(id);
    }

    this.hud.querySelectorAll<HTMLButtonElement>('.hud-menu-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const panel = btn.dataset.panel as PanelName | undefined;
        if (!panel) return;
        if (this.game.input.device === 'touch') this.game.input.markTouch();
        this.game.openPanel(panel);
      });
    });
    this.el['btn-potion'].addEventListener('click', () => this.game.usePotionFromUI());
    this.el['btn-evade'].addEventListener('click', () => this.game.evadeFromUI());
    this.el['btn-portal'].addEventListener('click', () => this.game.townPortalFromUI());
    this.el['btn-interact'].addEventListener('click', () => this.game.interactFromUI());
  }

  private buildSkillbar(classId: ClassId): void {
    const bar = this.el['skillbar'];
    bar.innerHTML = '';
    this.skillSlots = [];
    const def = CLASSES[classId];
    def.skillIds.forEach((id, slot) => {
      const skill = SKILLS[id];
      if (!skill) return;
      const btn = document.createElement('button');
      btn.className = 'skill-slot';
      btn.dataset.slot = String(slot);
      btn.innerHTML = `<span class="slot-icon">${iconSvg(skill.icon)}</span><span class="slot-key"></span><span class="slot-rank"></span><span class="slot-cd"></span><span class="slot-cdtext"></span><span class="slot-lock">Ур. ${skill.unlockLevel}</span><span class="slot-cost">${skill.cost > 0 ? skill.cost : '+' + skill.gain}</span>`;
      const keyEl = btn.querySelector<HTMLElement>('.slot-key')!;
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (e.pointerType === 'touch') {
          this.game.input.markTouch();
          this.game.input.setTouchSlotHeld(slot, true);
          this.forcedTouch = true;
        }
        this.game.castSlotFromUI(slot);
      });
      const release = () => {
        this.game.input.setTouchSlotHeld(slot, false);
      };
      btn.addEventListener('pointerup', release);
      btn.addEventListener('pointercancel', release);
      btn.addEventListener('pointerleave', release);
      btn.addEventListener('contextmenu', (e) => e.preventDefault());
      bar.appendChild(btn);
      this.skillSlots.push({ el: btn, skillId: id, slot, keyEl, keySig: '' });
    });
    this.lastDevice = '';
  }

  private applyClassTheme(): void {
    const char = this.game.char;
    if (!char) return;
    const def = CLASSES[char.classId];
    this.hud.style.setProperty('--res-color', def.resourceColor);
    this.hud.style.setProperty('--accent', def.palette.accent);
    this.el['res-name'].textContent = def.resourceName;
  }

  // ─────────────────────────── Экраны: титул, выбор класса ───────────────────────────

  private clearScreens(): void {
    this.titleVisible = false;
    for (const child of [...this.screens.children]) {
      if (child.classList.contains('screen-title') || child.classList.contains('screen-class')) child.remove();
    }
  }

  showTitle(): void {
    this.clearScreens();
    const save = loadSave();
    let cont = '';
    if (save) {
      const c = save.char;
      const def = CLASSES[c.classId];
      const n = c.riftsClosed;
      const mod10 = n % 10;
      const mod100 = n % 100;
      const riftsWord = mod10 === 1 && mod100 !== 11 ? 'разлом' : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14) ? 'разлома' : 'разломов';
      cont = `<button class="btn primary title-continue" data-act="continue"><span>Продолжить</span><small>${def.name} · ${c.level} ур. · ${n} ${riftsWord}</small></button>`;
    }
    const skinUi = this.game.render.skins.activeManifest.ui;
    const kicker = skinUi?.titleKicker ?? 'НЕОН-СИТИ · СЕКТОР 7';
    const desc =
      skinUi?.titleDescription ??
      'Бездна прорвала ткань мегаполиса. Пока корпорации считают убытки, охотники Ковчега спускаются в Разломы. Выберите класс, соберите снаряжение — и закройте врата.';
    const div = document.createElement('div');
    div.className = 'screen-title';
    div.innerHTML = `
      <div class="title-inner">
        <div class="title-kicker">${kicker}</div>
        <h1 class="game-title">РАЗЛОМ</h1>
        <div class="game-subtitle">ХРОНИКИ БЕЗДНЫ</div>
        <p class="title-desc">${desc}</p>
        <div class="title-menu">
          ${cont}
          <button class="btn ${save ? '' : 'primary'}" data-act="new">${save ? 'Новая игра' : 'Начать игру'}</button>
          <button class="btn" data-act="settings">Настройки</button>
          <button class="btn" data-act="controls">Управление</button>
          <button class="btn" data-act="about">Ченджлог и создатели</button>
        </div>
        <div class="title-foot">v${GAME_INFO.version} · © 2026 ${GAME_INFO.author.name} (${GAME_INFO.author.alias}) · Babylon.js · Diablo-подобная ARPG · мышь/клавиатура/геймпад/сенсор</div>
      </div>
    `;
    this.screens.appendChild(div);
    this.titleVisible = true;
    div.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.game.audio.unlock();
        this.game.audio.play('ui');
        const act = btn.dataset.act;
        if (act === 'continue') this.game.continueGame();
        else if (act === 'new') this.game.openClassSelect();
        else if (act === 'settings') this.game.openPanel('settings');
        else if (act === 'controls') this.game.openPanel('controls');
        else if (act === 'about') this.game.openPanel('about');
      });
    });
  }

  showClassSelect(): void {
    this.clearScreens();
    this.csClass = 'breacher';
    this.csDiff = 0;
    const div = document.createElement('div');
    div.className = 'screen-class';
    div.innerHTML = `
      <div class="class-head">
        <button class="btn ghost" data-act="back">← Назад</button>
        <div>
          <h2>Выбор класса</h2>
          <div class="class-sub">Четыре охотника — четыре стиля боя. Класс определяет ресурс, навыки и стартовое оружие.</div>
        </div>
      </div>
      <div class="class-layout">
        <div class="class-cards" id="class-cards"></div>
        <div class="class-detail" id="class-detail"></div>
      </div>
      <div class="class-footer">
        <label class="name-field">Имя персонажа
          <input id="char-name" type="text" maxlength="18" placeholder="Странник" autocomplete="off" spellcheck="false" />
        </label>
        <div class="diff-block">
          <div class="diff-label">Сложность</div>
          <div class="diff-row" id="diff-row"></div>
        </div>
        <button class="btn primary big" data-act="start">Войти в Ковчег</button>
      </div>
    `;
    this.screens.appendChild(div);
    this.titleVisible = true;
    this.renderClassSelect(div);

    div.querySelector<HTMLButtonElement>('[data-act="back"]')?.addEventListener('click', () => this.game.backToTitle());
    div.querySelector<HTMLButtonElement>('[data-act="start"]')?.addEventListener('click', () => {
      const nameInput = div.querySelector<HTMLInputElement>('#char-name');
      this.game.startNewGame(this.csClass, this.csDiff, nameInput?.value ?? '');
    });
  }

  private renderClassSelect(root: HTMLElement): void {
    const cards = root.querySelector<HTMLElement>('#class-cards');
    const detail = root.querySelector<HTMLElement>('#class-detail');
    const diffRow = root.querySelector<HTMLElement>('#diff-row');
    if (!cards || !detail || !diffRow) return;
    cards.innerHTML = CLASS_LIST.map((c) => {
      const sel = c.id === this.csClass ? ' selected' : '';
      const firstSkill = SKILLS[c.skillIds[0]];
      const palette = this.game.render.skins.paletteForClass(c.id, c.palette);
      return `<button class="class-card${sel}" data-class="${c.id}" style="--cls-accent:${palette.accent};--cls-res:${c.resourceColor}">
        <span class="class-glyph">${iconSvg(firstSkill?.icon ?? 'rune')}</span>
        <span class="class-card-name">${c.name}</span>
        <span class="class-card-title">${c.title}</span>
        <span class="class-card-role">${c.role}</span>
        <span class="class-card-res" style="color:${c.resourceColor}">${c.resourceName}</span>
      </button>`;
    }).join('');
    const def = CLASSES[this.csClass];
    detail.style.setProperty('--cls-accent', this.game.render.skins.paletteForClass(this.csClass, def.palette).accent);
    detail.innerHTML = `
      <div class="cd-name">${def.name}</div>
      <div class="cd-title">${def.title} · ${def.role}</div>
      <p class="cd-desc">${def.description}</p>
      <div class="cd-facts">
        <div><span>Основная характеристика</span><b>${MAIN_STAT_NAMES[def.mainStat]}</b></div>
        <div><span>Ресурс</span><b style="color:${def.resourceColor}">${def.resourceName}</b></div>
        <div><span>Здоровье</span><b>${def.baseLife} + ${def.lifePerLevel}/ур.</b></div>
        <div><span>Восстановление ресурса</span><b>${def.resourceRegen > 0 ? def.resourceRegen + ' в сек.' : 'за счёт атак'}</b></div>
      </div>
      <div class="cd-skills">
        ${def.skillIds.map((id, i) => {
          const s = SKILLS[id];
          if (!s) return '';
          return `<div class="cd-skill ${i < 2 ? 'starter' : ''}"><span class="cd-skill-ico">${iconSvg(s.icon)}</span><span class="cd-skill-name">${s.name}</span><span class="cd-skill-lvl">${i < 2 ? 'старт' : s.unlockLevel + ' ур.'}</span></div>`;
        }).join('')}
      </div>
    `;
    diffRow.innerHTML = DIFFICULTIES.map(
      (d) => `<button class="diff-btn${d.id === this.csDiff ? ' selected' : ''}" data-diff="${d.id}" style="--diff-color:${d.color}">
        <span>${d.name}</span><small>HP ×${d.hpMult} · урон ×${d.dmgMult} · опыт ×${d.xpMult}${d.mf ? ` · магия +${d.mf}%` : ''}</small>
      </button>`,
    ).join('');

    cards.querySelectorAll<HTMLButtonElement>('.class-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.class as ClassId;
        if (!id || id === this.csClass) return;
        this.csClass = id;
        this.game.audio.play('ui');
        this.renderClassSelect(root);
      });
    });
    diffRow.querySelectorAll<HTMLButtonElement>('.diff-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.csDiff = Number(btn.dataset.diff ?? 0);
        this.game.audio.play('ui');
        this.renderClassSelect(root);
      });
    });
  }

  // ─────────────────────────── HUD ───────────────────────────

  showHUD(): void {
    this.clearScreens();
    this.hud.classList.remove('hidden');
    this.cache.clear();
    this.zoneSig = '';
    this.questSig = '';
    this.buffSig = '';
    const char = this.game.char;
    if (char) {
      this.applyClassTheme();
      if (this.builtClass !== char.classId) {
        this.buildSkillbar(char.classId);
        this.builtClass = char.classId;
      }
    }
    this.refreshBuffs();
    this.refreshQuests();
    this.updateTouchVisibility();
    // На сенсоре камера ближе: персонаж и враги крупнее на маленьком экране.
    this.game.render.setZoomAbsolute(this.touchActive ? 14 : 17.5);
  }

  hideHUD(): void {
    this.hud.classList.add('hidden');
    this.clearLabels();
    this.hideTooltip();
    this.game.input.setTouchVisible(false);
  }

  private setCached(key: string, value: string, apply: () => void): void {
    if (this.cache.get(key) === value) return;
    this.cache.set(key, value);
    apply();
  }

  private updateTouchVisibility(): void {
    const s = this.game.settings.value;
    let coarse = false;
    try {
      coarse = window.matchMedia('(pointer: coarse)').matches;
    } catch {
      coarse = false;
    }
    const hasTouch = (navigator.maxTouchPoints ?? 0) > 0 || 'ontouchstart' in window;
    const enabled = s.touchControls === 'on' || (s.touchControls !== 'off' && (this.forcedTouch || coarse || hasTouch));
    this.touchActive = enabled;
    document.body.classList.toggle('touch-ui', enabled);
    const showJoy = enabled && this.game.state === 'playing' && this.game.panel === null;
    this.game.input.setTouchVisible(showJoy);
  }

  onSettingsChanged(): void {
    this.forcedTouch = false;
    this.updateTouchVisibility();
    if (this.panelName && this.panelName !== 'settings') this.refreshPanel();
    if (this.titleVisible && !this.panelName) this.showTitle();
  }

  /** Вызывается после смены темы/скина: сбрасывает кэши и обновляет открытые экраны. */
  onSkinChanged(): void {
    this.cache.clear();
    this.zoneSig = '';
    this.buffSig = '';
    this.updateTouchVisibility();
    if (this.panelName) this.refreshPanel();
    if (this.titleVisible && this.game.state === 'title') {
      this.showTitle();
      // showTitle пересоздаёт титульный экран; возвращаем открытую панель наверх.
      if (this.panelEl) this.screens.appendChild(this.panelEl);
    }
  }

  refreshBuffs(): void {
    const p = this.game.player;
    const row = this.el['buff-row'];
    if (!p) {
      row.innerHTML = '';
      return;
    }
    const sig = p.buffs.map((b) => `${b.id}:${b.duration}`).join('|');
    if (sig === this.buffSig) return;
    this.buffSig = sig;
    if (p.buffs.length === 0) {
      row.innerHTML = '';
      return;
    }
    row.innerHTML = p.buffs
      .map(
        (b) => `<div class="buff-chip" data-buff="${b.id}" title="${b.name}">
          <span class="buff-ico">${iconSvg(b.icon)}</span>
          <span class="buff-time">${Math.ceil(b.remaining)}</span>
          <i class="buff-progress"></i>
        </div>`,
      )
      .join('');
  }

  refreshQuests(): void {
    const tracker = this.el['quest-tracker'];
    if (!tracker) return;
    const game = this.game;
    const views = game.char ? game.quests.views() : [];
    const available = game.char ? game.quests.available() : [];
    const doneCount = game.char ? game.char.quests.completed.length : 0;
    const sig = JSON.stringify(views.map((v) => [v.def.id, v.progress, v.ready])) + `|${doneCount}|${available.map((q) => q.id).join(',')}`;
    if (sig === this.questSig) return;
    this.questSig = sig;
    if (views.length === 0) {
      if (available.length > 0) {
        const giver = NPC_MAP[available[0].giver];
        tracker.innerHTML = `<div class="tracker-empty">Доступно задание: ${giver ? giver.name : 'NPC'} ждёт в Ковчеге.</div>`;
      } else {
        tracker.innerHTML = `<div class="tracker-empty">Все задания выполнены. ${doneCount ? 'Разломы ждут новых героев.' : ''}</div>`;
      }
      return;
    }
    tracker.innerHTML = views
      .slice(0, 2)
      .map((v) => {
        const giver = NPC_MAP[v.def.giver];
        const objs = v.def.objectives
          .map((o, i) => {
            const cur = Math.min(o.target, v.progress[i] ?? 0);
            const done = v.done[i];
            const count = o.target > 1 || !done ? ` <span class="obj-count">${cur}/${o.target}</span>` : '';
            return `<div class="obj ${done ? 'done' : ''}"><span class="obj-mark">${done ? '✓' : '◆'}</span><span>${o.text}${count}</span></div>`;
          })
          .join('');
        const ready = v.ready ? `<div class="quest-ready">Готово к сдаче${giver ? ` — ${giver.name}` : ''}</div>` : '';
        return `<div class="quest-card${v.ready ? ' ready' : ''}"><div class="quest-title">${v.def.title}</div>${objs}${ready}</div>`;
      })
      .join('');
  }

  refreshQuestLog(): void {
    if (this.panelName === 'quests') this.refreshPanel();
  }

  markItemNew(uid: string): void {
    this.newItems.add(uid);
  }

  refreshInventory(): void {
    this.refreshPanel();
  }

  refreshCharacter(): void {
    this.refreshPanel();
  }

  refreshPanels(): void {
    if (this.panelName) this.refreshPanel();
  }

  // ─────────────────────────── Панели ───────────────────────────

  openPanel(name: PanelName): void {
    this.hideTooltip();
    this.selection = null;
    this.panelEl?.remove();
    const overlay = document.createElement('div');
    overlay.className = 'overlay panel-overlay';
    const host = document.createElement('div');
    host.className = 'panel-host';
    overlay.appendChild(host);
    overlay.addEventListener('pointerdown', (e) => {
      if (e.target === overlay && name !== 'death') this.game.closePanel();
    });
    this.screens.appendChild(overlay);
    this.panelEl = overlay;
    this.panelHost = host;
    this.panelName = name;
    this.renderPanelContent();
    this.updateTouchVisibility();
  }

  private renderPanelContent(): void {
    if (!this.panelHost || !this.panelName) return;
    this.panelHost.innerHTML = '';
    mountPanel(this, this.panelName, this.panelHost);
  }

  closePanel(): void {
    this.panelEl?.remove();
    this.panelEl = null;
    this.panelHost = null;
    this.panelName = null;
    this.selection = null;
    this.newItems.clear();
    this.hideTooltip();
    this.updateTouchVisibility();
  }

  refreshPanel(): void {
    if (!this.panelName) return;
    this.hideTooltip();
    this.renderPanelContent();
  }

  // ─────────────────────────── Тултипы ───────────────────────────

  showTooltip(html: string, x: number, y: number): void {
    this.tooltip.innerHTML = html;
    this.tooltip.classList.remove('hidden');
    this.positionTooltip(x, y);
  }

  moveTooltip(x: number, y: number): void {
    if (this.tooltip.classList.contains('hidden')) return;
    this.positionTooltip(x, y);
  }

  private positionTooltip(x: number, y: number): void {
    const rect = this.tooltip.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = x + 20;
    let top = y + 16;
    if (left + rect.width > vw - 8) left = Math.max(8, x - rect.width - 16);
    if (top + rect.height > vh - 8) top = Math.max(8, vh - rect.height - 8);
    this.tooltip.style.left = `${Math.round(left)}px`;
    this.tooltip.style.top = `${Math.round(top)}px`;
  }

  hideTooltip(): void {
    this.tooltip.classList.add('hidden');
  }

  // ─────────────────────────── Всплывающие числа / тосты / баннеры ───────────────────────────

  spawnDamageNumber(x: number, y: number, text: string, kind: NumberKind): void {
    let el = this.dmgPool[this.dmgIdx % 60];
    this.dmgIdx++;
    if (!el) {
      el = document.createElement('div');
      this.dmgPool.push(el);
      this.dmgLayer.appendChild(el);
    }
    el.className = `dmg dmg-${kind}`;
    el.textContent = text;
    el.style.left = `${x.toFixed(1)}px`;
    el.style.top = `${y.toFixed(1)}px`;
    el.style.display = 'block';
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
    const target = el;
    window.setTimeout(() => {
      if (target.style.animation !== 'none') target.style.display = 'none';
    }, 950);
  }

  toast(text: string, kind: 'info' | 'good' | 'warn' | 'quest' = 'info'): void {
    const stack = this.el['toast-stack'];
    if (!stack) {
      this.game.toast(text, kind);
      return;
    }
    while (stack.children.length >= 4) stack.firstElementChild?.remove();
    const div = document.createElement('div');
    div.className = `toast toast-${kind}`;
    div.textContent = text;
    stack.appendChild(div);
    this.toastCount++;
    window.setTimeout(() => {
      div.classList.add('leaving');
      window.setTimeout(() => div.remove(), 350);
    }, 3400);
  }

  banner(title: string, subtitle: string, kind: 'zone' | 'boss' | 'quest' | 'level' = 'zone'): void {
    const banner = this.el['banner'];
    if (!banner) return;
    this.el['banner-title'].textContent = title;
    this.el['banner-sub'].textContent = subtitle;
    banner.className = `banner banner-${kind}`;
    void banner.offsetWidth;
    banner.classList.add('show');
    if (this.bannerTimer) window.clearTimeout(this.bannerTimer);
    this.bannerTimer = window.setTimeout(() => {
      banner.classList.add('hidden');
      banner.classList.remove('show');
    }, 3200);
  }

  // ─────────────────────────── Мировые метки ───────────────────────────

  private createLabelDom(entry: LabelEntry): LabelDom {
    const el = document.createElement('div');
    el.className = `world-label ${entry.cls}`;
    const badge = document.createElement('span');
    badge.className = 'label-badge';
    badge.style.display = 'none';
    const text = document.createElement('span');
    text.className = 'label-text';
    const bar = document.createElement('span');
    bar.className = 'label-bar';
    bar.style.display = 'none';
    const fill = document.createElement('i');
    bar.appendChild(fill);
    el.append(badge, text, bar);
    const dom: LabelDom = { el, textEl: text, badgeEl: badge, barEl: bar, barFillEl: fill, entry, lastCls: '', lastText: '', lastBadge: '' };
    el.addEventListener('pointerdown', (e) => {
      if (!dom.entry.onClick) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.pointerType === 'touch') {
        this.game.input.markTouch();
        this.forcedTouch = true;
        this.updateTouchVisibility();
      }
      this.game.audio.unlock();
      dom.entry.onClick();
    });
    return dom;
  }

  private syncLabels(entries: LabelEntry[]): void {
    const seen = new Set<string>();
    for (const e of entries) {
      seen.add(e.id);
      let dom = this.labelMap.get(e.id);
      if (!dom) {
        dom = this.createLabelDom(e);
        this.labelMap.set(e.id, dom);
        this.labelsRoot.appendChild(dom.el);
      }
      dom.entry = e;
      const pos = this.game.render.worldToScreen(e.x, e.y, e.z);
      if (!pos.visible) {
        dom.el.style.display = 'none';
        continue;
      }
      dom.el.style.display = '';
      dom.el.style.left = `${pos.x.toFixed(1)}px`;
      dom.el.style.top = `${pos.y.toFixed(1)}px`;
      const cls = `world-label ${e.cls}${e.onClick ? ' clickable' : ''}`;
      if (dom.lastCls !== cls) {
        dom.el.className = cls;
        dom.lastCls = cls;
      }
      if (dom.lastText !== e.text) {
        dom.textEl.textContent = e.text;
        dom.lastText = e.text;
      }
      const badge = e.badge ?? '';
      if (dom.lastBadge !== badge) {
        dom.badgeEl.textContent = badge;
        dom.badgeEl.style.display = badge ? '' : 'none';
        dom.lastBadge = badge;
      }
      if (e.bar) {
        dom.barEl.style.display = '';
        dom.barFillEl.style.width = `${Math.round(clamp(e.bar.frac, 0, 1) * 100)}%`;
        dom.barFillEl.style.background = e.bar.color;
      } else {
        dom.barEl.style.display = 'none';
      }
    }
    for (const [id, dom] of [...this.labelMap]) {
      if (!seen.has(id)) {
        dom.el.remove();
        this.labelMap.delete(id);
      }
    }
  }

  clearLabels(): void {
    for (const dom of this.labelMap.values()) dom.el.remove();
    this.labelMap.clear();
  }

  // ─────────────────────────── Покадровое обновление HUD ───────────────────────────

  updateHUD(dt: number, active: boolean): void {
    const game = this.game;
    const p = game.player;
    const char = game.char;
    if (!p || !char) return;
    if (this.hud.classList.contains('hidden')) return;

    if (game.settings.value.touchControls !== 'off' && game.input.device === 'touch' && !this.forcedTouch) {
      this.forcedTouch = true;
      this.updateTouchVisibility();
      game.render.setZoomAbsolute(14);
    }

    // Сферы.
    const lifePct = clamp((p.hp / p.stats.life) * 100, 0, 100);
    this.setCached('life-h', lifePct.toFixed(1), () => {
      this.el['life-fill'].style.height = `${lifePct.toFixed(1)}%`;
      this.el['orb-life'].classList.toggle('low', lifePct < 30);
    });
    this.setCached('life-t', `${Math.ceil(p.hp)}/${Math.round(p.stats.life)}`, () => {
      this.el['life-text'].textContent = `${Math.ceil(p.hp)} / ${Math.round(p.stats.life)}`;
    });
    const resPct = clamp((p.resource / p.stats.resourceMax) * 100, 0, 100);
    this.setCached('res-h', resPct.toFixed(1), () => {
      this.el['res-fill'].style.height = `${resPct.toFixed(1)}%`;
    });
    this.setCached('res-t', `${Math.floor(p.resource)}/${Math.round(p.stats.resourceMax)}`, () => {
      this.el['res-text'].textContent = `${Math.floor(p.resource)} / ${Math.round(p.stats.resourceMax)}`;
    });

    // Опыт и уровень.
    const need = xpToNext(char.level);
    const xpPct = char.level >= 30 ? 100 : clamp((char.xp / need) * 100, 0, 100);
    this.setCached('xp-w', xpPct.toFixed(1), () => {
      this.el['xp-fill'].style.width = `${xpPct.toFixed(1)}%`;
    });
    this.setCached('lvl', String(char.level), () => {
      this.el['level-text'].textContent = char.level >= 30 ? 'Макс. ур.' : `Ур. ${char.level}`;
    });

    // Слоты навыков.
    const dev = game.input.device;
    const keys = KEY_LABELS[dev] ?? KEY_LABELS.kb;
    for (const s of this.skillSlots) {
      const skill = SKILLS[s.skillId];
      if (!skill) continue;
      const key = keys[s.slot] ?? '';
      if (s.keySig !== key) {
        s.keyEl.textContent = key;
        s.keySig = key;
      }
      const locked = char.level < skill.unlockLevel;
      const extra = skillExtraRank(char, skill.id);
      const cost = skillEffectiveCost(skill, extra);
      const gain = skillEffectiveGain(skill, extra);
      const costLabel = cost > 0 ? String(cost) : gain > 0 ? `+${gain}` : '0';
      const rank = locked ? 0 : 1 + extra;
      const remaining = skill.basic ? 0 : p.cooldowns[skill.id] ?? 0;
      const total = skillEffectiveCooldown(skill, extra) * (1 - p.stats.cooldownReduction);
      const cdPct = !locked && !skill.basic && remaining > 0 ? clamp((remaining / Math.max(0.15, total)) * 100, 0, 100) : 0;
      const noRes = !locked && p.resource < cost;
      const cdText = remaining > 0 ? (remaining >= 1 ? String(Math.ceil(remaining)) : remaining.toFixed(1)) : '';
      this.setCached(`sk-${s.slot}`, `${locked}|${cdPct.toFixed(0)}|${noRes}|${cdText}`, () => {
        s.el.classList.toggle('locked', locked);
        s.el.classList.toggle('no-res', noRes);
        s.el.classList.toggle('cooling', cdPct > 0);
        const cdEl = s.el.querySelector<HTMLElement>('.slot-cd');
        if (cdEl) cdEl.style.height = `${cdPct.toFixed(1)}%`;
        const tEl = s.el.querySelector<HTMLElement>('.slot-cdtext');
        if (tEl) tEl.textContent = cdText;
      });
      this.setCached(`sk-rank-${s.slot}`, `${locked}|${rank}`, () => {
        const rEl = s.el.querySelector<HTMLElement>('.slot-rank');
        if (rEl) rEl.textContent = rank > 1 ? `★${rank}` : '';
        s.el.classList.toggle('upgraded', rank > 1);
      });
      this.setCached(`sk-cost-${s.slot}`, costLabel, () => {
        const cEl = s.el.querySelector<HTMLElement>('.slot-cost');
        if (cEl) cEl.textContent = costLabel;
      });
    }
    const evadeKey = dev === 'gamepad' ? 'B' : dev === 'touch' ? '' : 'Space';
    this.setCached('evade-key', evadeKey, () => {
      this.el['evade-key'].textContent = evadeKey;
    });
    const potKey = dev === 'gamepad' ? '◀' : dev === 'touch' ? '' : 'Q';
    this.setCached('pot-key', potKey, () => {
      this.el['potion-key'].textContent = potKey;
    });
    this.setCached('pot-cd', p.potionCd > 0 ? p.potionCd.toFixed(1) : '', () => {
      this.el['potion-cd'].textContent = p.potionCd > 0 ? String(Math.ceil(p.potionCd)) : '';
      this.el['btn-potion'].classList.toggle('cooling', p.potionCd > 0);
    });
    this.setCached(
      'pot-charges',
      `${p.potionCharges}|${p.potionKillProgress}|${Math.round((p.stats.special.potionBonus ?? 0) * 100)}|${p.stats.special.potionCdReduce ?? 0}`,
      () => {
        const charges = clamp(p.potionCharges, 0, POTION_MAX_CHARGES);
        this.el['potion-charges'].textContent = `${charges}/${POTION_MAX_CHARGES}`;
        this.el['btn-potion'].classList.toggle('empty', charges <= 0);
        const prog = charges >= POTION_MAX_CHARGES ? 0 : clamp((p.potionKillProgress / POTION_KILLS_PER_CHARGE) * 100, 0, 100);
        this.el['potion-recharge'].style.width = `${prog.toFixed(1)}%`;
        const healPct = Math.round((POTION_BASE_HEAL + (p.stats.special.potionBonus ?? 0)) * 100);
        const cd = Math.max(1, POTION_BASE_CD - (p.stats.special.potionCdReduce ?? 0));
        this.el['btn-potion'].title = `Зелье (Q): ${charges}/${POTION_MAX_CHARGES} зарядов, +${healPct}% здоровья, откат ${cd} с; заряды восстанавливаются за убийства (${POTION_KILLS_PER_CHARGE}) и у лекаря`;
      },
    );
    // Кнопка портала в Ковчег видна только в Разломе.
    const inRift = !!game.rift && game.zone != null && !game.zone.hub;
    this.setCached('portal-show', inRift ? '1' : '0', () => {
      this.el['btn-portal'].classList.toggle('hidden', !inRift);
    });
    const portalCd = game.portalCast > 0 ? String(Math.ceil(game.portalCast)) : '';
    this.setCached('portal-cd', inRift + '|' + portalCd, () => {
      this.el['portal-cd'].textContent = portalCd;
      this.el['btn-portal'].classList.toggle('cooling', game.portalCast > 0);
    });
    const casting = game.portalCast > 0;
    this.setCached('cast-bar', casting ? game.portalCast.toFixed(1) : '0', () => {
      this.el['cast-bar'].classList.toggle('hidden', !casting);
      if (!casting) return;
      const elapsedPct = clamp(((TOWN_PORTAL_CAST_TIME - game.portalCast) / TOWN_PORTAL_CAST_TIME) * 100, 0, 100);
      this.el['cast-fill'].style.width = `${elapsedPct.toFixed(1)}%`;
      this.el['cast-time'].textContent = `${Math.max(0, game.portalCast).toFixed(1)} с`;
    });
    const attrPts = attributePointsAvailable(char);
    this.setCached('badge-attr', String(attrPts), () => {
      const badge = this.el['character-badge'];
      badge.textContent = attrPts > 0 ? String(attrPts) : '';
      badge.classList.toggle('hidden', attrPts <= 0);
    });
    const skillPts = skillPointsAvailable(char);
    this.setCached('badge-skills', String(skillPts), () => {
      const badge = this.el['skills-badge'];
      badge.textContent = skillPts > 0 ? String(skillPts) : '';
      badge.classList.toggle('hidden', skillPts <= 0);
    });
    this.setCached('ev-cd', p.evadeCd > 0 ? p.evadeCd.toFixed(1) : '', () => {
      this.el['evade-cd'].textContent = p.evadeCd > 0 ? String(Math.ceil(p.evadeCd)) : '';
      this.el['btn-evade'].classList.toggle('cooling', p.evadeCd > 0);
    });

    // Баффы.
    for (const b of p.buffs) {
      const chip = this.el['buff-row'].querySelector<HTMLElement>(`[data-buff="${b.id}"]`);
      if (!chip) continue;
      const timeEl = chip.querySelector<HTMLElement>('.buff-time');
      const t = String(Math.max(0, Math.ceil(b.remaining)));
      if (timeEl && timeEl.textContent !== t) timeEl.textContent = t;
      const prog = chip.querySelector<HTMLElement>('.buff-progress');
      if (prog) prog.style.width = `${Math.round(clamp(b.remaining / Math.max(0.01, b.duration), 0, 1) * 100)}%`;
    }

    // Зона и миникарта.
    const diff = DIFFICULTIES[clamp(char.difficulty, 0, DIFFICULTIES.length - 1)];
    const zSig = `${game.zone.seed}|${game.zone.name}|${game.zone.subtitle}|${diff.name}`;
    if (zSig !== this.zoneSig) {
      this.zoneSig = zSig;
      this.el['zone-name'].textContent = game.zone.name;
      this.el['zone-sub'].textContent = `${game.zone.subtitle} · ${diff.name}`;
    }
    this.minimapAccum += dt;
    if (this.minimapAccum > 0.1) {
      this.minimapAccum = 0;
      const canvas = this.el['minimap'] as unknown as HTMLCanvasElement;
      drawZoneMap(canvas, game, 'minimap');
    }

    // Босс.
    const boss = game.activeBoss;
    if (boss && !boss.dead) {
      this.setCached('boss-show', '1', () => this.el['boss-bar'].classList.remove('hidden'));
      this.setCached('boss-name', boss.name, () => {
        this.el['boss-name'].textContent = boss.name;
        this.el['boss-sub'].textContent = boss.title || 'Хранитель Разлома';
      });
      const hpPct = clamp((boss.hp / boss.maxHp) * 100, 0, 100);
      this.setCached('boss-hp', hpPct.toFixed(1), () => {
        this.el['boss-fill'].style.width = `${hpPct.toFixed(1)}%`;
      });
    } else {
      this.setCached('boss-show', '0', () => this.el['boss-bar'].classList.add('hidden'));
    }

    // Разлом.
    const rift = game.rift;
    if (rift && !rift.guardianKilled) {
      this.setCached('rift-show', '1', () => this.el['rift-bar'].classList.remove('hidden'));
      const elapsed = Math.floor(rift.timer);
      const mm = Math.floor(elapsed / 60);
      const ss = elapsed % 60;
      const rSig = `${rift.depth}|${diff.name}|${mm}:${ss}`;
      this.setCached('rift-info', rSig, () => {
        this.el['rift-depth'].textContent = `РАЗЛОМ · Глубина ${rift.depth} · ${diff.name}`;
        this.el['rift-timer'].textContent = `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
      });
      const prog = clamp((rift.progress / Math.max(1, rift.quota)) * 100, 0, 100);
      this.setCached('rift-prog', prog.toFixed(1), () => {
        this.el['rift-fill'].style.width = `${prog.toFixed(1)}%`;
      });
    } else {
      this.setCached('rift-show', '0', () => this.el['rift-bar'].classList.add('hidden'));
    }

    // FPS.
    const fpsText = game.settings.value.showFps ? `FPS ${Math.round(game.render.getFps())}` : '';
    this.setCached('fps', fpsText, () => {
      this.el['fps-label'].textContent = fpsText;
    });

    // Подсказка взаимодействия.
    let hint = '';
    if (active && game.portalCast > 0) {
      hint = `Портал в Ковчег: ${game.portalCast.toFixed(1)} с — не двигайтесь, T — отменить`;
    } else if (active) {
      const prefix = dev === 'touch' ? 'Коснитесь' : 'E';
      let bestDrop: { d: number; name: string } | null = null;
      for (const d of game.loot.drops) {
        const dd = Math.hypot(d.pos.x - p.pos.x, d.pos.z - p.pos.z);
        if (dd <= 3.0 && (!bestDrop || dd < bestDrop.d)) {
          bestDrop = { d: dd, name: d.kind === 'item' ? d.item?.name ?? 'предмет' : d.kind === 'gold' ? 'золото' : 'сфера здоровья' };
        }
      }
      if (bestDrop) hint = `${prefix} — подобрать: ${bestDrop.name}`;
      else {
        for (const n of game.npcs) {
          if (Math.hypot(n.pos.x - p.pos.x, n.pos.z - p.pos.z) <= 3.4) {
            hint = `${prefix} — ${n.def.name}`;
            break;
          }
        }
        if (!hint) {
          for (const pv of game.portalVisuals) {
            if (Math.hypot(pv.pos.x - p.pos.x, pv.pos.z - p.pos.z) <= 3.5) {
              hint = pv.kind === 'rift' ? `${prefix} — открыть портал Разлома` : `${prefix} — выйти в Ковчег`;
              break;
            }
          }
        }
      }
    }
    this.setCached('hint', hint, () => {
      this.el['interact-hint'].textContent = hint;
      this.el['interact-hint'].classList.toggle('hidden', hint === '');
    });

    // Метки в мире.
    if (active) {
      this.syncLabels(game.collectLabels());
    } else {
      for (const dom of this.labelMap.values()) dom.el.style.display = 'none';
    }
  }

  dispose(): void {
    if (this.bannerTimer) window.clearTimeout(this.bannerTimer);
    this.clearLabels();
    this.hideTooltip();
    this.hud.innerHTML = '';
    this.screens.innerHTML = '';
    this.labelsRoot.innerHTML = '';
    this.dmgLayer.innerHTML = '';
  }
}

/** Суммарное описание персонажа для заголовков панелей. */
export function charSummary(char: CharacterData): string {
  const def = CLASSES[char.classId];
  return `${char.name} · ${def.name} · ${char.level} ур.`;
}

export function classDefFor(id: ClassId): ClassDef {
  return CLASSES[id];
}
