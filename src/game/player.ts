import type { ActiveBuff, BuffMods, CharacterData, DerivedStats, Vec2 } from '../types';
import { clamp, norm2 } from '../types';
import { CLASSES, type ClassDef } from '../content/classes';
import { SKILLS, type SkillDef, skillEffectiveCost, skillEffectiveCooldown, skillEffectiveGain, skillExtraRank, skillRankDamageMult } from '../content/skills';
import { computeStats } from './stats';
import type { Game } from './game';
import type { Enemy } from './enemy';
import { createCharacter, type CharacterModel, type WeaponVisual } from '../engine/characters';
import { POTION_BASE_CD, POTION_BASE_HEAL, POTION_KILLS_PER_CHARGE, POTION_MAX_CHARGES } from '../core/gameplay';

const WEAPON_VISUALS: Record<string, WeaponVisual> = {
  w_hammer: 'hammer',
  w_blade: 'blade',
  w_rifle: 'rifle',
  w_focus: 'focus',
  w_gauntlets: 'gauntlets',
};

export class Player {
  readonly game: Game;
  readonly data: CharacterData;
  readonly def: ClassDef;
  readonly radius = 0.55;
  stats: DerivedStats;
  pos: Vec2 = { x: 0, z: 0 };
  facing: Vec2 = { x: 0, z: -1 };
  hp: number;
  resource: number;
  dead = false;
  model: CharacterModel;

  cooldowns: Record<string, number> = {};
  attackTimer = 0;
  castLock = 0;
  evadeCd = 0;
  potionCd = 0;
  potionCharges = POTION_MAX_CHARGES;
  potionKillProgress = 0;
  private potionDenyToastAt = -10;
  buffs: ActiveBuff[] = [];
  movePath: Vec2[] = [];
  moveTarget: Vec2 | null = null;
  slowUntil = 0;
  slowFactor = 1;
  evadeInvulnUntil = 0;
  private faceLockT = 0;
  private movingBlend = 0;
  private stuckT = 0;
  private stepTimer = 0;

  constructor(game: Game, data: CharacterData) {
    this.game = game;
    this.data = data;
    this.def = CLASSES[data.classId];
    this.stats = computeStats(data);
    this.hp = this.stats.life;
    this.resource = this.stats.resourceMax;
    this.model = createCharacter(
      game.render.scene,
      game.render.assets,
      {
        style: this.def.bodyStyle,
        palette: game.render.skins.paletteForClass(data.classId, this.def.palette),
        weapon: WEAPON_VISUALS[this.def.startingWeaponBase] ?? 'blade',
        weaponColor: this.def.weaponColor,
        scale: 1.1,
        skinKey: `class:${data.classId}`,
      },
      `player_${data.classId}`,
      game.render.skins,
    );
    game.render.registerShadowCaster(this.model.root);
  }

  /** Пересобирает 3D-модель под текущую тему, сохраняя позицию и состояние. */
  rebuildModel(): void {
    this.model.rebuild({
      palette: this.game.render.skins.paletteForClass(this.data.classId, this.def.palette),
    });
    this.game.render.registerShadowCaster(this.model.root);
  }

  spawnAt(pos: Vec2): void {
    this.pos = { x: pos.x, z: pos.z };
    this.movePath = [];
    this.moveTarget = null;
    this.model.setPosition(pos.x, pos.z);
    this.model.face(this.facing.x, this.facing.z);
  }

  recomputeStats(): void {
    this.stats = computeStats(this.data);
    this.hp = Math.min(this.hp, this.stats.life);
    this.resource = Math.min(this.resource, this.stats.resourceMax);
  }

  buffMods(): {
    damageMult: number;
    armorMult: number;
    attackSpeedMult: number;
    moveSpeedMult: number;
    invulnerable: boolean;
    resourceRegenMult: number;
    critChanceAdd: number;
  } {
    let damageMult = 1;
    let armorMult = 1;
    let attackSpeedMult = 1;
    let moveSpeedMult = 1;
    let invulnerable = false;
    let resourceRegenMult = 1;
    let critChanceAdd = 0;
    for (const b of this.buffs) {
      if (b.damageMult) damageMult += b.damageMult;
      if (b.armorMult) armorMult *= b.armorMult;
      if (b.attackSpeedMult) attackSpeedMult *= b.attackSpeedMult;
      if (b.moveSpeedMult) moveSpeedMult *= b.moveSpeedMult;
      if (b.invulnerable) invulnerable = true;
      if (b.resourceRegenMult) resourceRegenMult *= b.resourceRegenMult;
      if (b.critChanceAdd) critChanceAdd += b.critChanceAdd;
    }
    return { damageMult, armorMult, attackSpeedMult, moveSpeedMult, invulnerable, resourceRegenMult, critChanceAdd };
  }

  addBuff(b: BuffMods): void {
    this.buffs = this.buffs.filter((x) => x.id !== b.id);
    this.buffs.push({ ...b, remaining: b.duration, absorbLeft: b.absorb });
  }

  heal(amount: number, silent = false): void {
    if (this.dead || amount <= 0) return;
    const before = this.hp;
    this.hp = Math.min(this.stats.life, this.hp + amount);
    const gained = this.hp - before;
    if (!silent && gained >= 2) {
      this.game.showNumber(this.pos, 2.1, `+${Math.round(gained)}`, 'heal');
    }
  }

  addResource(n: number): void {
    this.resource = clamp(this.resource + n, 0, this.stats.resourceMax);
  }

  takeDamage(raw: number, source?: Enemy, melee = false): number {
    if (this.dead) return 0;
    const bm = this.buffMods();
    if (bm.invulnerable || this.game.time < this.evadeInvulnUntil) {
      this.game.showNumber(this.pos, 2.0, 'Уклонение', 'info');
      return 0;
    }
    const armorEff = this.stats.armor * bm.armorMult;
    const red = Math.min(0.8, armorEff / (armorEff + 50 * this.stats.level + 100));
    let dmg = raw * (1 - red) * (1 - this.stats.resistReduction);
    dmg = Math.max(1, dmg);
    for (const b of this.buffs) {
      if (dmg > 0 && b.absorbLeft && b.absorbLeft > 0) {
        const take = Math.min(b.absorbLeft, dmg);
        b.absorbLeft -= take;
        dmg -= take;
      }
    }
    this.buffs = this.buffs.filter((b) => (b.absorb ? (b.absorbLeft ?? 0) > 0.5 : true));
    if (dmg <= 0) {
      this.game.showNumber(this.pos, 2.0, 'Поглощено', 'info');
      return 0;
    }
    this.hp -= dmg;
    if (this.game.portalCast > 0) this.game.interruptTownPortal(this.hp <= 0);
    this.model.setFlash(true);
    this.game.audio.play('playerHurt', { vol: Math.min(1.05, 0.65 + (dmg / Math.max(80, this.stats.life)) * 1.4) });
    this.game.showNumber(this.pos, 2.0, `-${Math.round(dmg)}`, 'player');
    this.game.render.addShake(Math.min(4, dmg / Math.max(1, this.stats.life) * 40));
    if (this.stats.special.thorns && source && melee && !source.dead) {
      source.takeDamage(dmg * (this.stats.special.thorns / 100), { fromPlayer: true });
    }
    if (this.hp <= 0) {
      this.hp = 0;
      this.dead = true;
      this.model.moving = 0;
      this.game.onPlayerDeath();
    }
    return dmg;
  }

  applySlow(factor: number, duration: number): void {
    const now = this.game.time;
    if (now > this.slowUntil) this.slowFactor = factor;
    else this.slowFactor = Math.min(this.slowFactor, factor);
    this.slowUntil = Math.max(this.slowUntil, now + duration);
  }

  update(dt: number): void {
    const now = this.game.time;
    const input = this.game.input;
    this.attackTimer = Math.max(0, this.attackTimer - dt);
    this.castLock = Math.max(0, this.castLock - dt);
    this.faceLockT = Math.max(0, this.faceLockT - dt);
    this.evadeCd = Math.max(0, this.evadeCd - dt);
    this.potionCd = Math.max(0, this.potionCd - dt);
    for (const id of Object.keys(this.cooldowns)) {
      const v = this.cooldowns[id] - dt;
      if (v <= 0) delete this.cooldowns[id];
      else this.cooldowns[id] = v;
    }
    let buffsChanged = false;
    for (const b of this.buffs) b.remaining -= dt;
    const beforeLen = this.buffs.length;
    this.buffs = this.buffs.filter((b) => b.remaining > 0 && (b.absorb ? (b.absorbLeft ?? 0) > 0 : true));
    if (this.buffs.length !== beforeLen) buffsChanged = true;

    const bm = this.buffMods();
    if (this.stats.resourceRegen > 0) {
      this.resource = Math.min(this.stats.resourceMax, this.resource + this.stats.resourceRegen * bm.resourceRegenMult * dt);
    }
    if (now > this.slowUntil) this.slowFactor = 1;

    if (this.dead) {
      this.movingBlend = 0;
      this.model.moving = 0;
      this.model.update(dt);
      return;
    }

    let moving = false;
    const nav = this.game.zone.nav;
    const speed = this.stats.moveSpeed * bm.moveSpeedMult * (now < this.slowUntil ? this.slowFactor : 1);
    const directMag = Math.hypot(input.moveX, input.moveZ);
    if (directMag > 0.1) {
      this.movePath = [];
      this.moveTarget = null;
    }

    if (directMag > 0.1 && this.castLock <= 0) {
      const dir = norm2({ x: input.moveX, z: input.moveZ });
      const step = speed * Math.min(1, directMag) * dt;
      const np = nav.moveCircle(this.pos, dir.x * step, dir.z * step, this.radius);
      if (Math.hypot(np.x - this.pos.x, np.z - this.pos.z) > 0.0005) moving = true;
      this.pos = np;
      if (this.faceLockT <= 0) this.facing = dir;
    } else if (this.movePath.length > 0 && this.castLock <= 0) {
      const target = this.movePath[0];
      const dx = target.x - this.pos.x;
      const dz = target.z - this.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.26 || (!nav.isWalkableWorld(target.x, target.z) && d < 1)) {
        this.movePath.shift();
        if (this.movePath.length === 0) this.moveTarget = null;
        this.stuckT = 0;
      } else {
        const dir = { x: dx / d, z: dz / d };
        const step = Math.min(d, speed * dt);
        const np = nav.moveCircle(this.pos, dir.x * step, dir.z * step, this.radius);
        const moved = Math.hypot(np.x - this.pos.x, np.z - this.pos.z);
        this.pos = np;
        if (moved > step * 0.15) {
          moving = true;
          this.stuckT = 0;
          if (this.faceLockT <= 0) this.facing = dir;
        } else {
          this.stuckT += dt;
          if (this.stuckT > 0.35) {
            this.movePath = [];
            this.moveTarget = null;
            this.stuckT = 0;
          }
        }
      }
    }

    if (buffsChanged) this.game.ui.refreshBuffs();

    this.movingBlend += ((moving ? 1 : 0) - this.movingBlend) * Math.min(1, dt * 12);
    this.model.moving = this.movingBlend > 0.06 ? this.movingBlend : 0;
    if (moving) {
      this.stepTimer -= dt;
      if (this.stepTimer <= 0) {
        const heavy = this.def.bodyStyle === 'heavy' || this.def.bodyStyle === 'armored';
        this.game.audio.play('step', {
          variant: heavy ? 1 : 0,
          vol: heavy ? 1 : 0.85,
          rate: (0.92 + Math.random() * 0.16) * (heavy ? 0.92 : 1),
        });
        this.stepTimer = (heavy ? 0.36 : 0.3) * Math.min(1.4, Math.max(0.62, 6.6 / Math.max(3.5, speed)));
      }
    } else {
      this.stepTimer = Math.min(this.stepTimer, 0.07);
    }
    this.model.setPosition(this.pos.x, this.pos.z, 0);
    this.model.face(this.facing.x, this.facing.z);
    this.model.update(dt);
  }

  tryCast(slot: number, aimPoint: Vec2, silent = false): boolean {
    if (this.dead || this.game.state !== 'playing') return false;
    if (this.game.portalCast > 0) this.game.interruptTownPortal(true);
    const skillId = this.def.skillIds[slot];
    if (!skillId) return false;
    const skill: SkillDef | undefined = SKILLS[skillId];
    if (!skill) return false;
    if (this.data.level < skill.unlockLevel) {
      if (!silent) this.game.toast(`Навык «${skill.name}» откроется на ${skill.unlockLevel}-м уровне`, 'warn');
      return false;
    }
    if (this.castLock > 0) return false;
    if (skill.basic) {
      if (this.attackTimer > 0) return false;
    } else if ((this.cooldowns[skill.id] ?? 0) > 0) {
      return false;
    }
    if (this.resource < skillEffectiveCost(skill, skillExtraRank(this.data, skill.id))) {
      if (!silent) this.game.notifyNoResource();
      return false;
    }
    const extraRank = skillExtraRank(this.data, skill.id);
    const cost = skillEffectiveCost(skill, extraRank);
    const gain = skillEffectiveGain(skill, extraRank);
    const dx = aimPoint.x - this.pos.x;
    const dz = aimPoint.z - this.pos.z;
    const d = Math.hypot(dx, dz);
    const dir = d > 0.06 ? { x: dx / d, z: dz / d } : { ...this.facing };
    this.facing = dir;
    this.faceLockT = 0.2;

    this.resource = clamp(this.resource - cost + gain, 0, this.stats.resourceMax);
    const bm = this.buffMods();
    if (skill.basic) {
      this.attackTimer = 0.56 / Math.max(0.4, this.stats.attackSpeed * bm.attackSpeedMult);
    } else {
      const cd = skillEffectiveCooldown(skill, extraRank) * (1 - this.stats.cooldownReduction);
      this.cooldowns[skill.id] = Math.max(0.15, cd);
      this.castLock = 0.1;
    }
    if (skill.tags.includes('melee')) this.model.playAttack();
    else this.model.playCast();

    this.game.combat.setCastContext(skill.tags, skillRankDamageMult(this.data, skill.id));
    try {
      skill.cast({
        game: this.game,
        player: this,
        combat: this.game.combat,
        skill,
        aimDir: dir,
        aimPoint,
      });
    } finally {
      this.game.combat.clearCastContext();
    }
    return true;
  }

  evade(dir: Vec2): boolean {
    if (this.dead || this.evadeCd > 0) return false;
    if (this.game.portalCast > 0) this.game.interruptTownPortal(true);
    this.evadeCd = 1.6 * (this.stats.special.evadeCdMult ?? 1);
    const d = norm2(dir);
    this.facing = d;
    this.faceLockT = 0.25;
    this.evadeInvulnUntil = this.game.time + 0.2;
    this.evadeCd = 1.6 * (this.stats.special.evadeCdMult ?? 1);
    const nav = this.game.zone.nav;
    const steps = 13;
    const stepLen = 0.4;
    for (let i = 0; i < steps; i++) {
      const np = nav.moveCircle(this.pos, d.x * stepLen, d.z * stepLen, this.radius);
      if (Math.hypot(np.x - this.pos.x, np.z - this.pos.z) < stepLen * 0.3) break;
      this.pos = np;
      if (i % 3 === 0) this.game.fx.dashTrail(this.pos, this.def.palette.accent);
    }
    this.model.playCast();
    this.game.fx.ring(this.pos, this.def.palette.accent, { radius: 1.3, duration: 0.3 });
    this.game.audio.play('evade');
    return true;
  }

  /** Полный запас зелий: в Ковчеге, у лекаря и при новом уровне. */
  refillPotions(): void {
    this.potionCharges = POTION_MAX_CHARGES;
    this.potionKillProgress = 0;
  }

  /** Заряды зелья восстанавливаются за убийства: элита — сразу, обычные враги — каждые 6 убийств. */
  onEnemyKilled(enemy: Enemy): void {
    if (this.dead || enemy.isSummon) return;
    if (enemy.isBoss) {
      this.potionCharges = POTION_MAX_CHARGES;
      this.potionKillProgress = 0;
      return;
    }
    if (this.potionCharges >= POTION_MAX_CHARGES) return;
    if (enemy.elite) {
      this.potionCharges = Math.min(POTION_MAX_CHARGES, this.potionCharges + 1);
      this.potionKillProgress = 0;
      return;
    }
    this.potionKillProgress++;
    if (this.potionKillProgress >= POTION_KILLS_PER_CHARGE) {
      this.potionKillProgress = 0;
      this.potionCharges = Math.min(POTION_MAX_CHARGES, this.potionCharges + 1);
    }
  }

  usePotion(): boolean {
    if (this.dead || this.potionCd > 0) return false;
    if (this.hp >= this.stats.life - 1) {
      this.game.audio.play('deny');
      return false;
    }
    if (this.potionCharges <= 0) {
      if (this.game.time - this.potionDenyToastAt > 1.5) {
        this.potionDenyToastAt = this.game.time;
        this.game.toast('Заряды зелья исчерпаны — убивайте врагов или посетите лекаря', 'warn');
      }
      this.game.audio.play('deny');
      return false;
    }
    const healAmt = this.stats.life * (POTION_BASE_HEAL + (this.stats.special.potionBonus ?? 0));
    const before = this.hp;
    this.heal(healAmt, true);
    const gained = Math.max(0, this.hp - before);
    this.game.showNumber(this.pos, 2.15, `+${Math.round(gained)}`, 'heal');
    this.potionCharges = Math.max(0, this.potionCharges - 1);
    // Между применениями короткий откат; легендарное свойство сокращает его (минимум 1 с).
    this.potionCd = Math.max(1, POTION_BASE_CD - (this.stats.special.potionCdReduce ?? 0));
    this.game.fx.heal(this.pos, '#ff6b6b');
    this.game.audio.play('potion');
    return true;
  }

  dispose(): void {
    this.model.dispose();
  }
}
