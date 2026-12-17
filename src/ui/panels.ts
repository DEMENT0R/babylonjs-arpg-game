import type { CharacterData, EquipSlot, Item, ItemRarity, ItemSlotKind, MainStat, PanelName } from '../types';
import type { UI, Selection } from './ui';
import { CLASSES, MAIN_STAT_NAMES } from '../content/classes';
import { DIFFICULTIES, getDifficulty } from '../content/difficulties';
import { QUESTS, QUEST_MAP } from '../content/quests';
import { NPC_MAP } from '../content/npcs';
import {
  SKILLS,
  SKILL_EXTRA_RANK_MAX,
  SKILL_RANK_MAX,
  skillEffectiveCooldown,
  skillEffectiveCost,
  skillEffectiveGain,
  skillExtraRank,
  skillRankBonusText,
} from '../content/skills';
import { PASSIVE_BRANCHES, PASSIVE_MAP, passiveRank, passivesForClass } from '../content/passives';
import { RARITY_INFO, SLOT_LABELS, EQUIP_SLOT_LABELS } from '../content/items';
import {
  ATTR_SECONDARY_EFFECTS,
  MAIN_STATS,
  attributePointsAvailable,
  attributePointsSpent,
  attributePointsTotal,
  buyPriceFor,
  computeStats,
  sellPriceFor,
  skillPointsAvailable,
  skillPointsSpent,
  skillPointsTotal,
} from '../game/stats';
import { buildScore, RARITY_ORDER, SORT_PRESETS, upgradeHint, type SortPreset } from '../game/inventory';
import { bossForDepth } from '../content/enemies';

import { GAME_INFO, CHANGELOG, CHANGE_LABELS } from '../content/changelog';
import { iconSvg } from '../content/icons';
import { itemIconHtml, itemTooltipHtml, skillTooltipHtml } from './tooltip';
import { drawZoneMap } from './minimap';

type Game = UI['game'];

const EQUIP_ORDER: EquipSlot[] = [
  'weapon',
  'offhand',
  'head',
  'shoulders',
  'chest',
  'wrists',
  'gloves',
  'waist',
  'legs',
  'boots',
  'amulet',
  'ring1',
  'ring2',
];

const TAG_LABELS: Record<string, string> = {
  melee: 'ближний бой',
  ranged: 'дальний бой',
  spell: 'магия',
  aoe: 'по области',
  mobility: 'мобильность',
  buff: 'усиление',
  heal: 'лечение',
};

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function fmtTime(sec: number): string {
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h} ч ${m} мин` : `${m} мин ${s % 60} с`;
}

function charSummary(char: CharacterData): string {
  const def = CLASSES[char.classId];
  return `${esc(char.name)} · ${def.name} · ${char.level} ур.`;
}

function tooltipBind(ui: UI, el: HTMLElement, html: () => string): void {
  el.addEventListener('pointerenter', (e) => {
    if (e.pointerType === 'touch') return;
    ui.showTooltip(html(), e.clientX, e.clientY);
  });
  el.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    ui.moveTooltip(e.clientX, e.clientY);
  });
  el.addEventListener('pointerleave', () => ui.hideTooltip());
}

function panelShell(
  ui: UI,
  name: PanelName,
  title: string,
  sub: string,
  bodyHtml: string,
  footerHtml = '',
  extraCls = '',
): string {
  return `<div class="panel panel-${name} ${extraCls}">
    <div class="panel-head">
      <div class="panel-head-text">
        <div class="panel-title">${title}</div>
        <div class="panel-sub">${sub}</div>
      </div>
      <button class="icon-btn panel-close" data-close title="Закрыть (Esc)">${iconSvg('close')}</button>
    </div>
    <div class="panel-body">${bodyHtml}</div>
    ${footerHtml ? `<div class="panel-foot">${footerHtml}</div>` : ''}
  </div>`;
}

function bindShell(host: HTMLElement, ui: UI): void {
  host.querySelectorAll<HTMLElement>('[data-close]').forEach((el) => {
    el.addEventListener('click', () => ui.game.closePanel());
  });
}

function selectedItem(ui: UI): { item: Item; equippedSlot?: EquipSlot } | null {
  const sel = ui.selection;
  const game = ui.game;
  const char = game.char;
  if (!sel || !char) return null;
  if (sel.kind === 'inv') {
    const it = char.inventory[sel.index];
    return it ? { item: it } : null;
  }
  if (sel.kind === 'equip') {
    const it = char.equipment[sel.slot];
    return it ? { item: it, equippedSlot: sel.slot } : null;
  }
  if (sel.kind === 'stash') {
    const it = char.stash[sel.index];
    return it ? { item: it } : null;
  }
  if (sel.kind === 'vendor') {
    const stock = game.vendorStocks[game.vendorNpc ?? ''];
    const it = stock?.[sel.index];
    return it ? { item: it } : null;
  }
  return null;
}

function equipGridHtml(char: CharacterData, sel: Selection | null): string {
  return (
    `<div class="equip-grid">` +
    EQUIP_ORDER.map((slot) => {
      const it = char.equipment[slot];
      const selCls = sel && sel.kind === 'equip' && sel.slot === slot ? ' selected' : '';
      return `<div class="equip-slot ${it ? 'rarity-' + it.rarity : 'empty'}${selCls}" data-slot="${slot}" title="${EQUIP_SLOT_LABELS[slot]}">
        <span class="equip-slot-label">${EQUIP_SLOT_LABELS[slot]}</span>
        <span class="equip-slot-icon">${it ? iconSvg(it.icon) : iconSvg('rune')}</span>
        <span class="equip-slot-name">${it ? esc(it.name) : '—'}</span>
      </div>`;
    }).join('') +
    `</div>`
  );
}

type PanelMode = 'inventory' | 'vendor' | 'stash';

function sectionHeadHtml(titleHtml: string, toolsHtml: string): string {
  return `<div class="section-head"><div class="section-title">${titleHtml}</div>${toolsHtml}</div>`;
}

function itemMatchesFilter(ui: UI, item: Item): boolean {
  return (ui.filterSlot === 'all' || item.slot === ui.filterSlot) && (ui.filterRarity === 'all' || item.rarity === ui.filterRarity);
}

function invCountMuted(ui: UI, char: CharacterData): string {
  const total = char.inventory.filter(Boolean).length;
  if (ui.filterSlot === 'all' && ui.filterRarity === 'all') return `${total} / 60`;
  const shown = char.inventory.filter((it) => it && itemMatchesFilter(ui, it)).length;
  return `${total} / 60 · показано ${shown}`;
}

function gridToolsHtml(ui: UI, opts: { target: 'inv' | 'stash'; filters?: boolean; sell?: boolean }): string {
  const parts: string[] = [];
  const presetOpts = SORT_PRESETS.map((p) => `<option value="${p.id}"${ui.sortPreset === p.id ? ' selected' : ''}>${p.label}</option>`).join('');
  parts.push(`<select class="mini-select" data-sort-preset title="Сортировка">${presetOpts}</select>`);
  parts.push(`<button class="btn mini" data-sort-dir title="${ui.sortDir === 'desc' ? 'По убыванию' : 'По возрастанию'}">${ui.sortDir === 'desc' ? '↓' : '↑'}</button>`);
  parts.push(`<button class="btn mini" data-sort-apply data-target="${opts.target}" title="Отсортировать и убрать пустоты">Сортировать</button>`);
  parts.push(`<button class="btn mini" data-compact data-target="${opts.target}" title="Сдвинуть предметы к началу, сохранив порядок">Сложить</button>`);
  if (opts.filters) {
    const slotOpts = Object.entries(SLOT_LABELS)
      .map(([k, v]) => `<option value="${k}"${ui.filterSlot === k ? ' selected' : ''}>${v}</option>`)
      .join('');
    const rarityOpts = RARITY_ORDER.map((r) => `<option value="${r}"${ui.filterRarity === r ? ' selected' : ''}>${RARITY_INFO[r].label}</option>`).join('');
    parts.push(`<select class="mini-select" data-filter-slot title="Фильтр по типу"><option value="all"${ui.filterSlot === 'all' ? ' selected' : ''}>Все типы</option>${slotOpts}</select>`);
    parts.push(`<select class="mini-select" data-filter-rarity title="Фильтр по редкости"><option value="all"${ui.filterRarity === 'all' ? ' selected' : ''}>Все редкости</option>${rarityOpts}</select>`);
  }
  if (opts.sell) {
    parts.push(`<select class="mini-select" data-sell-rarity title="Массовая продажа"><option value="">Продать…</option><option value="common">Обычные</option><option value="magic">Магические</option><option value="rare">Редкие</option></select>`);
    parts.push(`<button class="btn mini" data-sell-go title="Продать незакреплённые предметы выбранной редкости">Продать</button>`);
  }
  return `<div class="grid-tools">${parts.join('')}</div>`;
}

function invCellHtml(ui: UI, char: CharacterData, item: Item, index: number, kind: 'inv' | 'stash', sel: Selection | null, baseScore: number): string {
  const selected = sel && sel.kind === kind && sel.index === index ? ' selected' : '';
  const hint = upgradeHint(char, item, baseScore);
  const badges =
    (hint ? `<span class="cell-badge ${hint}" title="${hint === 'up' ? 'Сильнее надетого' : 'Слабее надетого'}">${hint === 'up' ? '▲' : '▼'}</span>` : '') +
    (item.locked ? `<span class="cell-lock" title="Закреплён">${iconSvg('shieldFull')}</span>` : '') +
    (ui.newItems.has(item.uid) ? `<span class="cell-new" title="Новый предмет"></span>` : '');
  return `<div class="inv-cell rarity-${item.rarity}${selected}${item.locked ? ' locked' : ''}" data-kind="${kind}" data-index="${index}">${itemIconHtml(item)}${badges}</div>`;
}

function invGridHtml(ui: UI, char: CharacterData, items: (Item | null)[], kind: 'inv' | 'stash', sel: Selection | null): string {
  const baseScore = buildScore(computeStats(char));
  const gridCls = kind === 'stash' ? 'item-grid stash-grid' : 'item-grid';
  if (kind === 'inv' && (ui.filterSlot !== 'all' || ui.filterRarity !== 'all')) {
    const matched: { item: Item; index: number }[] = [];
    items.forEach((it, i) => {
      if (it && itemMatchesFilter(ui, it)) matched.push({ item: it, index: i });
    });
    if (!matched.length) return `<div class="empty-note">Под фильтр ничего не подходит.</div>`;
    return `<div class="${gridCls}">${matched.map(({ item, index }) => invCellHtml(ui, char, item, index, kind, sel, baseScore)).join('')}</div>`;
  }
  const cells = items
    .map((it, i) => (it ? invCellHtml(ui, char, it, i, kind, sel, baseScore) : `<div class="inv-cell empty" data-kind="${kind}" data-index="${i}"></div>`))
    .join('');
  return `<div class="${gridCls}">${cells}</div>`;
}

function stockGridHtml(items: Item[], sel: Selection | null): string {
  return (
    `<div class="item-grid shop-grid">` +
    items
      .map((it, i) => {
        const selected = sel && sel.kind === 'vendor' && sel.index === i ? ' selected' : '';
        return `<div class="inv-cell shop-cell rarity-${it.rarity}${selected}" data-kind="vendor" data-index="${i}">
          ${itemIconHtml(it)}
          <span class="cell-price">${buyPriceFor(it)}</span>
        </div>`;
      })
      .join('') +
    `</div>`
  );
}

function lockButtonHtml(item: Item): string {
  return `<button class="btn ghost" data-act="lock" title="${item.locked ? 'Предмет снова можно продать и выбросить' : 'Защитить предмет от продажи и выброса'}">${item.locked ? 'Снять закрепление' : 'Закрепить'}</button>`;
}

function detailHtml(ui: UI, selData: { item: Item; equippedSlot?: EquipSlot } | null, mode: PanelMode): string {
  const game = ui.game;
  const char = game.char;
  const sel = ui.selection;
  if (!selData || !char || !sel) {
    return `<div class="detail-empty">${iconSvg('loot')}<span>Выберите предмет, чтобы увидеть характеристики и действия</span></div>`;
  }
  const { item, equippedSlot } = selData;
  let buttons = '';
  let tt = '';
  const lockedAttr = item.locked ? ' disabled title="Предмет закреплён"' : '';
  if (mode === 'inventory') {
    if (sel.kind === 'inv') {
      buttons = `<button class="btn primary" data-act="equip">Экипировать</button>${lockButtonHtml(item)}<button class="btn danger" data-act="drop"${lockedAttr}>Выбросить</button>`;
    } else if (sel.kind === 'equip') {
      buttons = `<button class="btn primary" data-act="unequip">Снять</button>`;
    }
    tt = itemTooltipHtml(item, { char, equippedSlot });
  } else if (mode === 'vendor') {
    if (sel.kind === 'vendor') {
      buttons = `<button class="btn primary" data-act="buy">Купить за ${buyPriceFor(item)}</button>`;
      tt = itemTooltipHtml(item, { char, buyPrice: buyPriceFor(item) });
    } else if (sel.kind === 'inv') {
      buttons = `<button class="btn primary" data-act="sell"${lockedAttr}>Продать за ${sellPriceFor(item)}</button>${lockButtonHtml(item)}`;
      tt = itemTooltipHtml(item, { char, equippedSlot });
    }
  } else {
    if (sel.kind === 'stash') {
      buttons = `<button class="btn primary" data-act="toInv">В инвентарь</button>${lockButtonHtml(item)}`;
      tt = itemTooltipHtml(item, { char, equippedSlot, compare: true });
    } else if (sel.kind === 'inv') {
      buttons = `<button class="btn primary" data-act="toStash">В хранилище</button>${lockButtonHtml(item)}`;
      tt = itemTooltipHtml(item, { char });
    }
  }
  return `<div class="detail-tooltip">${tt}</div><div class="detail-actions">${buttons}</div>`;
}

function tryDropItem(ui: UI, idx: number): void {
  const game = ui.game;
  const item = game.char?.inventory[idx];
  if (!item) return;
  if (item.locked) {
    game.toast('Предмет закреплён', 'warn');
    game.audio.play('deny');
    return;
  }
  if ((item.rarity === 'legendary' || item.rarity === 'set') && !window.confirm(`Выбросить «${item.name}»?`)) return;
  ui.selection = null;
  if (!game.dropInventoryItem(idx)) ui.refreshPanel();
}

function trySellItem(ui: UI, idx: number, npcId: string): void {
  const game = ui.game;
  const item = game.char?.inventory[idx];
  if (!item) return;
  if (item.locked) {
    game.toast('Предмет закреплён', 'warn');
    game.audio.play('deny');
    return;
  }
  const price = sellPriceFor(item);
  if ((item.rarity === 'legendary' || item.rarity === 'set') && !window.confirm(`Продать «${item.name}» за ${price} золота?`)) return;
  ui.selection = null;
  if (!game.sellItem(idx, npcId)) ui.refreshPanel();
}

function bindDetailActions(root: HTMLElement, ui: UI): void {
  root.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      const game = ui.game;
      const sel = ui.selection;
      if (!sel) return;
      const act = btn.dataset.act;
      if (act === 'lock' && (sel.kind === 'inv' || sel.kind === 'stash')) {
        game.toggleItemLock(sel.kind, sel.index);
        return;
      }
      if (act === 'equip' && sel.kind === 'inv') {
        ui.selection = null;
        if (!game.equipItem(sel.index)) ui.refreshPanel();
      } else if (act === 'drop' && sel.kind === 'inv') {
        tryDropItem(ui, sel.index);
      } else if (act === 'unequip' && sel.kind === 'equip') {
        ui.selection = null;
        if (!game.unequipItem(sel.slot)) ui.refreshPanel();
      } else if (act === 'sell' && sel.kind === 'inv' && game.vendorNpc) {
        trySellItem(ui, sel.index, game.vendorNpc);
      } else if (act === 'buy' && sel.kind === 'vendor' && game.vendorNpc) {
        ui.selection = null;
        if (!game.buyItem(game.vendorNpc, sel.index)) ui.refreshPanel();
      } else if (act === 'toStash' && sel.kind === 'inv') {
        ui.selection = null;
        if (!game.moveToStash(sel.index)) ui.refreshPanel();
      } else if (act === 'toInv' && sel.kind === 'stash') {
        ui.selection = null;
        if (!game.moveFromStash(sel.index)) ui.refreshPanel();
      }
    });
  });
}

function updateSelectionDom(host: HTMLElement, sel: Selection | null): void {
  host.querySelectorAll<HTMLElement>('.equip-slot[data-slot]').forEach((el) => {
    el.classList.toggle('selected', !!sel && sel.kind === 'equip' && sel.slot === el.dataset.slot);
  });
  host.querySelectorAll<HTMLElement>('.inv-cell[data-kind][data-index]').forEach((el) => {
    const kind = el.dataset.kind;
    const idx = Number(el.dataset.index);
    el.classList.toggle('selected', !!sel && sel.kind === kind && 'index' in sel && sel.index === idx);
  });
}

function renderDetail(host: HTMLElement, ui: UI, mode: PanelMode): void {
  const box = host.querySelector<HTMLElement>('.detail-box');
  if (!box) return;
  box.innerHTML = detailHtml(ui, selectedItem(ui), mode);
  bindDetailActions(box, ui);
}

function applySelection(host: HTMLElement, ui: UI, mode: PanelMode, sel: Selection | null): void {
  ui.selection = sel;
  ui.hideTooltip();
  if (sel && (sel.kind === 'inv' || sel.kind === 'stash')) {
    const it = selectedItem(ui)?.item;
    if (it && ui.newItems.delete(it.uid)) {
      host.querySelector(`.inv-cell[data-kind="${sel.kind}"][data-index="${sel.index}"] .cell-new`)?.remove();
    }
  }
  updateSelectionDom(host, sel);
  renderDetail(host, ui, mode);
}

function sortGrid(ui: UI, target: 'inv' | 'stash', action: 'sort' | 'compact'): void {
  const game = ui.game;
  const char = game.char;
  if (!char) return;
  const arr = target === 'stash' ? char.stash : char.inventory;
  const sel = ui.selection;
  const selUid = sel && sel.kind === target ? (arr[sel.index]?.uid ?? null) : null;
  const ok =
    action === 'sort'
      ? target === 'stash'
        ? game.sortStash(ui.sortPreset, ui.sortDir)
        : game.sortInventory(ui.sortPreset, ui.sortDir)
      : target === 'stash'
        ? game.compactStash()
        : game.compactInventory();
  if (!ok) return;
  if (sel && sel.kind === target && selUid) {
    const idx = arr.findIndex((it) => it?.uid === selUid);
    ui.selection = idx >= 0 ? { kind: target, index: idx } : null;
  }
  game.onInventoryChanged();
}

function clearHiddenSelection(ui: UI): void {
  const sel = ui.selection;
  if (!sel || sel.kind !== 'inv') return;
  const it = ui.game.char?.inventory[sel.index];
  if (it && !itemMatchesFilter(ui, it)) ui.selection = null;
}

function bindGridToolbar(host: HTMLElement, ui: UI): void {
  const game = ui.game;
  const char = game.char;
  if (!char) return;
  host.querySelectorAll<HTMLSelectElement>('[data-sort-preset]').forEach((sel) => {
    sel.addEventListener('change', () => {
      ui.sortPreset = sel.value as SortPreset;
      host.querySelectorAll<HTMLSelectElement>('[data-sort-preset]').forEach((s) => {
        s.value = ui.sortPreset;
      });
    });
  });
  host.querySelectorAll<HTMLButtonElement>('[data-sort-dir]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.sortDir = ui.sortDir === 'desc' ? 'asc' : 'desc';
      host.querySelectorAll<HTMLButtonElement>('[data-sort-dir]').forEach((b) => {
        b.textContent = ui.sortDir === 'desc' ? '↓' : '↑';
        b.title = ui.sortDir === 'desc' ? 'По убыванию' : 'По возрастанию';
      });
    });
  });
  host.querySelectorAll<HTMLButtonElement>('[data-sort-apply]').forEach((btn) => {
    btn.addEventListener('click', () => sortGrid(ui, btn.dataset.target === 'stash' ? 'stash' : 'inv', 'sort'));
  });
  host.querySelectorAll<HTMLButtonElement>('[data-compact]').forEach((btn) => {
    btn.addEventListener('click', () => sortGrid(ui, btn.dataset.target === 'stash' ? 'stash' : 'inv', 'compact'));
  });
  host.querySelectorAll<HTMLSelectElement>('[data-filter-slot]').forEach((sel) => {
    sel.addEventListener('change', () => {
      ui.filterSlot = sel.value as ItemSlotKind | 'all';
      clearHiddenSelection(ui);
      ui.refreshPanel();
    });
  });
  host.querySelectorAll<HTMLSelectElement>('[data-filter-rarity]').forEach((sel) => {
    sel.addEventListener('change', () => {
      ui.filterRarity = sel.value as ItemRarity | 'all';
      clearHiddenSelection(ui);
      ui.refreshPanel();
    });
  });
  host.querySelector<HTMLButtonElement>('[data-sell-go]')?.addEventListener('click', () => {
    const npcId = game.vendorNpc;
    const rarity = host.querySelector<HTMLSelectElement>('[data-sell-rarity]')?.value as 'common' | 'magic' | 'rare' | '' | undefined;
    if (!npcId || !rarity) return;
    const eligible = char.inventory.filter((it): it is Item => !!it && !it.locked && it.rarity === rarity);
    if (!eligible.length) {
      game.toast('Нет подходящих предметов', 'info');
      return;
    }
    const total = eligible.reduce((sum, it) => sum + sellPriceFor(it), 0);
    if (!window.confirm(`Продать предметов: ${eligible.length} за ${total} золота?`)) return;
    ui.selection = null;
    game.sellJunk(npcId, rarity);
  });
}

function bindGridCells(host: HTMLElement, ui: UI, mode: PanelMode): void {
  const game = ui.game;
  const char = game.char;
  if (!char) return;

  if (mode === 'inventory') {
    host.querySelectorAll<HTMLElement>('.equip-slot[data-slot]').forEach((el) => {
      const slot = el.dataset.slot as EquipSlot;
      const item = char.equipment[slot];
      if (!item) return;
      el.addEventListener('click', () => applySelection(host, ui, mode, { kind: 'equip', slot }));
      el.addEventListener('dblclick', () => {
        ui.selection = null;
        if (!game.unequipItem(slot)) ui.refreshPanel();
      });
      tooltipBind(ui, el, () => itemTooltipHtml(item, { char, equippedSlot: slot, compare: false }));
    });
  }

  host.querySelectorAll<HTMLElement>('.inv-cell[data-kind="inv"], .inv-cell[data-kind="stash"]').forEach((el) => {
    const kind = el.dataset.kind as 'inv' | 'stash';
    const idx = Number(el.dataset.index);
    const item = (kind === 'stash' ? char.stash : char.inventory)[idx];
    if (!item) return;
    el.addEventListener('click', () => applySelection(host, ui, mode, { kind, index: idx }));
    el.addEventListener('dblclick', () => {
      if (mode === 'inventory') {
        if (kind !== 'inv') return;
        ui.selection = null;
        if (!game.equipItem(idx)) ui.refreshPanel();
      } else if (mode === 'vendor') {
        if (kind !== 'inv' || !game.vendorNpc) return;
        trySellItem(ui, idx, game.vendorNpc);
      } else {
        ui.selection = null;
        if (kind === 'inv') {
          if (!game.moveToStash(idx)) ui.refreshPanel();
        } else if (!game.moveFromStash(idx)) ui.refreshPanel();
      }
    });
    tooltipBind(ui, el, () => itemTooltipHtml(item, { char }));
  });

  if (mode === 'vendor') {
    host.querySelectorAll<HTMLElement>('.shop-cell').forEach((el) => {
      const idx = Number(el.dataset.index);
      const item = game.vendorStocks[game.vendorNpc ?? '']?.[idx];
      if (!item) return;
      el.addEventListener('click', () => applySelection(host, ui, mode, { kind: 'vendor', index: idx }));
      el.addEventListener('dblclick', () => {
        if (!game.vendorNpc) return;
        ui.selection = null;
        if (!game.buyItem(game.vendorNpc, idx)) ui.refreshPanel();
      });
      tooltipBind(ui, el, () => itemTooltipHtml(item, { char, buyPrice: buyPriceFor(item) }));
    });
  }
}

// ─────────────────────────── Инвентарь ───────────────────────────

function mountInventory(ui: UI, host: HTMLElement): void {
  const game = ui.game;
  const char = game.char;
  if (!char) return;
  if (ui.selection && !selectedItem(ui)) ui.selection = null;
  host.innerHTML = panelShell(
    ui,
    'inventory',
    'Инвентарь',
    `${charSummary(char)} · <span class="gold">${char.gold} золота</span>`,
    `<div class="inv-layout">
      <div class="inv-left">
        <div class="section-title">Экипировка</div>
        ${equipGridHtml(char, ui.selection)}
      </div>
      <div class="inv-right">
        ${sectionHeadHtml(`Сумка <span class="muted">${invCountMuted(ui, char)}</span>`, gridToolsHtml(ui, { target: 'inv', filters: true }))}
        ${invGridHtml(ui, char, char.inventory, 'inv', ui.selection)}
      </div>
    </div>
    <div class="detail-box"></div>`,
    'ЛКМ — выбрать · 2×ЛКМ — экипировать / снять · I или Esc — закрыть',
  );
  bindShell(host, ui);
  bindGridToolbar(host, ui);
  bindGridCells(host, ui, 'inventory');
  renderDetail(host, ui, 'inventory');
}

// ─────────────────────────── Персонаж ───────────────────────────

function mountCharacter(ui: UI, host: HTMLElement): void {
  const game = ui.game;
  const char = game.char;
  const p = game.player;
  if (!char || !p) return;
  const s = p.stats;
  const def = CLASSES[char.classId];
  const alloc = char.attributeAlloc ?? { might: 0, precision: 0, intellect: 0, vitality: 0 };
  const attrAvailable = attributePointsAvailable(char);
  const attrSpent = attributePointsSpent(char);
  const attrTotal = attributePointsTotal(char.level);
  const attrHtml = MAIN_STATS.map((k) => {
    const isMain = k === s.mainStat;
    const allocVal = Math.max(0, Math.floor(Number(alloc[k]) || 0));
    const effects = `${isMain ? '+1% урона · ' : ''}${ATTR_SECONDARY_EFFECTS[k].text} за очко`;
    return `<div class="stat-row attr-row">
      <span class="stat-attr">
        <span>${MAIN_STAT_NAMES[k]}${isMain ? ' <em>основная</em>' : ''}</span>
        <small class="stat-hint">${effects}</small>
      </span>
      <span class="attr-controls">
        <b>${Math.round(s.attributes[k])}${allocVal > 0 ? ` <span class="stat-alloc">+${allocVal}</span>` : ''}</b>
        <button class="stat-add" data-attr-up="${k}" title="Вложить очко: ${MAIN_STAT_NAMES[k]}" ${attrAvailable <= 0 ? 'disabled' : ''}>+</button>
      </span>
    </div>`;
  }).join('');
  const attrPointsBar = `<div class="points-bar${attrAvailable > 0 ? ' has' : ''}">
      <span>Очки характеристик: <b>${attrAvailable}</b> <span class="muted">· вложено ${attrSpent} из ${attrTotal}</span></span>
      ${attrSpent > 0 ? `<button class="btn mini ghost" data-act="reset-attrs">Сбросить</button>` : ''}
    </div>`;
  const row = (label: string, val: string) => `<div class="stat-row"><span>${label}</span><b>${val}</b></div>`;
  const sets = s.setBonuses
    .map(
      (set) => `<div class="set-block"><div class="set-title">${set.setName} <span class="muted">(${set.pieces})</span></div>${set.active
        .map((b) => `<div class="set-line ${b.active ? 'active' : ''}">(${b.pieces}) ${b.text}</div>`)
        .join('')}</div>`,
    )
    .join('');
  const body = `<div class="char-layout">
    <div class="char-left">
      <div class="char-identity">
        <div class="char-name">${esc(char.name)}</div>
        <div class="char-class">${def.name} · ${def.title}</div>
        <div class="char-role">${def.role}</div>
      </div>
      <div class="section-title">Экипировка</div>
      ${equipGridHtml(char, null)}
      <div class="char-buttons">
        <button class="btn" data-open="inventory">Инвентарь</button>
        <button class="btn" data-open="skills">Навыки</button>
      </div>
    </div>
    <div class="char-right">
      <div class="stats-section">
        <h3>Характеристики</h3>
        ${attrPointsBar}
        ${attrHtml}
        ${row('Урон оружия', `${s.weaponMin}–${s.weaponMax}`)}
        ${row('Урон в секунду', `${Math.round(s.weaponAvg * s.weaponSpeed)}`)}
        ${row('Множитель характеристики', `×${s.damageMult.toFixed(2)}`)}
        ${row('Здоровье', String(Math.round(s.life)))}
        ${row(def.resourceName, `${Math.round(s.resourceMax)}`)}
        ${row('Восстановление ресурса', `${s.resourceRegen.toFixed(1)}/с`)}
        ${row('Броня', `${Math.round(s.armor)} (−${Math.round(s.armorReduction * 100)}% урона)`)}
        ${row('Сопротивления', `${Math.round(s.allResist)} (−${Math.round(s.resistReduction * 100)}%)`)}
        ${row('Скорость передвижения', s.moveSpeed.toFixed(1))}
      </div>
      <div class="stats-section">
        <h3>Бой</h3>
        ${row('Шанс критического удара', `${(s.critChance * 100).toFixed(1)}%`)}
        ${row('Урон от критического удара', `+${Math.round(s.critDamage * 100)}%`)}
        ${row('Скорость атаки', `${s.attackSpeed.toFixed(2)}`)}
        ${row('Урон навыков', `+${Math.round(s.skillDamage)}%`)}
        ${row('Сокращение отката', `${Math.round(s.cooldownReduction * 100)}%`)}
        ${row('Здоровье за удар', String(Math.round(s.lifeOnHit)))}
        ${s.special.lifeSteal ? row('Похищение жизни', `${s.special.lifeSteal}%`) : ''}
        ${s.special.thorns ? row('Возврат урона', `${s.special.thorns}%`) : ''}
        ${s.special.critNova ? row('Эхо критического удара', 'активно') : ''}
      </div>
      <div class="stats-section">
        <h3>Добыча и прочее</h3>
        ${row('Находка магии', `+${Math.round(s.magicFind)}%`)}
        ${row('Добыча золота', `+${Math.round(s.goldFind)}%`)}
        ${row('Радиус подбора', `${s.pickupRadius.toFixed(1)} м`)}
        ${row('Убито врагов', String(char.kills))}
        ${row('Закрыто разломов', String(char.riftsClosed))}
        ${row('Макс. глубина', String(char.bestRiftDepth))}
        ${row('Время в игре', fmtTime(char.playTime))}
        ${sets}
      </div>
    </div>
  </div>`;
  host.innerHTML = panelShell(ui, 'character', 'Персонаж', `${charSummary(char)} · ${getDifficulty(char.difficulty).name}`, body, 'C или Esc — закрыть');
  bindShell(host, ui);
  host.querySelectorAll<HTMLButtonElement>('[data-open]').forEach((b) => {
    b.addEventListener('click', () => {
      const target = b.dataset.open as PanelName;
      if (target) game.openPanel(target);
    });
  });
  host.querySelectorAll<HTMLElement>('.equip-slot').forEach((el) => {
    const slot = el.dataset.slot as EquipSlot;
    const item = char.equipment[slot];
    if (!item) return;
    tooltipBind(ui, el, () => itemTooltipHtml(item, { char, equippedSlot: slot, compare: false }));
    el.addEventListener('dblclick', () => {
      game.unequipItem(slot);
      ui.refreshPanel();
    });
  });
  host.querySelectorAll<HTMLButtonElement>('[data-attr-up]').forEach((b) => {
    b.addEventListener('click', () => game.allocateAttribute(b.dataset.attrUp as MainStat));
  });
  host.querySelector<HTMLButtonElement>('[data-act="reset-attrs"]')?.addEventListener('click', () => game.resetAttributes());
}

// ─────────────────────────── Навыки ───────────────────────────

function mountSkills(ui: UI, host: HTMLElement): void {
  const game = ui.game;
  const char = game.char;
  const p = game.player;
  if (!char || !p) return;
  const def = CLASSES[char.classId];
  const keys = ['ЛКМ', 'ПКМ', '1', '2', '3', '4'];
  const points = skillPointsAvailable(char);
  const spent = skillPointsSpent(char);
  const total = skillPointsTotal(char.level);

  const cards = def.skillIds
    .map((id, i) => {
      const skill = SKILLS[id];
      if (!skill) return '';
      const unlocked = char.level >= skill.unlockLevel;
      const extra = skillExtraRank(char, id);
      const rank = unlocked ? 1 + extra : 0;
      const maxed = extra >= SKILL_EXTRA_RANK_MAX;
      const cost = skillEffectiveCost(skill, extra);
      const gain = skillEffectiveGain(skill, extra);
      const baseCd = skillEffectiveCooldown(skill, extra);
      const cd = skill.basic
        ? 'скорость атаки'
        : baseCd > 0
          ? `${Math.max(0.15, baseCd * (1 - p.stats.cooldownReduction)).toFixed(1)} с`
          : '—';
      const res = def.resourceName.toLowerCase();
      const costText = cost > 0 ? `${cost} ${res}` : gain > 0 ? `+${gain} ${res}` : `0 ${res}`;
      const tags = skill.tags.map((t) => `<span class="tag">${TAG_LABELS[t] ?? t}</span>`).join('');
      const pips = Array.from({ length: SKILL_RANK_MAX }, (_, idx) => `<i class="pip${idx < rank ? ' on' : ''}"></i>`).join('');
      const canUpgrade = unlocked && !maxed && points > 0;
      const btnLabel = !unlocked ? `Ур. ${skill.unlockLevel}` : maxed ? 'Максимум' : '+ Улучшить';
      const btnTitle = !unlocked
        ? `Откроется на ${skill.unlockLevel}-м уровне`
        : maxed
          ? 'Достигнут максимальный ранг'
          : points <= 0
            ? 'Нет свободных очков навыков'
            : 'Потратить 1 очко навыков';
      const bonus = unlocked
        ? `<div class="skill-rank-line">${skillRankBonusText(skill, extra)}</div>`
        : `<div class="skill-rank-line locked-note">Откроется на ${skill.unlockLevel}-м уровне</div>`;
      return `<div class="skill-card ${unlocked ? '' : 'locked'}${maxed ? ' maxed' : ''}" data-skill="${skill.id}">
        <div class="skill-card-head">
          <span class="skill-card-ico">${iconSvg(skill.icon)}</span>
          <div class="skill-card-title">
            <div class="skill-card-name">${skill.name} <span class="skill-key">${keys[i]}</span></div>
            <div class="skill-card-meta">${costText} · Откат: ${cd}</div>
          </div>
        </div>
        <div class="skill-card-desc">${skill.description}</div>
        ${bonus}
        <div class="skill-card-foot">
          <span class="rank-pips" title="Ранг ${rank}/${SKILL_RANK_MAX}">${pips}</span>
          <span class="rank-label">${unlocked ? `Ранг ${rank}/${SKILL_RANK_MAX}` : 'Закрыт'}</span>
          <button class="btn mini skill-up" data-skill-up="${skill.id}" ${canUpgrade ? '' : 'disabled'} title="${btnTitle}">${btnLabel}</button>
        </div>
        <div class="skill-tags">${tags}</div>
      </div>`;
    })
    .join('');

  const branches = PASSIVE_BRANCHES.map((branch) => {
    const nodes = passivesForClass(char.classId).filter((n) => n.branch === branch.id);
    const nodesHtml = nodes
      .map((node) => {
        const rank = passiveRank(char, node.id);
        const req = node.requires ? PASSIVE_MAP[node.requires] : undefined;
        const levelOk = char.level >= node.unlockLevel;
        const reqOk = !node.requires || passiveRank(char, node.requires) > 0;
        const locked = !levelOk || !reqOk;
        const maxed = rank >= node.maxRank;
        const canUpgrade = !locked && !maxed && points > 0;
        const pips = Array.from({ length: node.maxRank }, (_, idx) => `<i class="pip${idx < rank ? ' on' : ''}"></i>`).join('');
        let btnLabel = '+ Улучшить';
        if (!levelOk) btnLabel = `Ур. ${node.unlockLevel}`;
        else if (!reqOk) btnLabel = 'Нужен талант';
        else if (maxed) btnLabel = 'Максимум';
        else if (points <= 0) btnLabel = 'Нет очков';
        const btnTitle = canUpgrade
          ? 'Потратить 1 очко навыков'
          : locked
            ? levelOk
              ? `Сначала откройте «${req?.name ?? 'предыдущий талант'}»`
              : `Откроется на ${node.unlockLevel}-м уровне`
            : maxed
              ? 'Достигнут максимальный ранг'
              : 'Нет свободных очков навыков';
        return `<div class="passive-node${locked ? ' locked' : ''}${maxed ? ' maxed' : ''}${canUpgrade ? ' can' : ''}" data-passive="${node.id}">
          <div class="passive-head">
            <span class="passive-ico">${iconSvg(node.icon)}</span>
            <div class="passive-title">
              <div class="passive-name">${node.name}</div>
              <div class="passive-meta">Ур. ${node.unlockLevel}${req ? ` · после «${req.name}»` : ''}</div>
            </div>
          </div>
          <div class="passive-desc">${node.description}</div>
          <div class="passive-foot">
            <span class="rank-pips" title="Ранг ${rank}/${node.maxRank}">${pips}</span>
            <span class="rank-label">${rank}/${node.maxRank}</span>
            <button class="btn mini skill-up" data-passive-up="${node.id}" ${canUpgrade ? '' : 'disabled'} title="${btnTitle}">${btnLabel}</button>
          </div>
        </div>`;
      })
      .join('');
    return `<div class="talent-branch">
      <div class="talent-branch-head">
        <div class="talent-branch-title">${branch.name}</div>
        <div class="talent-branch-sub">${branch.subtitle}</div>
      </div>
      <div class="talent-nodes">${nodesHtml}</div>
    </div>`;
  }).join('');

  const body = `<div class="skills-top">${iconSvg('book', 'skills-emblem')}<div><div class="skills-class">${def.name} — ${def.title}</div><div class="skills-res">Ресурс: <b style="color:${def.resourceColor}">${def.resourceName}</b> · ${def.resourceRegen > 0 ? `восстановление ${def.resourceRegen}/с` : 'восстанавливается базовыми атаками'} · за удар +${def.resourceGain}</div></div></div>
    <div class="points-bar${points > 0 ? ' has' : ''}">
      <span>Свободных очков навыков: <b>${points}</b> <span class="muted">· вложено ${spent} из ${total}</span></span>
      ${spent > 0 ? `<button class="btn mini ghost" data-act="reset-skills">Сбросить навыки</button>` : ''}
    </div>
    <div class="section-title">Активные навыки <span class="muted">· ранг 1 открывается с уровнем, ещё 4 ранга — за очки</span></div>
    <div class="skills-grid">${cards}</div>
    <div class="section-title talents-title">Дерево талантов <span class="muted">· 3 ветки; узлы требуют уровня и предыдущего таланта</span></div>
    <div class="talent-tree">${branches}</div>`;
  host.innerHTML = panelShell(
    ui,
    'skills',
    'Навыки и таланты',
    `${charSummary(char)} · свободных очков: ${points}`,
    body,
    '1 очко навыков за уровень · перераспределение бесплатное · K или Esc — закрыть',
    'panel-wide',
  );
  bindShell(host, ui);
  host.querySelectorAll<HTMLElement>('.skill-card').forEach((el) => {
    const skill = SKILLS[el.dataset.skill ?? ''];
    if (!skill) return;
    tooltipBind(ui, el, () =>
      skillTooltipHtml(skill, {
        unlocked: char.level >= skill.unlockLevel,
        level: char.level,
        resourceName: def.resourceName,
        cooldownReduction: p.stats.cooldownReduction,
        extraRank: skillExtraRank(char, skill.id),
      }),
    );
  });
  host.querySelectorAll<HTMLButtonElement>('[data-skill-up]').forEach((b) => {
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      game.allocateSkillPoint(b.dataset.skillUp ?? '');
    });
  });
  host.querySelectorAll<HTMLButtonElement>('[data-passive-up]').forEach((b) => {
    b.addEventListener('click', () => game.allocateSkillPoint(b.dataset.passiveUp ?? ''));
  });
  host.querySelector<HTMLButtonElement>('[data-act="reset-skills"]')?.addEventListener('click', () => game.resetSkills());
}

// ─────────────────────────── Задания ───────────────────────────

function mountQuests(ui: UI, host: HTMLElement): void {
  const game = ui.game;
  const char = game.char;
  if (!char) return;
  const views = game.quests.views();
  const rarityLabel = (r: string) => RARITY_INFO[r as keyof typeof RARITY_INFO]?.label ?? r;
  const rewardsLine = (rewards: { xp: number; gold: number; item?: string }) =>
    `Награда: ${rewards.xp} опыта · ${rewards.gold} золота${rewards.item ? ` · предмет (${rarityLabel(rewards.item)})` : ''}`;
  const active = views.length
    ? views
        .map((v) => {
          const giver = NPC_MAP[v.def.giver];
          const objs = v.def.objectives
            .map((o, i) => {
              const cur = Math.min(o.target, v.progress[i] ?? 0);
              return `<div class="obj ${v.done[i] ? 'done' : ''}"><span class="obj-mark">${v.done[i] ? '✓' : '◆'}</span><span>${o.text}${o.target > 1 || !v.done[i] ? ` <span class="obj-count">${cur}/${o.target}</span>` : ''}</span></div>`;
            })
            .join('');
          const ready = v.ready
            ? `<div class="quest-ready">Готово к сдаче: ${giver ? giver.name : 'квестодатель'} ждёт в Ковчеге.</div>`
            : '';
          return `<div class="quest-entry${v.ready ? ' ready' : ''}">
            <div class="quest-entry-head"><div class="quest-entry-title">${v.def.title}</div><div class="quest-giver">${giver ? giver.name : ''}</div></div>
            <p class="quest-summary">${v.def.summary}</p>
            <div class="quest-objs">${objs}</div>
            ${ready}
            <div class="quest-rewards">${rewardsLine(v.def.rewards)}</div>
          </div>`;
        })
        .join('')
    : `<div class="empty-note">Активных заданий нет. Поговорите с координатором Маррой в Ковчеге, чтобы взять задание.</div>`;
  const completedDefs = char.quests.completed.map((id) => QUEST_MAP[id]).filter(Boolean);
  const completed = completedDefs.length
    ? completedDefs
        .map(
          (q) => `<div class="quest-completed"><span class="obj-mark done">✓</span><div><div class="quest-entry-title">${q.title}</div><div class="muted">${rewardsLine(q.rewards)}</div></div></div>`,
        )
        .join('')
    : `<div class="empty-note">Пока ничего не выполнено.</div>`;
  const body = `<div class="quests-layout">
    <div><div class="section-title">Активные задания</div>${active}</div>
    <div><div class="section-title">Выполнено <span class="muted">${completedDefs.length} / ${QUESTS.length}</span></div>${completed}</div>
  </div>`;
  host.innerHTML = panelShell(ui, 'quests', 'Журнал заданий', `${charSummary(char)}`, body, 'J или Esc — закрыть');
  bindShell(host, ui);
}

// ─────────────────────────── Карта ───────────────────────────

function mountMap(ui: UI, host: HTMLElement): void {
  const game = ui.game;
  const char = game.char;
  if (!char) return;
  const zone = game.zone;
  const rift = game.rift;
  const subtitle = rift
    ? `Разлом · Глубина ${rift.depth} · ${getDifficulty(rift.difficulty).name}`
    : `${zone.subtitle} · ${getDifficulty(char.difficulty).name}`;
  const portalRift = game.render.skins.portalColor('rift');
  const portalExit = game.render.skins.portalColor('exit');
  const body = `<div class="map-layout">
    <div class="map-canvas-wrap"><canvas id="full-map" width="640" height="460"></canvas></div>
    <div class="map-legend">
      <div class="legend-item"><i style="background:#eaf6ff;border-color:#35c8ff"></i>Вы</div>
      <div class="legend-item"><i style="background:#ff5555"></i>Враги</div>
      <div class="legend-item"><i style="background:#ffb347"></i>Элита</div>
      <div class="legend-item"><i style="background:#ffd75e"></i>NPC</div>
      <div class="legend-item"><i style="background:${portalRift}"></i>Портал Разлома</div>
      <div class="legend-item"><i style="background:${portalExit}"></i>Выход</div>
      <div class="legend-item"><i style="background:#ff8a2a"></i>Редкий лут</div>
      <div class="legend-note">Карта показывает всю зону. Контуры комнат идут по стенам, тёмные области за ними недоступны; враги и элита отмечены на карте.</div>
    </div>
  </div>`;
  host.innerHTML = panelShell(ui, 'map', 'Карта', `${zone.name} — ${subtitle}`, body, 'M или Esc — закрыть');
  bindShell(host, ui);
  const canvas = host.querySelector<HTMLCanvasElement>('#full-map');
  if (canvas) drawZoneMap(canvas, game, 'full');
}

// ─────────────────────────── Пауза ───────────────────────────

function mountPause(ui: UI, host: HTMLElement): void {
  const game = ui.game;
  const char = game.char;
  if (!char) return;
  const zoneLabel = game.zone.name + (game.rift ? ` (Разлом, глубина ${game.rift.depth})` : '');
  const body = `<div class="pause-layout">
    <div class="pause-hero">
      <div class="pause-name">${esc(char.name)}</div>
      <div class="muted">${CLASSES[char.classId].name} · ${char.level} ур. · ${getDifficulty(char.difficulty).name}</div>
      <div class="muted">${zoneLabel} · убито врагов: ${char.kills} · закрыто разломов: ${char.riftsClosed}</div>
    </div>
    <div class="pause-buttons">
      <button class="btn primary big" data-close>Продолжить</button>
      <button class="btn" data-open="character">Персонаж</button>
      <button class="btn" data-open="inventory">Инвентарь</button>
      <button class="btn" data-open="skills">Навыки</button>
      <button class="btn" data-open="quests">Задания</button>
      <button class="btn" data-open="map">Карта</button>
      <button class="btn" data-open="settings">Настройки</button>
      <button class="btn" data-open="controls">Управление</button>
      <button class="btn" data-open="about">Ченджлог и создатели</button>
      <button class="btn danger" data-act="menu">Выйти в главное меню</button>
    </div>
  </div>`;
  host.innerHTML = panelShell(ui, 'pause', 'Пауза', 'Игра приостановлена', body, 'Esc — продолжить');
  bindShell(host, ui);
  host.querySelectorAll<HTMLButtonElement>('[data-open]').forEach((b) => {
    b.addEventListener('click', () => {
      const target = b.dataset.open as PanelName;
      if (target) game.openPanel(target);
    });
  });
  host.querySelector<HTMLButtonElement>('[data-act="menu"]')?.addEventListener('click', () => {
    game.saveGame();
    game.backToTitle();
  });
}

// ─────────────────────────── Настройки ───────────────────────────

function sliderRow(key: string, label: string, value: number): string {
  const pct = Math.round(value * 100);
  return `<div class="set-row slider-row"><span>${label}</span><div class="slider-wrap"><input type="range" min="0" max="100" step="1" value="${pct}" data-slider="${key}" /><b class="slider-val" data-val="${key}">${pct}%</b></div></div>`;
}

function mountSettings(ui: UI, host: HTMLElement): void {
  const game = ui.game;
  const s = game.settings.value;
  const quality = (['low', 'medium', 'high'] as const)
    .map((q) => `<button class="seg-btn${s.quality === q ? ' selected' : ''}" data-quality="${q}">${q === 'low' ? 'Низкое' : q === 'medium' ? 'Среднее' : 'Высокое'}</button>`)
    .join('');
  const touchOpts: [typeof s.touchControls, string][] = [
    ['auto', 'Автоматически'],
    ['on', 'Всегда включено'],
    ['off', 'Выключено'],
  ];
  const activeSkin = game.render.skins.activeId;
  const skins = game.render.skins.list();
  const skinCards = skins
    .map((skin) => {
      const kind = skin.source === 'models' ? `Blender GLB · ${skin.modelCount} моделей` : 'Процедурная графика';
      return `<button class="skin-card${skin.id === activeSkin ? ' selected' : ''}" data-skin="${esc(skin.id)}" style="--skin-a:${esc(skin.preview.accent)};--skin-b:${esc(skin.preview.background)}">
        <span class="skin-swatch"></span>
        <span class="skin-info">
          <b>${esc(skin.name)}</b>
          <small>${esc(skin.description)}</small>
          <em>${kind}${skin.author ? ` · ${esc(skin.author)}` : ''}</em>
        </span>
        ${skin.id === activeSkin ? '<span class="skin-active">Активна</span>' : ''}
      </button>`;
    })
    .join('');
  const body = `<div class="settings-grid">
    <section class="set-section set-section-wide">
      <h3>Тема / скин</h3>
      <div class="skin-grid">${skinCards}</div>
      <div class="set-note">Тема меняет 3D-модели героев, врагов, NPC, пропсов и окружения, палитры зон и оформление интерфейса. Смена применяется сразу, без перезагрузки. Новые темы добавляются файлами в <code>public/themes/</code>.</div>
    </section>
    <section class="set-section">
      <h3>Звук</h3>
      ${sliderRow('masterVolume', 'Общая громкость', s.masterVolume)}
      ${sliderRow('musicVolume', 'Музыка', s.musicVolume)}
      ${sliderRow('sfxVolume', 'Эффекты', s.sfxVolume)}
      ${sliderRow('ambienceVolume', 'Атмосфера', s.ambienceVolume)}
    </section>
    <section class="set-section">
      <h3>Графика и интерфейс</h3>
      <div class="set-row"><span>Качество графики</span><div class="seg">${quality}</div></div>
      <label class="set-check"><input type="checkbox" data-set="screenShake" ${s.screenShake ? 'checked' : ''} /><span>Тряска камеры</span></label>
      <label class="set-check"><input type="checkbox" data-set="damageNumbers" ${s.damageNumbers ? 'checked' : ''} /><span>Числа урона</span></label>
      <label class="set-check"><input type="checkbox" data-set="showFps" ${s.showFps ? 'checked' : ''} /><span>Показывать FPS</span></label>
      <div class="set-row"><span>Сенсорное управление</span><select data-touch>${touchOpts
        .map(([v, l]) => `<option value="${v}"${s.touchControls === v ? ' selected' : ''}>${l}</option>`)
        .join('')}</select></div>
      <div class="set-note">«Низкое» качество отключает постобработку и свечение, «Среднее» оставляет тонмаппинг и FXAA, «Высокое» добавляет bloom, зерно и хроматические аберрации.</div>
    </section>
    <section class="set-section">
      <h3>Прочее</h3>
      <div class="set-buttons">
        <button class="btn" data-act="fullscreen">Во весь экран</button>
        <button class="btn" data-act="about">Ченджлог и создатели</button>
        <button class="btn danger" data-act="wipe">Удалить сохранение</button>
      </div>
      <div class="set-note">Настройки сохраняются автоматически в браузере. В игре доступны три схемы управления: клавиатура с мышью, геймпад и сенсор.</div>
    </section>
  </div>`;
  host.innerHTML = panelShell(ui, 'settings', 'Настройки', 'Звук, графика и управление', body, 'Esc — назад');
  bindShell(host, ui);

  host.querySelectorAll<HTMLInputElement>('[data-slider]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const key = inp.dataset.slider as 'masterVolume' | 'musicVolume' | 'sfxVolume' | 'ambienceVolume';
      const val = Number(inp.value) / 100;
      const label = host.querySelector<HTMLElement>(`[data-val="${key}"]`);
      if (label) label.textContent = `${Math.round(val * 100)}%`;
      game.settings.set(key, val);
    });
  });
  host.querySelectorAll<HTMLButtonElement>('[data-skin]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.skin;
      if (!id || id === game.render.skins.activeId || btn.disabled) return;
      btn.classList.add('loading');
      host.querySelectorAll<HTMLButtonElement>('[data-skin]').forEach((b) => {
        b.disabled = true;
      });
      void game.applySkin(id).finally(() => {
        host.querySelectorAll<HTMLButtonElement>('[data-skin]').forEach((b) => {
          b.disabled = false;
          b.classList.remove('loading');
        });
        ui.refreshPanel();
      });
    });
  });
  host.querySelectorAll<HTMLButtonElement>('[data-quality]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const q = btn.dataset.quality as 'low' | 'medium' | 'high';
      game.settings.set('quality', q);
      game.audio.play('ui');
      host.querySelectorAll<HTMLButtonElement>('[data-quality]').forEach((b) => b.classList.toggle('selected', b.dataset.quality === q));
    });
  });
  host.querySelectorAll<HTMLInputElement>('input[data-set]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const key = inp.dataset.set as 'screenShake' | 'damageNumbers' | 'showFps';
      game.settings.set(key, inp.checked);
      game.audio.play('ui');
    });
  });
  host.querySelector<HTMLSelectElement>('[data-touch]')?.addEventListener('change', (e) => {
    const val = (e.target as HTMLSelectElement).value as 'auto' | 'on' | 'off';
    game.settings.set('touchControls', val);
    ui.refreshPanel();
  });
  host.querySelector<HTMLButtonElement>('[data-act="fullscreen"]')?.addEventListener('click', () => {
    try {
      if (document.fullscreenElement) void document.exitFullscreen();
      else void document.documentElement.requestFullscreen();
    } catch {
      game.toast('Полноэкранный режим недоступен', 'warn');
    }
  });
  host.querySelector<HTMLButtonElement>('[data-act="about"]')?.addEventListener('click', () => {
    game.openPanel('about');
  });
  host.querySelector<HTMLButtonElement>('[data-act="wipe"]')?.addEventListener('click', () => {
    const ok = window.confirm('Удалить сохранение персонажа? Это действие необратимо.');
    if (!ok) return;
    game.wipeSave();
    game.toast('Сохранение удалено', 'info');
  });
}

// ─────────────────────────── Управление ───────────────────────────

function mountControls(ui: UI, host: HTMLElement): void {
  const kb: [string, string][] = [
    ['ЛКМ по земле', 'идти к точке (удерживайте и ведите курсором)'],
    ['ЛКМ по врагу', 'основной навык по цели (удерживайте для серии)'],
    ['ПКМ', 'второй навык в сторону курсора (удерживайте)'],
    ['WASD / стрелки', 'прямое перемещение'],
    ['1 – 4', 'навыки в слотах 3 – 6'],
    ['Q', 'зелье (3 заряда, лечит 40% здоровья; заряды восстанавливаются за убийства и у лекаря)'],
    ['Space', 'уклонение'],
    ['E', 'взаимодействие: NPC, портал, подбор предметов'],
    ['T', 'портал в Ковчег из Разлома (канал 3 с; T или кнопка — отменить; прерывается движением, уроном или навыком)'],
    ['I / C / K / J', 'инвентарь / персонаж и характеристики / навыки и таланты / задания'],
    ['M или Tab', 'карта'],
    ['Esc', 'пауза или закрытие окна'],
    ['Колесо мыши', 'приближение камеры'],
  ];
  const pad: [string, string][] = [
    ['Левый стик', 'движение'],
    ['Правый стик', 'прицел (без него — авт. наведение на ближайшего врага)'],
    ['RT', 'основной навык'],
    ['LT', 'второй навык'],
    ['X / Y', 'навыки 3 / 4'],
    ['RB / LB', 'навыки 5 / 6'],
    ['A', 'взаимодействие'],
    ['B', 'уклонение'],
    ['R3 (нажатие стика)', 'портал в Ковчег из Разлома (канал 3 с, повторное нажатие отменяет)'],
    ['D-pad ←', 'зелье'],
    ['D-pad ↑ / ↓ / →', 'карта / персонаж / навыки'],
    ['Start / Select', 'пауза / инвентарь'],
  ];
  const touch: [string, string][] = [
    ['Левый джойстик', 'движение'],
    ['Кнопки навыков', 'автонаведение на ближайшего врага'],
    ['Касание земли', 'идти к точке'],
    ['Касание врага', 'основной навык по цели'],
    ['Касание меток', 'лут, NPC, порталы'],
    ['HUD', 'зелье (заряды), уклонение, портал в Ковчег (в Разломе), взаимодействие, меню'],
    ['Настройки', 'сенсорное управление можно включить принудительно'],
  ];
  const col = (title: string, icon: string, rows: [string, string][]) =>
    `<section class="ctrl-col"><h3>${iconSvg(icon)} ${title}</h3>${rows
      .map(([k, v]) => `<div class="ctrl-row"><kbd>${k}</kbd><span>${v}</span></div>`)
      .join('')}</section>`;
  const body = `<div class="controls-grid">
    ${col('Клавиатура и мышь', 'mouse', kb)}
    ${col('Геймпад', 'gamepad', pad)}
    ${col('Сенсорный экран', 'touch', touch)}
  </div>
  <div class="controls-note">Навыки с областью действия (метеор, мина, залп, колокол, телепорт) автоматически целятся в ближайшего врага при управлении геймпадом и касанием. В одиночной игре открытые окна ставят симуляцию на паузу.</div>`;
  host.innerHTML = panelShell(ui, 'controls', 'Управление', 'Клавиатура и мышь · геймпад · сенсорный экран', body, 'Esc — назад');
  bindShell(host, ui);
}

// ─────────────────────────── Диалоги NPC ───────────────────────────

function mountDialogue(ui: UI, host: HTMLElement): void {
  const game = ui.game;
  const npcId = game.dialogueNpc;
  const npc = npcId ? NPC_MAP[npcId] : undefined;
  const char = game.char;
  if (!npc || !char) return;
  const rarityLabel = (r: string) => RARITY_INFO[r as keyof typeof RARITY_INFO]?.label ?? r;
  const rewardsLine = (rewards: { xp: number; gold: number; item?: string }) =>
    `Награда: ${rewards.xp} опыта · ${rewards.gold} золота${rewards.item ? ` · предмет (${rarityLabel(rewards.item)})` : ''}`;
  const views = game.quests.views().filter((v) => v.def.giver === npc.id);
  const available = game.quests.available(npc.id);
  let textHtml = `<p class="dlg-greet">«${npc.greet[0]}»</p>`;
  for (const v of views) {
    const objs = v.def.objectives
      .map((o, i) => {
        const cur = Math.min(o.target, v.progress[i] ?? 0);
        return `<div class="obj ${v.done[i] ? 'done' : ''}"><span class="obj-mark">${v.done[i] ? '✓' : '◆'}</span><span>${o.text}${o.target > 1 || !v.done[i] ? ` <span class="obj-count">${cur}/${o.target}</span>` : ''}</span></div>`;
      })
      .join('');
    const status = v.ready
      ? `<div class="dlg-quest-status">Все цели выполнены — задание готово к сдаче.</div>
        <div class="dlg-quest-actions"><button class="btn primary" data-quest-turnin="${v.def.id}">${iconSvg('quest')} Сдать задание</button></div>`
      : `<div class="dlg-quest-hint">${v.def.progressLine}</div>`;
    textHtml += `<div class="dlg-quest${v.ready ? ' ready' : ''}">
      <div class="dlg-quest-title">${v.def.title}</div>
      <p>${v.def.intro}</p>
      <p class="muted">${v.def.summary}</p>
      <div class="quest-objs">${objs}</div>
      ${status}
    </div>`;
  }
  for (const q of available) {
    textHtml += `<div class="dlg-quest available">
      <div class="dlg-quest-title">${q.title}</div>
      <p>${q.intro}</p>
      <p class="muted">${q.summary}</p>
      <div class="quest-rewards">${rewardsLine(q.rewards)}</div>
      <div class="dlg-quest-actions"><button class="btn primary" data-quest-accept="${q.id}">${iconSvg('quest')} Взять задание</button></div>
    </div>`;
  }
  if (npc.role === 'quest' && views.length === 0 && available.length === 0) {
    const done = char.quests.completed.length;
    textHtml += `<p>${done >= QUESTS.length ? 'Ты прошёл весь путь, охотник. Но Разломы будут возвращаться — испытай себя на новых глубинах и в Торменте.' : 'Сейчас новых поручений нет. Возвращайся позже.'}</p>`;
  }
  const buttons: string[] = [];
  if (npc.role === 'vendor' || npc.vendorKind) buttons.push(`<button class="btn primary" data-dlg="trade">${iconSvg('shop')} Торговать</button>`);
  if (npc.role === 'healer') buttons.push(`<button class="btn" data-dlg="heal">${iconSvg('heal')} Исцелиться и пополнить зелья</button>`);
  if (npc.role === 'stash') buttons.push(`<button class="btn primary" data-dlg="stash">${iconSvg('bag')} Открыть хранилище</button>`);
  buttons.push(`<button class="btn" data-dlg="close">Закрыть</button>`);
  const body = `<div class="dialogue" style="--npc-color:${npc.color}">
    <div class="dlg-emblem">${iconSvg(npc.icon)}</div>
    <div class="dlg-content">
      <div class="dlg-name">${npc.name}</div>
      <div class="dlg-title">${npc.title}</div>
      <div class="dlg-text">${textHtml}</div>
      <div class="dlg-actions">${buttons.join('')}</div>
    </div>
  </div>`;
  host.innerHTML = panelShell(ui, 'dialogue', 'Разговор', npc.title, body, 'Esc — закончить разговор', 'panel-compact');
  bindShell(host, ui);
  host.querySelectorAll<HTMLButtonElement>('[data-dlg]').forEach((b) => {
    b.addEventListener('click', () => {
      const a = b.dataset.dlg;
      if (a === 'close') game.closePanel();
      else if (a === 'trade' || a === 'heal' || a === 'stash') game.dialogueAction(a);
    });
  });
  host.querySelectorAll<HTMLButtonElement>('[data-quest-turnin]').forEach((b) => {
    b.addEventListener('click', () => game.turnInQuest(b.dataset.questTurnin ?? ''));
  });
  host.querySelectorAll<HTMLButtonElement>('[data-quest-accept]').forEach((b) => {
    b.addEventListener('click', () => game.acceptQuest(b.dataset.questAccept ?? ''));
  });
}

// ─────────────────────────── Торговец ───────────────────────────

function mountVendor(ui: UI, host: HTMLElement): void {
  const game = ui.game;
  const char = game.char;
  const npcId = game.vendorNpc;
  const npc = npcId ? NPC_MAP[npcId] : undefined;
  if (!char || !npc) return;
  if (ui.selection && !selectedItem(ui)) ui.selection = null;
  const stock = game.vendorStocks[npc.id] ?? [];
  const body = `<div class="vendor-layout">
    <div class="vendor-col">
      <div class="section-title">${npc.name}: товары</div>
      ${stock.length ? stockGridHtml(stock, ui.selection) : `<div class="empty-note">Товары закончились. Загляните после следующего похода в Разлом.</div>`}
    </div>
    <div class="vendor-col">
      ${sectionHeadHtml(`Инвентарь <span class="muted">${invCountMuted(ui, char)}</span>`, gridToolsHtml(ui, { target: 'inv', filters: true, sell: true }))}
      ${invGridHtml(ui, char, char.inventory, 'inv', ui.selection)}
    </div>
  </div>
  <div class="detail-box"></div>`;
  host.innerHTML = panelShell(ui, 'vendor', npc.name, `${npc.title} · <span class="gold">${char.gold} золота</span>`, body, 'ЛКМ — выбрать · 2×ЛКМ — купить / продать · Esc — закрыть', 'panel-wide');
  bindShell(host, ui);
  bindGridToolbar(host, ui);
  bindGridCells(host, ui, 'vendor');
  renderDetail(host, ui, 'vendor');
}

// ─────────────────────────── Хранилище ───────────────────────────

function mountStash(ui: UI, host: HTMLElement): void {
  const game = ui.game;
  const char = game.char;
  if (!char) return;
  if (ui.selection && !selectedItem(ui)) ui.selection = null;
  const body = `<div class="stash-layout">
    <div class="stash-col">
      ${sectionHeadHtml(`Хранилище Эха <span class="muted">${char.stash.filter(Boolean).length} / 24</span>`, gridToolsHtml(ui, { target: 'stash' }))}
      ${invGridHtml(ui, char, char.stash, 'stash', ui.selection)}
    </div>
    <div class="stash-col">
      ${sectionHeadHtml(`Инвентарь <span class="muted">${invCountMuted(ui, char)}</span>`, gridToolsHtml(ui, { target: 'inv', filters: true }))}
      ${invGridHtml(ui, char, char.inventory, 'inv', ui.selection)}
    </div>
  </div>
  <div class="detail-box"></div>`;
  host.innerHTML = panelShell(ui, 'stash', 'Хранилище', `${charSummary(char)} · предметы сохраняются между сессиями`, body, 'ЛКМ — выбрать · 2×ЛКМ — переместить · Esc — закрыть', 'panel-wide');
  bindShell(host, ui);
  bindGridToolbar(host, ui);
  bindGridCells(host, ui, 'stash');
  renderDetail(host, ui, 'stash');
}

// ─────────────────────────── Портал Разлома ───────────────────────────

function mountPortal(ui: UI, host: HTMLElement): void {
  const game = ui.game;
  const char = game.char;
  if (!char) return;
  const depth = Math.max(1, char.riftDepth);
  const theme = game.themeForDepth(depth);
  const boss = bossForDepth(depth);
  const diffBtns = DIFFICULTIES.map(
    (d) => `<button class="diff-btn${d.id === char.difficulty ? ' selected' : ''}" data-diff="${d.id}" style="--diff-color:${d.color}">
      <span>${d.name}</span><small>HP ×${d.hpMult} · урон ×${d.dmgMult} · опыт ×${d.xpMult}${d.mf ? ` · магия +${d.mf}%` : ''}</small>
    </button>`,
  ).join('');
  const body = `<div class="portal-panel">
    <div class="portal-hero">
      <span class="portal-emblem">${iconSvg('rift')}</span>
      <div>
        <div class="portal-zone">${theme.name}</div>
        <div class="portal-sub">${theme.subtitle} · Глубина ${depth}</div>
        <div class="portal-boss">Хранитель: <b>${boss.name}</b> — ${boss.title}</div>
      </div>
    </div>
    <p class="portal-desc">Внутри Разлома уничтожайте врагов, чтобы заполнить шкалу прогресса. Когда она заполнится, появится Хранитель. Победите его, заберите добычу и выйдите через зелёный портал — следующая глубина станет доступна, а награда за Разлом будет начислена сразу.</p>
    <div class="section-title">Сложность</div>
    <div class="portal-diffs">${diffBtns}</div>
    <div class="portal-actions">
      <button class="btn primary big" data-act="enter">${iconSvg('portal')} Войти в Разлом</button>
    </div>
  </div>`;
  host.innerHTML = panelShell(ui, 'portal', 'Портал Разлома', `Глубина ${depth} · ${getDifficulty(char.difficulty).name}`, body, 'Выбор сложности влияет на здоровье и урон врагов, опыт, золото и находку магии', 'panel-compact');
  bindShell(host, ui);
  host.querySelectorAll<HTMLButtonElement>('[data-diff]').forEach((b) => {
    b.addEventListener('click', () => game.setDifficulty(Number(b.dataset.diff ?? 0)));
  });
  host.querySelector<HTMLButtonElement>('[data-act="enter"]')?.addEventListener('click', () => game.enterRift());
}

// ─────────────────────────── Смерть ───────────────────────────

function mountDeath(ui: UI, host: HTMLElement): void {
  const game = ui.game;
  const char = game.char;
  if (!char) return;
  const body = `<div class="death-content">
    <div class="death-skull">${iconSvg('skull', 'death-ico')}</div>
    <div class="death-title">ВЫ ПОГИБЛИ</div>
    <div class="death-sub">Разлом забрал ещё одного смельчака. Но Ковчег помнит ваше имя.</div>
    <div class="death-stats">
      <span>Уровень: <b>${char.level}</b></span>
      <span>Убито врагов: <b>${char.kills}</b></span>
      <span>Смертей: <b>${char.deaths}</b></span>
    </div>
    <button class="btn primary big" data-act="respawn">Возродиться в Ковчеге</button>
    <div class="death-note">Прогресс Разлома будет потерян. Персонаж, снаряжение и задания сохранятся.</div>
  </div>`;
  host.innerHTML = `<div class="panel panel-death">${body}</div>`;
  host.querySelector<HTMLButtonElement>('[data-act="respawn"]')?.addEventListener('click', () => game.respawn());
}

// ─────────────────────────── Ченджлог и создатели ───────────────────────────

function mountAbout(ui: UI, host: HTMLElement): void {
  const info = GAME_INFO;
  const author = info.author;
  const releases = CHANGELOG.map(
    (rel) => `<article class="cl-entry">
      <div class="cl-head"><span class="cl-ver">v${esc(rel.version)}</span><span class="cl-date">${esc(rel.date)}</span></div>
      <div class="cl-title">${esc(rel.title)}</div>
      <ul class="cl-list">${rel.changes
        .map((c) => `<li class="cl-item"><span class="cl-tag cl-${c.kind}">${esc(CHANGE_LABELS[c.kind])}</span><span>${esc(c.text)}</span></li>`)
        .join('')}</ul>
    </article>`,
  ).join('');
  const credits = info.credits
    .map(
      (c) => `<li class="credit-item"><b>${c.url ? `<a href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">${esc(c.name)}</a>` : esc(c.name)}</b><span>${esc(c.role)}</span></li>`,
    )
    .join('');
  const legal = info.legal.map((l) => `<p>${esc(l)}</p>`).join('');
  const body = `<div class="about-layout">
    <section class="about-changelog">
      <div class="about-current"><span class="about-version">Версия ${esc(info.version)}</span><span class="about-date">обновлено ${esc(info.updated)}</span></div>
      ${releases}
    </section>
    <aside class="about-side">
      <div class="creator-card">
        <div class="creator-role">Автор и ведущий разработчик</div>
        <div class="creator-name">${esc(author.name)}</div>
        <div class="creator-alias">${esc(author.alias)}</div>
        <p class="creator-desc">${esc(author.role)}</p>
        <div class="creator-links">
          <a href="${esc(author.github)}" target="_blank" rel="noopener noreferrer">GitHub</a>
          <a href="${esc(author.repo)}" target="_blank" rel="noopener noreferrer">Репозиторий</a>
        </div>
      </div>
      <div class="section-title">Технологии и благодарности</div>
      <ul class="credit-list">${credits}</ul>
      <div class="about-note">${legal}</div>
      <div class="about-note">Та же информация в репозитории: <code>CHANGELOG.md</code> и <code>CREDITS.md</code>.</div>
    </aside>
  </div>`;
  host.innerHTML = panelShell(ui, 'about', 'Ченджлог и создатели', `${info.title} · версия ${info.version}`, body, 'Esc — закрыть', 'panel-wide');
  bindShell(host, ui);
}

// ─────────────────────────── Точка входа ───────────────────────────

export function mountPanel(ui: UI, name: PanelName, host: HTMLElement): void {
  switch (name) {
    case 'inventory':
      mountInventory(ui, host);
      break;
    case 'character':
      mountCharacter(ui, host);
      break;
    case 'skills':
      mountSkills(ui, host);
      break;
    case 'quests':
      mountQuests(ui, host);
      break;
    case 'map':
      mountMap(ui, host);
      break;
    case 'pause':
      mountPause(ui, host);
      break;
    case 'settings':
      mountSettings(ui, host);
      break;
    case 'controls':
      mountControls(ui, host);
      break;
    case 'about':
      mountAbout(ui, host);
      break;
    case 'dialogue':
      mountDialogue(ui, host);
      break;
    case 'vendor':
      mountVendor(ui, host);
      break;
    case 'stash':
      mountStash(ui, host);
      break;
    case 'portal':
      mountPortal(ui, host);
      break;
    case 'death':
      mountDeath(ui, host);
      break;
  }
}

// Неиспользуемые импорты-типы оставлены для ясности контракта панелей.
export type { ItemSlotKind };
