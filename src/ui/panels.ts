import type { CharacterData, EquipSlot, Item, ItemSlotKind, MainStat, PanelName } from '../types';
import type { UI, Selection } from './ui';
import { CLASSES, MAIN_STAT_NAMES } from '../content/classes';
import { DIFFICULTIES, getDifficulty } from '../content/difficulties';
import { QUESTS, QUEST_MAP } from '../content/quests';
import { NPC_MAP } from '../content/npcs';
import { SKILLS } from '../content/skills';
import { RARITY_INFO, SLOT_LABELS, EQUIP_SLOT_LABELS } from '../content/items';
import { buyPriceFor, sellPriceFor } from '../game/stats';
import { bossForDepth } from '../content/enemies';
import { themeForDepth } from '../content/zones';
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

function invGridHtml(items: (Item | null)[], kind: 'inv' | 'stash', sel: Selection | null): string {
  const cells = items
    .map((it, i) => {
      if (!it) return `<div class="inv-cell empty" data-kind="${kind}" data-index="${i}"></div>`;
      const selected = sel && sel.kind === kind && sel.index === i ? ' selected' : '';
      return `<div class="inv-cell rarity-${it.rarity}${selected}" data-kind="${kind}" data-index="${i}">${itemIconHtml(it)}</div>`;
    })
    .join('');
  return `<div class="item-grid ${kind === 'stash' ? 'stash-grid' : ''}">${cells}</div>`;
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

function detailHtml(ui: UI, selData: { item: Item; equippedSlot?: EquipSlot } | null, mode: 'inventory' | 'vendor' | 'stash'): string {
  const game = ui.game;
  const char = game.char;
  const sel = ui.selection;
  if (!selData || !char || !sel) {
    return `<div class="detail-empty">${iconSvg('loot')}<span>Выберите предмет, чтобы увидеть характеристики и действия</span></div>`;
  }
  const { item, equippedSlot } = selData;
  let buttons = '';
  let tt = '';
  if (mode === 'inventory') {
    if (sel.kind === 'inv') {
      buttons = `<button class="btn primary" data-act="equip">Экипировать</button><button class="btn danger" data-act="drop">Выбросить</button>`;
    } else if (sel.kind === 'equip') {
      buttons = `<button class="btn primary" data-act="unequip">Снять</button>`;
    }
    tt = itemTooltipHtml(item, { char, equippedSlot });
  } else if (mode === 'vendor') {
    if (sel.kind === 'vendor') {
      buttons = `<button class="btn primary" data-act="buy">Купить за ${buyPriceFor(item)}</button>`;
      tt = itemTooltipHtml(item, { char, buyPrice: buyPriceFor(item) });
    } else {
      buttons = `<button class="btn primary" data-act="sell">Продать за ${sellPriceFor(item)}</button>`;
      tt = itemTooltipHtml(item, { char, equippedSlot });
    }
  } else {
    if (sel.kind === 'stash') {
      buttons = `<button class="btn primary" data-act="toInv">В инвентарь</button>`;
      tt = itemTooltipHtml(item, { char, equippedSlot, compare: true });
    } else {
      buttons = `<button class="btn primary" data-act="toStash">В хранилище</button>`;
      tt = itemTooltipHtml(item, { char });
    }
  }
  return `<div class="detail-tooltip">${tt}</div><div class="detail-actions">${buttons}</div>`;
}

function bindDetailActions(host: HTMLElement, ui: UI): void {
  host.querySelectorAll<HTMLButtonElement>('.detail-box [data-act]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const game = ui.game;
      const sel = ui.selection;
      if (!sel) return;
      const act = btn.dataset.act;
      ui.selection = null;
      if (act === 'equip' && sel.kind === 'inv') game.equipItem(sel.index);
      else if (act === 'drop' && sel.kind === 'inv') game.dropInventoryItem(sel.index);
      else if (act === 'unequip' && sel.kind === 'equip') game.unequipItem(sel.slot);
      else if (act === 'sell' && sel.kind === 'inv' && game.vendorNpc) game.sellItem(sel.index, game.vendorNpc);
      else if (act === 'buy' && sel.kind === 'vendor' && game.vendorNpc) game.buyItem(game.vendorNpc, sel.index);
      else if (act === 'toStash' && sel.kind === 'inv') game.moveToStash(sel.index);
      else if (act === 'toInv' && sel.kind === 'stash') game.moveFromStash(sel.index);
      ui.refreshPanel();
    });
  });
}

// ─────────────────────────── Инвентарь ───────────────────────────

function mountInventory(ui: UI, host: HTMLElement): void {
  const game = ui.game;
  const char = game.char;
  if (!char) return;
  if (ui.selection && !selectedItem(ui)) ui.selection = null;
  const selData = selectedItem(ui);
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
        <div class="section-title">Сумка <span class="muted">${char.inventory.filter(Boolean).length} / 60</span></div>
        ${invGridHtml(char.inventory, 'inv', ui.selection)}
      </div>
    </div>
    <div class="detail-box" id="detail-box">${detailHtml(ui, selData, 'inventory')}</div>`,
    'ЛКМ — выбрать · 2×ЛКМ — экипировать / снять · I или Esc — закрыть',
  );
  bindShell(host, ui);

  host.querySelectorAll<HTMLElement>('.equip-slot').forEach((el) => {
    const slot = el.dataset.slot as EquipSlot;
    const item = char.equipment[slot];
    if (!item) return;
    el.addEventListener('click', () => {
      ui.selection = { kind: 'equip', slot };
      ui.refreshPanel();
    });
    el.addEventListener('dblclick', () => {
      ui.selection = null;
      game.unequipItem(slot);
      ui.refreshPanel();
    });
    tooltipBind(ui, el, () => itemTooltipHtml(item, { char, equippedSlot: slot, compare: false }));
  });

  host.querySelectorAll<HTMLElement>('.inv-cell').forEach((el) => {
    const idx = Number(el.dataset.index);
    const item = char.inventory[idx];
    if (!item) return;
    el.addEventListener('click', () => {
      ui.selection = { kind: 'inv', index: idx };
      ui.refreshPanel();
    });
    el.addEventListener('dblclick', () => {
      ui.selection = null;
      game.equipItem(idx);
      ui.refreshPanel();
    });
    tooltipBind(ui, el, () => itemTooltipHtml(item, { char }));
  });
  bindDetailActions(host, ui);
}

// ─────────────────────────── Персонаж ───────────────────────────

function mountCharacter(ui: UI, host: HTMLElement): void {
  const game = ui.game;
  const char = game.char;
  const p = game.player;
  if (!char || !p) return;
  const s = p.stats;
  const def = CLASSES[char.classId];
  const attrHtml = (['might', 'precision', 'intellect', 'vitality'] as MainStat[])
    .map(
      (k) => `<div class="stat-row"><span>${MAIN_STAT_NAMES[k]}${k === s.mainStat ? ' <em>основная</em>' : ''}</span><b>${s.attributes[k]}</b></div>`,
    )
    .join('');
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
}

// ─────────────────────────── Навыки ───────────────────────────

function mountSkills(ui: UI, host: HTMLElement): void {
  const game = ui.game;
  const char = game.char;
  const p = game.player;
  if (!char || !p) return;
  const def = CLASSES[char.classId];
  const keys = ['ЛКМ', 'ПКМ', '1', '2', '3', '4'];
  const cards = def.skillIds
    .map((id, i) => {
      const skill = SKILLS[id];
      if (!skill) return '';
      const unlocked = char.level >= skill.unlockLevel;
      const cd = skill.basic
        ? 'скорость атаки'
        : skill.cooldown > 0
          ? `${Math.max(0.15, skill.cooldown * (1 - p.stats.cooldownReduction)).toFixed(1)} с`
          : '—';
      const cost = skill.cost > 0 ? `${skill.cost} ${def.resourceName.toLowerCase()}` : `+${skill.gain} ${def.resourceName.toLowerCase()}`;
      const tags = skill.tags.map((t) => `<span class="tag">${TAG_LABELS[t] ?? t}</span>`).join('');
      return `<div class="skill-card ${unlocked ? '' : 'locked'}" data-skill="${skill.id}">
        <div class="skill-card-head">
          <span class="skill-card-ico">${iconSvg(skill.icon)}</span>
          <div class="skill-card-title">
            <div class="skill-card-name">${skill.name} <span class="skill-key">${keys[i]}</span></div>
            <div class="skill-card-meta">${cost} · Откат: ${cd} ${unlocked ? '' : `· <span class="warn">откроется на ${skill.unlockLevel} ур.</span>`}</div>
          </div>
        </div>
        <div class="skill-card-desc">${skill.description}</div>
        <div class="skill-tags">${tags}</div>
      </div>`;
    })
    .join('');
  const body = `<div class="skills-top">${iconSvg('book', 'skills-emblem')}<div><div class="skills-class">${def.name} — ${def.title}</div><div class="skills-res">Ресурс: <b style="color:${def.resourceColor}">${def.resourceName}</b> · ${def.resourceRegen > 0 ? `восстановление ${def.resourceRegen}/с` : 'восстанавливается базовыми атаками'} · за удар +${def.resourceGain}</div></div></div>
    <div class="skills-grid">${cards}</div>`;
  host.innerHTML = panelShell(ui, 'skills', 'Навыки', `${charSummary(char)} · открыто ${def.skillIds.filter((id) => char.level >= SKILLS[id].unlockLevel).length} из 6`, body, 'Навыки открываются по мере роста уровня · K или Esc — закрыть');
  bindShell(host, ui);
  host.querySelectorAll<HTMLElement>('.skill-card').forEach((el) => {
    const skill = SKILLS[el.dataset.skill ?? ''];
    if (!skill) return;
    tooltipBind(ui, el, () => skillTooltipHtml(skill, { unlocked: char.level >= skill.unlockLevel, level: char.level, resourceName: def.resourceName, cooldownReduction: p.stats.cooldownReduction }));
  });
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
          return `<div class="quest-entry">
            <div class="quest-entry-head"><div class="quest-entry-title">${v.def.title}</div><div class="quest-giver">${giver ? giver.name : ''}</div></div>
            <p class="quest-summary">${v.def.summary}</p>
            <div class="quest-objs">${objs}</div>
            <div class="quest-rewards">${rewardsLine(v.def.rewards)}</div>
          </div>`;
        })
        .join('')
    : `<div class="empty-note">Активных заданий нет. Поговорите с координатором Маррой в Ковчеге.</div>`;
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
  const body = `<div class="map-layout">
    <div class="map-canvas-wrap"><canvas id="full-map" width="640" height="460"></canvas></div>
    <div class="map-legend">
      <div class="legend-item"><i style="background:#eaf6ff;border-color:#35c8ff"></i>Вы</div>
      <div class="legend-item"><i style="background:#ff5555"></i>Враги</div>
      <div class="legend-item"><i style="background:#ffb347"></i>Элита</div>
      <div class="legend-item"><i style="background:#ffd75e"></i>NPC</div>
      <div class="legend-item"><i style="background:#c56bff"></i>Портал Разлома</div>
      <div class="legend-item"><i style="background:#5cffb0"></i>Выход</div>
      <div class="legend-item"><i style="background:#ff8a2a"></i>Редкий лут</div>
      <div class="legend-note">Карта показывает всю зону. Неисследованных областей в Разломе нет — но враги видны только после появления.</div>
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
  const body = `<div class="settings-grid">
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
    ['Q', 'зелье (восстанавливает 60% здоровья, откат 30 с)'],
    ['Space', 'уклонение'],
    ['E', 'взаимодействие: NPC, портал, подбор предметов'],
    ['T', 'портал в Ковчег из Разлома (канал 3 с; прерывается движением, уроном или навыком)'],
    ['I / C / K / J', 'инвентарь / персонаж / навыки / задания'],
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
    ['R3 (нажатие стика)', 'портал в Ковчег из Разлома (канал 3 с)'],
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
    ['HUD', 'зелье, уклонение, портал в Ковчег (в Разломе), взаимодействие, меню'],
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
  const views = game.quests.views().filter((v) => v.def.giver === npc.id);
  let textHtml = `<p class="dlg-greet">«${npc.greet[0]}»</p>`;
  for (const v of views) {
    const objs = v.def.objectives
      .map((o, i) => {
        const cur = Math.min(o.target, v.progress[i] ?? 0);
        return `<div class="obj ${v.done[i] ? 'done' : ''}"><span class="obj-mark">${v.done[i] ? '✓' : '◆'}</span><span>${o.text}${o.target > 1 || !v.done[i] ? ` <span class="obj-count">${cur}/${o.target}</span>` : ''}</span></div>`;
      })
      .join('');
    textHtml += `<div class="dlg-quest">
      <div class="dlg-quest-title">${v.def.title}</div>
      <p>${v.def.intro}</p>
      <p class="muted">${v.def.summary}</p>
      <div class="quest-objs">${objs}</div>
      <div class="dlg-quest-hint">${v.def.progressLine}</div>
    </div>`;
  }
  if (npc.role === 'quest' && views.length === 0) {
    const done = char.quests.completed.length;
    textHtml += `<p>${done >= QUESTS.length ? 'Ты прошёл весь путь, охотник. Но Разломы будут возвращаться — испытай себя на новых глубинах и в Торменте.' : 'Сейчас новых поручений нет. Возвращайся позже.'}</p>`;
  }
  const buttons: string[] = [];
  if (npc.role === 'vendor' || npc.vendorKind) buttons.push(`<button class="btn primary" data-dlg="trade">${iconSvg('shop')} Торговать</button>`);
  if (npc.role === 'healer') buttons.push(`<button class="btn" data-dlg="heal">${iconSvg('heal')} Исцелиться</button>`);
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
  const selData = selectedItem(ui);
  const body = `<div class="vendor-layout">
    <div class="vendor-col">
      <div class="section-title">${npc.name}: товары</div>
      ${stock.length ? stockGridHtml(stock, ui.selection) : `<div class="empty-note">Товары закончились. Загляните после следующего похода в Разлом.</div>`}
    </div>
    <div class="vendor-col">
      <div class="section-title">Ваш инвентарь <span class="muted">${char.inventory.filter(Boolean).length} / 60</span></div>
      ${invGridHtml(char.inventory, 'inv', ui.selection)}
    </div>
  </div>
  <div class="detail-box">${detailHtml(ui, selData, 'vendor')}</div>`;
  host.innerHTML = panelShell(ui, 'vendor', npc.name, `${npc.title} · <span class="gold">${char.gold} золота</span>`, body, 'ЛКМ — выбрать · 2×ЛКМ — купить / продать · Esc — закрыть', 'panel-wide');
  bindShell(host, ui);

  host.querySelectorAll<HTMLElement>('.shop-cell').forEach((el) => {
    const idx = Number(el.dataset.index);
    const item = stock[idx];
    if (!item) return;
    el.addEventListener('click', () => {
      ui.selection = { kind: 'vendor', index: idx };
      ui.refreshPanel();
    });
    el.addEventListener('dblclick', () => {
      ui.selection = null;
      game.buyItem(npc.id, idx);
      ui.refreshPanel();
    });
    tooltipBind(ui, el, () => itemTooltipHtml(item, { char, buyPrice: buyPriceFor(item) }));
  });
  host.querySelectorAll<HTMLElement>('.inv-cell[data-kind="inv"]').forEach((el) => {
    const idx = Number(el.dataset.index);
    const item = char.inventory[idx];
    if (!item) return;
    el.addEventListener('click', () => {
      ui.selection = { kind: 'inv', index: idx };
      ui.refreshPanel();
    });
    el.addEventListener('dblclick', () => {
      ui.selection = null;
      game.sellItem(idx, npc.id);
      ui.refreshPanel();
    });
    tooltipBind(ui, el, () => itemTooltipHtml(item, { char }));
  });
  bindDetailActions(host, ui);
}

// ─────────────────────────── Хранилище ───────────────────────────

function mountStash(ui: UI, host: HTMLElement): void {
  const game = ui.game;
  const char = game.char;
  if (!char) return;
  if (ui.selection && !selectedItem(ui)) ui.selection = null;
  const selData = selectedItem(ui);
  const body = `<div class="stash-layout">
    <div class="stash-col">
      <div class="section-title">Хранилище Эха <span class="muted">${char.stash.filter(Boolean).length} / 24</span></div>
      ${invGridHtml(char.stash, 'stash', ui.selection)}
    </div>
    <div class="stash-col">
      <div class="section-title">Инвентарь <span class="muted">${char.inventory.filter(Boolean).length} / 60</span></div>
      ${invGridHtml(char.inventory, 'inv', ui.selection)}
    </div>
  </div>
  <div class="detail-box">${detailHtml(ui, selData, 'stash')}</div>`;
  host.innerHTML = panelShell(ui, 'stash', 'Хранилище', `${charSummary(char)} · предметы сохраняются между сессиями`, body, 'ЛКМ — выбрать · 2×ЛКМ — переместить · Esc — закрыть', 'panel-wide');
  bindShell(host, ui);
  bindGridTransfer(host, ui, game, char);
  bindDetailActions(host, ui);
}

function bindGridTransfer(host: HTMLElement, ui: UI, game: Game, char: CharacterData): void {
  host.querySelectorAll<HTMLElement>('.inv-cell[data-kind="stash"]').forEach((el) => {
    const idx = Number(el.dataset.index);
    const item = char.stash[idx];
    if (!item) return;
    el.addEventListener('click', () => {
      ui.selection = { kind: 'stash', index: idx };
      ui.refreshPanel();
    });
    el.addEventListener('dblclick', () => {
      ui.selection = null;
      game.moveFromStash(idx);
      ui.refreshPanel();
    });
    tooltipBind(ui, el, () => itemTooltipHtml(item, { char }));
  });
  host.querySelectorAll<HTMLElement>('.inv-cell[data-kind="inv"]').forEach((el) => {
    const idx = Number(el.dataset.index);
    const item = char.inventory[idx];
    if (!item) return;
    el.addEventListener('click', () => {
      ui.selection = { kind: 'inv', index: idx };
      ui.refreshPanel();
    });
    el.addEventListener('dblclick', () => {
      ui.selection = null;
      game.moveToStash(idx);
      ui.refreshPanel();
    });
    tooltipBind(ui, el, () => itemTooltipHtml(item, { char }));
  });
}

// ─────────────────────────── Портал Разлома ───────────────────────────

function mountPortal(ui: UI, host: HTMLElement): void {
  const game = ui.game;
  const char = game.char;
  if (!char) return;
  const depth = Math.max(1, char.riftDepth);
  const theme = themeForDepth(depth);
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
