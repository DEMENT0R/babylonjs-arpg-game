import type { CharacterData, EquipSlot, Item } from '../types';
import { computeStats, equipSlotsForKind } from '../game/stats';
import { RARITY_INFO, SLOT_LABELS, findSet, formatValue, statText } from '../content/items';
import { iconSvg } from '../content/icons';
import {
  SKILL_EXTRA_RANK_MAX,
  SKILL_RANK_MAX,
  type SkillDef,
  skillEffectiveCooldown,
  skillEffectiveCost,
  skillEffectiveGain,
  skillRankBonusText,
} from '../content/skills';

export interface TooltipOpts {
  char?: CharacterData | null;
  equippedSlot?: EquipSlot;
  compare?: boolean;
  buyPrice?: number;
}

export function itemIconHtml(item: Item, extraCls = ''): string {
  return `<span class="item-icon rarity-${item.rarity} ${extraCls}">${iconSvg(item.icon, 'item-svg')}</span>`;
}

export function slotTargetFor(char: CharacterData, item: Item): EquipSlot {
  const slots = equipSlotsForKind(item.slot);
  if (slots.length === 1) return slots[0];
  if (!char.equipment[slots[0]]) return slots[0];
  if (!char.equipment[slots[1]]) return slots[1];
  return slots[0];
}

function compareHtml(char: CharacterData, item: Item, targetSlot: EquipSlot): string {
  const base = computeStats(char);
  const next = computeStats(char, { slot: targetSlot, item });
  const rows: string[] = [];
  const add = (label: string, before: number, after: number, fmt: (v: number) => string, minDelta = 0.05) => {
    const d = after - before;
    if (Math.abs(d) < minDelta) return;
    const cls = d > 0 ? 'up' : 'down';
    const arrow = d > 0 ? '▲' : '▼';
    rows.push(`<div class="tt-cmp-row"><span>${label}</span><span class="${cls}">${fmt(before)} → ${fmt(after)} ${arrow}</span></div>`);
  };
  add('Урон оружия', base.weaponAvg * base.damageMult, next.weaponAvg * next.damageMult, (v) => formatValue(Math.round(v)), 0.9);
  add('Здоровье', base.life, next.life, (v) => formatValue(Math.round(v)), 0.9);
  add('Броня', base.armor, next.armor, (v) => formatValue(Math.round(v)), 0.9);
  add('Шанс крита', base.critChance * 100, next.critChance * 100, (v) => `${formatValue(v)}%`, 0.05);
  add('Урон от крита', base.critDamage * 100, next.critDamage * 100, (v) => `${formatValue(v)}%`, 0.05);
  add('Скорость атаки', base.attackSpeed * 100, next.attackSpeed * 100, (v) => `${formatValue(v)}%`, 0.05);
  add('Урон навыков', base.skillDamage, next.skillDamage, (v) => `${formatValue(v)}%`, 0.05);
  add('Сокращение отката', base.cooldownReduction * 100, next.cooldownReduction * 100, (v) => `${formatValue(v)}%`, 0.05);
  add('Макс. ресурс', base.resourceMax, next.resourceMax, (v) => formatValue(Math.round(v)), 0.9);
  add('Скорость движения', base.moveSpeed, next.moveSpeed, (v) => v.toFixed(1), 0.05);
  add('Находка магии', base.magicFind, next.magicFind, (v) => `${formatValue(v)}%`, 0.05);
  add('Золото', 0, 0, (v) => String(v), 999);
  if (rows.length === 0) return '';
  return `<div class="tt-compare"><div class="tt-compare-title">Сравнение с надетым</div>${rows.join('')}</div>`;
}

export function itemTooltipHtml(item: Item, opts: TooltipOpts = {}): string {
  const char = opts.char ?? null;
  const info = RARITY_INFO[item.rarity];
  let html = `<div class="tt tt-rarity-${item.rarity}">`;
  html += `<div class="tt-name rarity-${item.rarity}">${item.name}</div>`;
  html += `<div class="tt-type">${item.typeName} · ${SLOT_LABELS[item.slot]} · ур. ${item.ilvl}</div>`;
  html += `<div class="tt-divider"></div>`;
  if (item.weapon) {
    const dps = ((item.weapon.min + item.weapon.max) / 2) * item.weapon.speed;
    html += `<div class="tt-big">${item.weapon.min}–${item.weapon.max} урона</div>`;
    html += `<div class="tt-sub">${item.weapon.speed.toFixed(2)} атак/с · ${dps.toFixed(1)} урона в секунду</div>`;
  } else if (item.armor) {
    html += `<div class="tt-big">${item.armor} брони</div>`;
  } else {
    html += `<div class="tt-sub">Аксессуар</div>`;
  }
  if (item.affixes.length) {
    html += `<div class="tt-affixes">`;
    for (const af of item.affixes) {
      html += `<div class="tt-affix">${statText(af.stat, af.value)}</div>`;
    }
    html += `</div>`;
  }
  if (item.legendary) {
    html += `<div class="tt-legend"><div class="tt-legend-name">${item.legendary.name}</div><div>${item.legendary.text}</div></div>`;
  }
  const set = findSet(item.setId);
  if (set) {
    let equippedCount = 0;
    if (char) {
      for (const slot of Object.keys(char.equipment) as EquipSlot[]) {
        const eq = char.equipment[slot];
        if (eq && eq.setId === set.id) equippedCount++;
      }
      if (!opts.equippedSlot) equippedCount++;
    }
    html += `<div class="tt-set"><div class="tt-set-name">${set.name} (${equippedCount})</div>`;
    for (const b of set.bonuses) {
      const active = equippedCount >= b.pieces;
      html += `<div class="tt-set-bonus ${active ? 'active' : ''}">(${b.pieces}) ${b.text}</div>`;
    }
    html += `</div>`;
  }
  if (item.flavor) {
    html += `<div class="tt-flavor">${item.flavor}</div>`;
  }
  if (char && opts.compare !== false && !opts.equippedSlot) {
    const slot = slotTargetFor(char, item);
    const same = char.equipment[slot];
    if (!same || same.uid !== item.uid) {
      html += compareHtml(char, item, slot);
    }
  }
  html += `<div class="tt-divider"></div>`;
  const bits: string[] = [`<span>${info.label}</span>`];
  if (item.locked) bits.push('<span>Закреплён</span>');
  if (opts.buyPrice !== undefined) bits.push(`<span class="tt-price">Цена: ${opts.buyPrice} золота</span>`);
  else bits.push(`<span class="tt-price">Продажа: ${item.sellPrice} золота</span>`);
  html += `<div class="tt-foot">${bits.join(' · ')}</div>`;
  html += `</div>`;
  return html;
}

export function skillTooltipHtml(
  skill: SkillDef,
  opts: { unlocked: boolean; level: number; resourceName: string; cooldownReduction?: number; extraRank?: number },
): string {
  const extra = Math.max(0, Math.min(SKILL_EXTRA_RANK_MAX, Math.floor(Number(opts.extraRank ?? 0) || 0)));
  const cost = skillEffectiveCost(skill, extra);
  const gain = skillEffectiveGain(skill, extra);
  const costBits: string[] = [];
  if (cost > 0) costBits.push(`${cost} ${opts.resourceName.toLowerCase()}`);
  if (gain > 0) costBits.push(`+${gain} ${opts.resourceName.toLowerCase()}`);
  const baseCd = skillEffectiveCooldown(skill, extra);
  const cd = baseCd > 0 ? Math.max(0.15, baseCd * (1 - (opts.cooldownReduction ?? 0))) : 0;
  const cdText = skill.basic ? 'Базовый навык · скорость атаки' : cd > 0 ? `Откат: ${cd.toFixed(1)} с` : 'Без отката';
  const rankLine = opts.unlocked
    ? `<div class="tt-rank">Ранг ${extra + 1}/${SKILL_RANK_MAX} · ${skillRankBonusText(skill, extra)}</div>`
    : '';
  return `<div class="tt tt-skill">
    <div class="tt-name">${skill.name}</div>
    <div class="tt-type">${costBits.length ? costBits.join(' · ') : 'Без затрат'} · ${cdText}</div>
    ${rankLine}
    <div class="tt-divider"></div>
    <div class="tt-desc">${skill.description}</div>
    ${!opts.unlocked ? `<div class="tt-locked">Откроется на ${skill.unlockLevel}-м уровне (сейчас ${opts.level})</div>` : ''}
  </div>`;
}
