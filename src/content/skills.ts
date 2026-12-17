import type { CharacterData, ClassId, Vec2 } from '../types';
import type { Game } from '../game/game';
import type { Player } from '../game/player';
import type { Combat } from '../game/combat';

export const SKILL_EXTRA_RANK_MAX = 4;
export const SKILL_RANK_MAX = 1 + SKILL_EXTRA_RANK_MAX;
export const SKILL_RANK_DAMAGE_PCT = 12;
export const SKILL_RANK_COST_PCT = 4;
export const SKILL_RANK_CD_PCT = 4;

export interface CastContext {
  game: Game;
  player: Player;
  combat: Combat;
  skill: SkillDef;
  aimDir: Vec2;
  aimPoint: Vec2;
}

export interface SkillDef {
  id: string;
  classId: ClassId;
  name: string;
  icon: string;
  description: string;
  unlockLevel: number;
  cost: number;
  gain: number;
  cooldown: number;
  basic?: boolean;
  tags: string[];
  cast(ctx: CastContext): void;
}

function clampAim(origin: Vec2, target: Vec2, maxRange: number): Vec2 {
  const dx = target.x - origin.x;
  const dz = target.z - origin.z;
  const d = Math.hypot(dx, dz);
  if (d <= maxRange || d < 1e-4) return { x: target.x, z: target.z };
  return { x: origin.x + (dx / d) * maxRange, z: origin.z + (dz / d) * maxRange };
}

export const SKILLS: Record<string, SkillDef> = {
  // ───────────── Штурмовик ─────────────
  br_cleave: {
    id: 'br_cleave',
    classId: 'breacher',
    name: 'Сокрушение',
    icon: 'blade',
    description: 'Широкий взмах перед собой. Наносит 100% урона оружием по дуге и восстанавливает 10 ярости.',
    unlockLevel: 1,
    cost: 0,
    gain: 10,
    cooldown: 0,
    basic: true,
    tags: ['melee'],
    cast(ctx) {
      ctx.combat.meleeArc(ctx.player.pos, ctx.aimDir, 3.7, 130, 1.0, { color: '#ff8a3c', fx: 'slash' });
    },
  },
  br_charge: {
    id: 'br_charge',
    classId: 'breacher',
    name: 'Рывок',
    icon: 'strike',
    description: 'Стремительный бросок на 8 м сквозь врагов. Наносит 170% урона оружием всем на пути и оглушает на 0,4 с.',
    unlockLevel: 1,
    cost: 20,
    gain: 0,
    cooldown: 6,
    tags: ['melee', 'mobility'],
    cast(ctx) {
      ctx.combat.dashActor(ctx.player, ctx.aimDir, 8.5, {
        damageMult: 1.7,
        color: '#ff7a1a',
        stun: 0.4,
        shake: 5,
      });
    },
  },
  br_slam: {
    id: 'br_slam',
    classId: 'breacher',
    name: 'Ударная волна',
    icon: 'shockwave',
    description: 'Сотрясает землю вокруг себя: 220% урона оружием по области 5,5 м, оглушение на 1,3 с и отбрасывание.',
    unlockLevel: 2,
    cost: 30,
    gain: 0,
    cooldown: 8,
    tags: ['melee', 'aoe'],
    cast(ctx) {
      ctx.combat.explodeAt(ctx.player.pos, 5.5, 2.2, {
        color: '#ffab4a',
        stun: 1.3,
        knockback: 3,
        shake: 9,
        fx: 'slam',
      });
    },
  },
  br_whirl: {
    id: 'br_whirl',
    classId: 'breacher',
    name: 'Вихрь',
    icon: 'whirlwind',
    description: 'Круговой удар по всем врагам в радиусе 3,9 м. Наносит 185% урона оружием.',
    unlockLevel: 4,
    cost: 25,
    gain: 0,
    cooldown: 5,
    tags: ['melee', 'aoe'],
    cast(ctx) {
      ctx.combat.explodeAt(ctx.player.pos, 3.9, 1.85, { color: '#ffab4a', fx: 'spin', knockback: 1.5 });
    },
  },
  br_cry: {
    id: 'br_cry',
    classId: 'breacher',
    name: 'Клич ярости',
    icon: 'shout',
    description: 'Боевой клич: +25% урона и +20% брони на 8 с, отбрасывает врагов и даёт 25 ярости.',
    unlockLevel: 6,
    cost: 0,
    gain: 25,
    cooldown: 20,
    tags: ['buff', 'aoe'],
    cast(ctx) {
      ctx.game.audio.play('roar', { vol: 0.5, rate: 1.35 });
      ctx.combat.explodeAt(ctx.player.pos, 6.2, 0.45, { color: '#ffb347', knockback: 3.5, shake: 5 });
      ctx.combat.buff(ctx.player, {
        id: 'br_cry',
        name: 'Клич ярости',
        icon: 'shout',
        duration: 8,
        damageMult: 0.25,
        armorMult: 1.2,
      });
    },
  },
  br_execute: {
    id: 'br_execute',
    classId: 'breacher',
    name: 'Казнь',
    icon: 'execute',
    description: 'Сокрушительный удар по дуге перед собой. Наносит 420% урона оружием. Идеален для добивания.',
    unlockLevel: 8,
    cost: 35,
    gain: 0,
    cooldown: 10,
    tags: ['melee', 'aoe'],
    cast(ctx) {
      ctx.combat.meleeArc(ctx.player.pos, ctx.aimDir, 5.0, 95, 4.2, {
        color: '#ff3b1f',
        shake: 8,
        fx: 'slam',
        knockback: 2,
      });
    },
  },

  // ───────────── Техномант ─────────────
  nr_arc: {
    id: 'nr_arc',
    classId: 'netrunner',
    name: 'Дуговой разряд',
    icon: 'bolt',
    description: 'Пучок плазмы в цель. Наносит 110% урона оружием и восстанавливает 6 энергии.',
    unlockLevel: 1,
    cost: 0,
    gain: 6,
    cooldown: 0,
    basic: true,
    tags: ['spell', 'ranged'],
    cast(ctx) {
      ctx.combat.projectile({
        owner: 'player',
        pos: ctx.player.pos,
        dir: ctx.aimDir,
        speed: 31,
        range: 19,
        radius: 0.45,
        mult: 1.1,
        color: '#57d6ff',
        kind: 'bolt',
      });
    },
  },
  nr_orb: {
    id: 'nr_orb',
    classId: 'netrunner',
    name: 'Плазменный шар',
    icon: 'orb',
    description: 'Медленный шар, взрывающийся при попадании. 180% урона оружием по области 3,3 м.',
    unlockLevel: 1,
    cost: 20,
    gain: 0,
    cooldown: 1,
    tags: ['spell', 'ranged', 'aoe'],
    cast(ctx) {
      ctx.combat.projectile({
        owner: 'player',
        pos: ctx.player.pos,
        dir: ctx.aimDir,
        speed: 17,
        range: 15,
        radius: 0.7,
        mult: 1.8,
        explodeRadius: 3.3,
        color: '#4bb8ff',
        kind: 'orb',
      });
    },
  },
  nr_blink: {
    id: 'nr_blink',
    classId: 'netrunner',
    name: 'Телепорт',
    icon: 'blink',
    description: 'Мгновенное перемещение до 9,5 м в указанную точку. Оставляет разряд по области 2,8 м (80% урона).',
    unlockLevel: 2,
    cost: 15,
    gain: 0,
    cooldown: 6,
    tags: ['spell', 'mobility', 'aoe'],
    cast(ctx) {
      const target = clampAim(ctx.player.pos, ctx.aimPoint, 9.5);
      const ok = ctx.combat.blinkPlayer(target);
      if (ok) {
        ctx.combat.explodeAt(ctx.player.pos, 2.8, 0.8, { color: '#57d6ff', fx: 'nova' });
      }
    },
  },
  nr_frost: {
    id: 'nr_frost',
    classId: 'netrunner',
    name: 'Морозная сеть',
    icon: 'frost',
    description: 'Волна холода вокруг вас: 120% урона по области 5,8 м и замедление на 55% в течение 3,5 с.',
    unlockLevel: 4,
    cost: 25,
    gain: 0,
    cooldown: 9,
    tags: ['spell', 'aoe'],
    cast(ctx) {
      ctx.game.audio.play('frost');
      ctx.combat.explodeAt(ctx.player.pos, 5.8, 1.2, {
        color: '#8fe6ff',
        slow: { factor: 0.45, duration: 3.5 },
        fx: 'nova',
      });
    },
  },
  nr_meteor: {
    id: 'nr_meteor',
    classId: 'netrunner',
    name: 'Метеор',
    icon: 'meteor',
    description: 'Через 0,85 с в указанную точку (до 14 м) падает метеор: 340% урона по области 5,2 м.',
    unlockLevel: 6,
    cost: 40,
    gain: 0,
    cooldown: 10,
    tags: ['spell', 'aoe'],
    cast(ctx) {
      const target = clampAim(ctx.player.pos, ctx.aimPoint, 14);
      ctx.game.audio.play('meteorWarn');
      ctx.combat.explodeAt(target, 5.2, 3.4, {
        delay: 0.85,
        color: '#ff8a3c',
        telegraph: true,
        shake: 12,
        fx: 'meteor',
      });
    },
  },
  nr_shield: {
    id: 'nr_shield',
    classId: 'netrunner',
    name: 'Энергощит',
    icon: 'shield',
    description: 'На 5 с даёт щит на 30% здоровья и повышает броню на 50%.',
    unlockLevel: 8,
    cost: 25,
    gain: 0,
    cooldown: 18,
    tags: ['buff'],
    cast(ctx) {
      ctx.game.audio.play('shield');
      ctx.combat.buff(ctx.player, {
        id: 'nr_shield',
        name: 'Энергощит',
        icon: 'shield',
        duration: 5,
        armorMult: 1.5,
        absorb: Math.round(ctx.player.stats.life * 0.3),
      });
    },
  },

  // ───────────── Тень ─────────────
  op_shot: {
    id: 'op_shot',
    classId: 'operative',
    name: 'Точный выстрел',
    icon: 'shot',
    description: 'Быстрый выстрел в цель. Наносит 100% урона оружием и восстанавливает 6 фокуса.',
    unlockLevel: 1,
    cost: 0,
    gain: 6,
    cooldown: 0,
    basic: true,
    tags: ['ranged'],
    cast(ctx) {
      ctx.combat.projectile({
        owner: 'player',
        pos: ctx.player.pos,
        dir: ctx.aimDir,
        speed: 35,
        range: 18,
        radius: 0.4,
        mult: 1.0,
        color: '#ff7ab0',
        kind: 'bullet',
      });
    },
  },
  op_fan: {
    id: 'op_fan',
    classId: 'operative',
    name: 'Веер картечи',
    icon: 'multishot',
    description: 'Залп из 5 снарядов веером. Каждый наносит 72% урона оружием.',
    unlockLevel: 1,
    cost: 20,
    gain: 0,
    cooldown: 1,
    tags: ['ranged', 'aoe'],
    cast(ctx) {
      ctx.combat.projectile({
        owner: 'player',
        pos: ctx.player.pos,
        dir: ctx.aimDir,
        speed: 28,
        range: 14,
        radius: 0.4,
        mult: 0.72,
        color: '#ff5c9e',
        kind: 'bullet',
        count: 5,
        spreadDeg: 52,
      });
    },
  },
  op_roll: {
    id: 'op_roll',
    classId: 'operative',
    name: 'Перекат',
    icon: 'roll',
    description: 'Кувырок на 7 м в направлении движения. На 2,5 с повышает скорость атаки на 20%.',
    unlockLevel: 2,
    cost: 10,
    gain: 0,
    cooldown: 5,
    tags: ['mobility', 'buff'],
    cast(ctx) {
      ctx.combat.dashActor(ctx.player, ctx.aimDir, 7, { color: '#ff6aa8' });
      ctx.combat.buff(ctx.player, {
        id: 'op_roll',
        name: 'Перекат',
        icon: 'roll',
        duration: 2.5,
        attackSpeedMult: 1.2,
      });
    },
  },
  op_mine: {
    id: 'op_mine',
    classId: 'operative',
    name: 'Шоковая мина',
    icon: 'mine',
    description: 'Ставит мину в указанной точке (до 9 м). Через 0,65 с взрывается: 240% урона по области 3,6 м.',
    unlockLevel: 4,
    cost: 25,
    gain: 0,
    cooldown: 7,
    tags: ['ranged', 'aoe'],
    cast(ctx) {
      const target = clampAim(ctx.player.pos, ctx.aimPoint, 9);
      ctx.game.audio.play('mineArm');
      ctx.combat.explodeAt(target, 3.6, 2.4, {
        delay: 0.65,
        color: '#ff4d9a',
        telegraph: true,
        knockback: 2,
        shake: 6,
        fx: 'mine',
      });
    },
  },
  op_rain: {
    id: 'op_rain',
    classId: 'operative',
    name: 'Залп',
    icon: 'rain',
    description: 'Град снарядов в указанной области (до 14 м): 290% урона по области 5,4 м.',
    unlockLevel: 6,
    cost: 35,
    gain: 0,
    cooldown: 10,
    tags: ['ranged', 'aoe'],
    cast(ctx) {
      const target = clampAim(ctx.player.pos, ctx.aimPoint, 14);
      ctx.game.audio.play('rainWarn');
      ctx.combat.explodeAt(target, 5.4, 2.9, {
        delay: 0.5,
        color: '#ff8ab8',
        telegraph: true,
        shake: 7,
        fx: 'rain',
      });
    },
  },
  op_vanish: {
    id: 'op_vanish',
    classId: 'operative',
    name: 'Плащ теней',
    icon: 'vanish',
    description: 'На 3 с делает неуязвимым, повышает скорость передвижения на 30% и шанс крита на 25%.',
    unlockLevel: 8,
    cost: 25,
    gain: 0,
    cooldown: 16,
    tags: ['buff'],
    cast(ctx) {
      ctx.game.audio.play('vanish');
      ctx.combat.buff(ctx.player, {
        id: 'op_vanish',
        name: 'Плащ теней',
        icon: 'vanish',
        duration: 3,
        invulnerable: true,
        moveSpeedMult: 1.3,
        critChanceAdd: 0.25,
      });
    },
  },

  // ───────────── Страж ─────────────
  wd_strike: {
    id: 'wd_strike',
    classId: 'warden',
    name: 'Серия ударов',
    icon: 'strike',
    description: 'Быстрый удар по дуге перед собой. Наносит 105% урона оружием и восстанавливает 8 духа.',
    unlockLevel: 1,
    cost: 0,
    gain: 8,
    cooldown: 0,
    basic: true,
    tags: ['melee'],
    cast(ctx) {
      ctx.combat.meleeArc(ctx.player.pos, ctx.aimDir, 3.5, 105, 1.05, { color: '#ffe08a', fx: 'slash' });
    },
  },
  wd_wave: {
    id: 'wd_wave',
    classId: 'warden',
    name: 'Волна света',
    icon: 'wave',
    description: 'Волна энергии пронзает до 3 врагов. Наносит 150% урона оружием каждому.',
    unlockLevel: 1,
    cost: 20,
    gain: 0,
    cooldown: 1,
    tags: ['ranged', 'spell'],
    cast(ctx) {
      ctx.combat.projectile({
        owner: 'player',
        pos: ctx.player.pos,
        dir: ctx.aimDir,
        speed: 26,
        range: 14.5,
        radius: 0.65,
        mult: 1.5,
        pierce: 3,
        color: '#ffe08a',
        kind: 'wave',
      });
    },
  },
  wd_spin: {
    id: 'wd_spin',
    classId: 'warden',
    name: 'Вихрь',
    icon: 'spin',
    description: 'Круговой удар по области 3,9 м. Наносит 160% урона оружием и отбрасывает врагов.',
    unlockLevel: 2,
    cost: 25,
    gain: 0,
    cooldown: 5,
    tags: ['melee', 'aoe'],
    cast(ctx) {
      ctx.combat.explodeAt(ctx.player.pos, 3.9, 1.6, { color: '#ffe08a', fx: 'spin', knockback: 1.4 });
    },
  },
  wd_heal: {
    id: 'wd_heal',
    classId: 'warden',
    name: 'Дыхание жизни',
    icon: 'heal',
    description: 'Восстанавливает 30% здоровья, усиливает восстановление духа вдвое на 4 с и отбрасывает врагов.',
    unlockLevel: 4,
    cost: 35,
    gain: 0,
    cooldown: 15,
    tags: ['heal', 'aoe'],
    cast(ctx) {
      ctx.combat.healPlayer(ctx.player.stats.life * 0.3, true);
      ctx.combat.buff(ctx.player, {
        id: 'wd_heal',
        name: 'Дыхание жизни',
        icon: 'heal',
        duration: 4,
        resourceRegenMult: 2,
      });
      ctx.combat.explodeAt(ctx.player.pos, 4.5, 0.5, { color: '#8dffb0', knockback: 2.4, fx: 'nova' });
    },
  },
  wd_bell: {
    id: 'wd_bell',
    classId: 'warden',
    name: 'Колокол',
    icon: 'bell',
    description: 'Через 0,35 с в указанной точке (до 11 м) звучит колокол: 260% урона по области 4,6 м и оглушение на 1 с.',
    unlockLevel: 6,
    cost: 30,
    gain: 0,
    cooldown: 8,
    tags: ['spell', 'aoe'],
    cast(ctx) {
      const target = clampAim(ctx.player.pos, ctx.aimPoint, 11);
      ctx.game.audio.play('bellWarn');
      ctx.combat.explodeAt(target, 4.6, 2.6, {
        delay: 0.35,
        color: '#ffd75e',
        telegraph: true,
        stun: 1,
        shake: 8,
        fx: 'bell',
      });
    },
  },
  wd_serenity: {
    id: 'wd_serenity',
    classId: 'warden',
    name: 'Безмятежность',
    icon: 'serenity',
    description: 'На 3 с делает неуязвимым и повышает скорость передвижения на 25%.',
    unlockLevel: 8,
    cost: 20,
    gain: 0,
    cooldown: 16,
    tags: ['buff'],
    cast(ctx) {
      ctx.game.audio.play('shield', { rate: 1.25, vol: 0.75 });
      ctx.combat.buff(ctx.player, {
        id: 'wd_serenity',
        name: 'Безмятежность',
        icon: 'serenity',
        duration: 3,
        invulnerable: true,
        moveSpeedMult: 1.25,
      });
    },
  },
};

export function skillsForClass(classId: ClassId): SkillDef[] {
  return Object.values(SKILLS).filter((s) => s.classId === classId);
}

/** Дополнительные ранги активного навыка (0..4), купленные за очки навыков. */
export function skillExtraRank(char: CharacterData | null | undefined, skillId: string): number {
  const raw = char?.skillRanks?.[skillId] ?? 0;
  return Math.max(0, Math.min(SKILL_EXTRA_RANK_MAX, Math.floor(Number(raw) || 0)));
}

export function skillEffectiveRank(char: CharacterData | null | undefined, skillId: string): number {
  return 1 + skillExtraRank(char, skillId);
}

export function skillRankDamageMult(char: CharacterData | null | undefined, skillId: string): number {
  return 1 + (SKILL_RANK_DAMAGE_PCT / 100) * skillExtraRank(char, skillId);
}

export function skillEffectiveCost(skill: SkillDef, extraRank: number): number {
  if (skill.cost <= 0) return 0;
  return Math.max(1, Math.round(skill.cost * (1 - (SKILL_RANK_COST_PCT / 100) * extraRank)));
}

export function skillEffectiveCooldown(skill: SkillDef, extraRank: number): number {
  if (skill.cooldown <= 0) return 0;
  return skill.cooldown * (1 - (SKILL_RANK_CD_PCT / 100) * extraRank);
}

export function skillEffectiveGain(skill: SkillDef, extraRank: number): number {
  if (skill.gain <= 0) return 0;
  return skill.basic ? skill.gain + extraRank : skill.gain;
}

/** Краткая строка текущих бонусов ранга для карточек и тултипов. */
export function skillRankBonusText(skill: SkillDef, extraRank: number): string {
  if (extraRank <= 0) return 'Базовый ранг';
  const parts: string[] = [`+${extraRank * SKILL_RANK_DAMAGE_PCT}% урона`];
  if (skill.cost > 0) parts.push(`−${extraRank * SKILL_RANK_COST_PCT}% стоимости`);
  if (!skill.basic && skill.cooldown > 0) parts.push(`−${extraRank * SKILL_RANK_CD_PCT}% отката`);
  if (skill.basic && skill.gain > 0) parts.push(`+${extraRank} к восстановлению ресурса`);
  return parts.join(' · ');
}

export function getSkill(id: string): SkillDef {
  const s = SKILLS[id];
  if (!s) throw new Error(`Unknown skill: ${id}`);
  return s;
}
